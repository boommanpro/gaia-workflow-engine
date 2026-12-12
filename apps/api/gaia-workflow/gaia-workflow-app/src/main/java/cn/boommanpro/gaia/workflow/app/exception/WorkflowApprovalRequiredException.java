package cn.boommanpro.gaia.workflow.app.exception;

/**
 * 同步执行路径遇审批节点（2026-12-12 HITL 提案 D 项）：
 * REST /api/v1/wf、/api/execute 与 MCP /mcp/invoke 的 tools/call 都是同步语义，
 * 拿不到小时级阻塞结果——不挂起等待，返回结构化错误并指引改用编辑器试跑 /
 * webhook 异步触发（trigger-surface 提案落地后）。
 */
public class WorkflowApprovalRequiredException extends RuntimeException {

    public static final String CODE = "WORKFLOW_REQUIRES_APPROVAL";

    private final String nodeId;

    public WorkflowApprovalRequiredException(String nodeId) {
        super(CODE + ": 工作流包含人工审批节点（" + nodeId + "），同步调用不支持等待审批——"
            + "请在编辑器试跑，或通过异步触发通道（webhook）调用");
        this.nodeId = nodeId;
    }

    public String getNodeId() {
        return nodeId;
    }
}
