package cn.boommanpro.gaia.workflow.infra.extend.node.approval;

import cn.boommanpro.gaia.workflow.base.GaiaWorkflow;
import cn.boommanpro.gaia.workflow.infra.extend.node.BaseNodeParser;
import cn.hutool.json.JSONObject;

/**
 * 审批节点解析器（2026-12-12 HITL 提案）。
 * data 字段：prompt / contentRef / timeoutSeconds / timeoutPolicy / allowEditInput。
 */
public class ApprovalNodeParser extends BaseNodeParser<ApprovalNode> {

    @Override
    public ApprovalNode buildInstance(JSONObject nodeJSONObject, GaiaWorkflow workflow) {
        ApprovalNode node = new ApprovalNode();
        JSONObject data = nodeJSONObject.getJSONObject("data");
        if (data != null) {
            node.setPrompt(data.getStr("prompt", ""));
            node.setContentRef(data.getStr("contentRef", ""));
            Long timeout = data.getLong("timeoutSeconds");
            node.setTimeoutSeconds(timeout != null && timeout > 0 ? timeout : 0);
            String policy = data.getStr("timeoutPolicy");
            node.setTimeoutPolicy("auto_reject".equals(policy) ? "auto_reject" : "auto_pass");
            node.setAllowEditInput(Boolean.TRUE.equals(data.getBool("allowEditInput")));
        }
        return node;
    }
}
