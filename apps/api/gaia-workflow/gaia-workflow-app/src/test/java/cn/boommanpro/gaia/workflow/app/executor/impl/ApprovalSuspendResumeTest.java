package cn.boommanpro.gaia.workflow.app.executor.impl;

import cn.boommanpro.gaia.workflow.base.GaiaWorkflow;
import cn.boommanpro.gaia.workflow.base.model.Chain;
import cn.boommanpro.gaia.workflow.base.model.ChainNode;
import cn.boommanpro.gaia.workflow.base.model.ChainNodeExecuteInfo;
import cn.boommanpro.gaia.workflow.base.type.ChainNodeStatus;
import cn.boommanpro.gaia.workflow.base.type.ChainStatus;
import cn.boommanpro.gaia.workflow.infra.extend.node.ChainParserManager;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * HITL 审批节点引擎级测试（2026-12-12 审批节点提案验收 A2/A3/A4）：
 * 挂起语义（SUSPEND + 节点 WAIT + 下游未派发）、快照捕获/恢复、
 * 决策续跑（走对应出边、editedInput/comment 回填）、APPROVAL_IN_LOOP 校验。
 */
class ApprovalSuspendResumeTest {

    @BeforeAll
    static void registerParsers() {
        // ChainParserManager 为 Spring @PostConstruct 装配，纯单测手动初始化解析器表
        new ChainParserManager().initParserMap();
    }

    /** start → approval →(true/false)→ end：双端口出边汇合同一 end */
    private static final String SCHEMA = "{\"nodes\":["
        + "{\"id\":\"start_1\",\"type\":\"start\",\"data\":{\"title\":\"Start\",\"outputs\":{\"type\":\"object\",\"properties\":{}}}},"
        + "{\"id\":\"approval_1\",\"type\":\"approval\",\"data\":{\"title\":\"周报签发\",\"prompt\":\"请确认\",\"contentRef\":\"\",\"timeoutSeconds\":0,\"timeoutPolicy\":\"auto_pass\",\"allowEditInput\":true}},"
        + "{\"id\":\"end_1\",\"type\":\"end\",\"data\":{\"title\":\"End\"}}"
        + "],\"edges\":["
        + "{\"sourceNodeID\":\"start_1\",\"targetNodeID\":\"approval_1\"},"
        + "{\"sourceNodeID\":\"approval_1\",\"targetNodeID\":\"end_1\",\"sourcePortID\":\"true\"},"
        + "{\"sourceNodeID\":\"approval_1\",\"targetNodeID\":\"end_1\",\"sourcePortID\":\"false\"}"
        + "]}";

    @Test
    @DisplayName("挂起：异步运行停在审批节点（SUSPEND + WAIT），end 未执行")
    void suspendStopsAtApprovalNode() throws Exception {
        GaiaWorkflow workflow = new GaiaWorkflow(SCHEMA);
        Map<String, Object> result = workflow.runAsync(new HashMap<>()).get(10, TimeUnit.SECONDS);

        assertTrue(workflow.isSuspended(), "运行应停在审批节点（SUSPEND）");
        assertEquals("approval_1", workflow.getSuspendedNode().getId());
        assertNull(result, "挂起完成回调不带输出");
        assertEquals(ChainStatus.SUSPEND, workflow.toChain().getChainStatus());

        ChainNode approval = nodeById(workflow, "approval_1");
        assertEquals(ChainNodeStatus.WAIT, approval.getStatus(), "审批节点应为 WAIT");
        assertEquals(ChainNodeStatus.READY, nodeById(workflow, "end_1").getStatus(), "下游 end 不应被派发");
        ChainNodeExecuteInfo approvalInfo = workflow.toChain().getExecuteInfoMap().get("approval_1");
        assertTrue(approvalInfo != null && approvalInfo.getStatus() == ChainNodeStatus.WAIT,
            "执行信息应记录 WAIT");
    }

    @Test
    @DisplayName("恢复：快照捕获→重建链→通过续跑走 true 出边，end 执行、editedInput/comment 回填")
    void resumeAfterApprove() throws Exception {
        GaiaWorkflow workflow = new GaiaWorkflow(SCHEMA);
        workflow.runAsync(new HashMap<>()).get(10, TimeUnit.SECONDS);
        assertTrue(workflow.isSuspended());
        Map<String, Object> snapshot = workflow.captureState();
        assertFalse(snapshot.isEmpty());

        // 重建链（模拟重启后恢复）：restoreState + 从审批节点续跑
        GaiaWorkflow restored = new GaiaWorkflow(SCHEMA);
        restored.restoreState(snapshot);
        Map<String, Object> decision = new HashMap<>();
        decision.put("approved", true);
        decision.put("comment", "内容没问题");
        decision.put("editedInput", "第二段改为模板中心数据");
        decision.put("source", "user");
        Map<String, Object> resumeVars = new HashMap<>();
        resumeVars.put(Chain.APPROVAL_DECISION_KEY_PREFIX + "approval_1", decision);

        restored.resumeFromAsync("approval_1", resumeVars).get(10, TimeUnit.SECONDS);

        assertFalse(restored.isSuspended(), "续跑后不应再处于挂起态");
        Chain chain = restored.toChain();
        assertEquals(ChainStatus.FINISHED_NORMAL, chain.getChainStatus(), "续跑应正常收敛");
        assertEquals(ChainNodeStatus.FINISHED, nodeById(restored, "end_1").getStatus(), "end 应已执行");

        Map<String, Object> approvalOutput = chainOutput(chain, "approval_1");
        assertEquals(Boolean.TRUE, approvalOutput.get("approved"));
        assertEquals("内容没问题", approvalOutput.get("comment"));
        assertEquals("第二段改为模板中心数据", approvalOutput.get("editedInput"));
        assertEquals(Boolean.TRUE, approvalOutput.get("true"));
        assertEquals(Boolean.FALSE, approvalOutput.get("false"));
    }

