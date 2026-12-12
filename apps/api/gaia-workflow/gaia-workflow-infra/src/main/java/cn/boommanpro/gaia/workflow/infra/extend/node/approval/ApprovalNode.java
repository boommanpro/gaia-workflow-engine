package cn.boommanpro.gaia.workflow.infra.extend.node.approval;

import cn.boommanpro.gaia.workflow.base.model.Chain;
import cn.boommanpro.gaia.workflow.base.model.ChainNode;
import cn.boommanpro.gaia.workflow.base.model.Parameter;
import cn.boommanpro.gaia.workflow.base.model.SuspendableNode;
import cn.boommanpro.gaia.workflow.base.tools.SpringExpressionParser;
import cn.boommanpro.gaia.workflow.base.type.DataType;
import cn.boommanpro.gaia.workflow.base.type.NodeTypeEnum;
import cn.boommanpro.gaia.workflow.base.type.RefType;
import cn.boommanpro.gaia.workflow.infra.extend.node.BaseNode;
import lombok.Data;
import lombok.EqualsAndHashCode;
import lombok.extern.slf4j.Slf4j;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * 审批节点（2026-12-12 HITL 提案）：AI 干活、人拍板。
 *
 * <p>执行语义：memory 中已有本节点决策（恢复注入）→ 直接产出 {true, false,
 * approved, comment, editedInput} 走对应出边；否则调 chain.suspend(this)
 * 挂起运行——节点置 WAIT、不派发下游，由应用层登记审批记录并持久化链状态。
 * 恢复时引擎从本节点重新起跑，决策经 memory 键注入（Chain.APPROVAL_DECISION_KEY_PREFIX）。</p>
 *
 * <p>约束：不得置于 loop 容器内（LoopNodeParser 解析期拒绝，APPROVAL_IN_LOOP）——
 * 循环每轮迭代重置子链状态，外层挂起/恢复语义不覆盖循环内暂停。</p>
 */
@Slf4j
@Data
@EqualsAndHashCode(callSuper = true)
public class ApprovalNode extends BaseNode implements SuspendableNode {

    /** 决策来源标记（进输出 decisionSource，供审批中心/回放区分人工与超时代批） */
    public static final String SOURCE_USER = "user";
    public static final String SOURCE_TIMEOUT = "timeout";

    /** 审批说明（配置） */
    private String prompt = "";

    /** 待审内容引用（memory 引用表达式，如 "llm_1.result"；执行挂起时求值进审批卡） */
    private String contentRef = "";

    /** 超时秒数；0 = 不限时（默认） */
    private long timeoutSeconds = 0;

    /** 超时策略：auto_pass / auto_reject（timeoutSeconds>0 时生效） */
    private String timeoutPolicy = "auto_pass";

    /** 是否允许审批人修改后输入（回填 editedInput） */
    private boolean allowEditInput = false;

    /** 挂起时求值缓存的待审内容（transient：仅应用层登记审批记录时读取） */
    private transient Map<String, Object> pendingContent;

    @Override
    public Map<String, Object> execute(Chain chain) {
        Object decision = chain.getMemory().get(Chain.APPROVAL_DECISION_KEY_PREFIX + getId());
        if (decision instanceof Map) {
            @SuppressWarnings("unchecked")
            Map<String, Object> d = (Map<String, Object>) decision;
            boolean approved = Boolean.TRUE.equals(d.get("approved"));
            Map<String, Object> outputs = new HashMap<>();
            outputs.put("true", approved);
            outputs.put("false", !approved);
            outputs.put("approved", approved);
            outputs.put("comment", d.get("comment"));
            outputs.put("editedInput", d.get("editedInput"));
            outputs.put("decisionSource", d.get("source") != null ? d.get("source") : SOURCE_USER);
            return outputs;
        }

        // 无决策：求值待审内容（供审批卡展示），然后挂起。
        // 返回值不会被引擎消费——Chain 在 execute 返回后检测到 SUSPEND 直接置 WAIT。
        this.pendingContent = resolveContent(chain);
        chain.suspend(this);
        return Collections.emptyMap();
    }

    /** 解析待审内容引用：支持 "nodeId.field" 深层引用与常量字符串。 */
    private Map<String, Object> resolveContent(Chain chain) {
        Map<String, Object> payload = new HashMap<>();
        if (contentRef != null && !contentRef.isBlank()) {
            Object value = SpringExpressionParser.getInstance().getValue(contentRef.trim(), chain.getMemory());
            payload.put("content", value != null ? String.valueOf(value) : "");
        } else {
            payload.put("content", "");
        }
        payload.put("prompt", prompt != null ? prompt : "");
        payload.put("allowEditInput", allowEditInput);
        return payload;
    }

    /**
     * 固定输出声明（非动态派生节点）：parseOutputResult 只保留声明过的键——
     * true/false 供出边条件求值（nodeId.true / nodeId.false），approved/comment/
     * editedInput/decisionSource 供下游引用。与 defaults.json 的 outputs 声明保持同集。
     */
    @Override
    public List<Parameter> getOutputParameters() {
        List<Parameter> parameters = new ArrayList<>();
        for (String key : List.of("true", "false", "approved", "comment", "editedInput", "decisionSource")) {
            Parameter parameter = new Parameter();
            parameter.setName(key);
            parameter.setType("approved".equals(key) || "true".equals(key) || "false".equals(key)
                ? DataType.Boolean : DataType.String);
            parameter.setDescription(key);
            parameter.setRefType(RefType.REF);
            parameter.setRefValue(Collections.singletonList(key));
            parameters.add(parameter);
        }
        return parameters;
    }

    // ==================== SuspendableNode（应用层登记审批记录时读取） ====================

    @Override
    public String suspendTitle() {
        return name != null && !name.isBlank() ? name : "审批";
    }

    @Override
    public Map<String, Object> suspendPayload() {
        return pendingContent != null ? pendingContent : Collections.emptyMap();
    }

    @Override
    public long suspendTimeoutSeconds() {
        return timeoutSeconds;
    }

    @Override
    public String suspendTimeoutPolicy() {
        return timeoutPolicy != null ? timeoutPolicy : "auto_pass";
    }

    @Override
    public boolean suspendAllowEditInput() {
        return allowEditInput;
    }

    @Override
    public NodeTypeEnum getNodeType() {
        return NodeTypeEnum.APPROVAL;
    }

    /** 供 Chain 分派挂起时的类型判断（避免 instanceof 具体类耦合） */
    public static boolean isApproval(ChainNode node) {
        return node instanceof ApprovalNode;
    }
}