    @Test
    @DisplayName("恢复：拒绝走 false 出边，同样收敛且 approved=false")
    void resumeAfterReject() throws Exception {
        GaiaWorkflow workflow = new GaiaWorkflow(SCHEMA);
        workflow.runAsync(new HashMap<>()).get(10, TimeUnit.SECONDS);
        Map<String, Object> snapshot = workflow.captureState();

        GaiaWorkflow restored = new GaiaWorkflow(SCHEMA);
        restored.restoreState(snapshot);
        Map<String, Object> decision = new HashMap<>();
        decision.put("approved", false);
        decision.put("comment", "数据有误");
        Map<String, Object> resumeVars = new HashMap<>();
        resumeVars.put(Chain.APPROVAL_DECISION_KEY_PREFIX + "approval_1", decision);

        restored.resumeFromAsync("approval_1", resumeVars).get(10, TimeUnit.SECONDS);

        assertFalse(restored.isSuspended());
        assertEquals(ChainStatus.FINISHED_NORMAL, restored.toChain().getChainStatus());
        Map<String, Object> approvalOutput = chainOutput(restored.toChain(), "approval_1");
        assertEquals(Boolean.FALSE, approvalOutput.get("approved"));
        assertEquals(Boolean.TRUE, approvalOutput.get("false"));
    }

    @Test
    @DisplayName("恢复链状态还原：已完成节点保持终态、审批 WAIT、下游 READY")
    void restoreKeepsFinishedNodesTerminal() throws Exception {
        GaiaWorkflow workflow = new GaiaWorkflow(SCHEMA);
        workflow.runAsync(new HashMap<>()).get(10, TimeUnit.SECONDS);
        Map<String, Object> snapshot = workflow.captureState();

        GaiaWorkflow restored = new GaiaWorkflow(SCHEMA);
        restored.restoreState(snapshot);
        // start 在快照里是 FINISHED——恢复链不重跑（waitForCompletion 以节点终态收敛）；
        // approval 保持 WAIT（executeResumeAsync 会把恢复节点翻回 READY）；end 尚未派发
        assertEquals(ChainNodeStatus.FINISHED, nodeById(restored, "start_1").getStatus());
        assertEquals(ChainNodeStatus.WAIT, nodeById(restored, "approval_1").getStatus());
        assertEquals(ChainNodeStatus.READY, nodeById(restored, "end_1").getStatus());
    }

    @Test
    @DisplayName("APPROVAL_IN_LOOP：审批节点在 loop 容器内解析期拒绝")
    void approvalInsideLoopRejected() {
        String loopSchema = "{\"nodes\":["
            + "{\"id\":\"start_1\",\"type\":\"start\",\"data\":{\"title\":\"Start\",\"outputs\":{\"type\":\"object\",\"properties\":{}}}},"
            + "{\"id\":\"loop_1\",\"type\":\"loop\",\"data\":{\"title\":\"Loop\"},\"blocks\":["
            + "{\"id\":\"approval_in_loop\",\"type\":\"approval\",\"data\":{\"title\":\"内嵌审批\",\"prompt\":\"x\"}}"
            + "],\"edges\":[]},"
            + "{\"id\":\"end_1\",\"type\":\"end\",\"data\":{\"title\":\"End\"}}"
            + "],\"edges\":["
            + "{\"sourceNodeID\":\"start_1\",\"targetNodeID\":\"loop_1\"},"
            + "{\"sourceNodeID\":\"loop_1\",\"targetNodeID\":\"end_1\"}"
            + "]}";
        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class,
            () -> new GaiaWorkflow(loopSchema).toChain());
        assertTrue(ex.getMessage().contains("APPROVAL_IN_LOOP"),
            "循环内审批应被 APPROVAL_IN_LOOP 拒绝，实际: " + ex.getMessage());
    }

    // ==================== 内部 ====================

    private static ChainNode nodeById(GaiaWorkflow workflow, String nodeId) {
        for (ChainNode node : workflow.toChain().getNodes()) {
            if (nodeId.equals(node.getId())) {
                return node;
            }
        }
        throw new AssertionError("节点不存在: " + nodeId);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> chainOutput(Chain chain, String nodeId) {
        Object value = chain.getMemory().get(nodeId);
        if (value instanceof Map) {
            return (Map<String, Object>) value;
        }
        throw new AssertionError("节点输出缺失: " + nodeId);
    }
}
