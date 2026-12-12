package cn.boommanpro.gaia.workflow.infra.manage.entity;

import com.baomidou.mybatisplus.annotation.*;
import lombok.Data;

import java.time.LocalDateTime;

/** HITL 审批记录（workflow_approval 表，2026-12-12 审批节点提案） */
@Data
@TableName("workflow_approval")
public class WorkflowApproval {

    /** UUID（不区分「不存在/已决策」的错误文案防枚举，与 webhook token 同思路） */
    @TableId(value = "id", type = IdType.ASSIGN_UUID)
    private String id;

    /** 挂起的运行任务 ID（workflow_run.task_id） */
    @TableField("task_id")
    private String taskId;

    /** 审批节点 ID（恢复续跑起点） */
    @TableField("node_id")
    private String nodeId;

    @TableField("workflow_code")
    private String workflowCode;

    /** 审批卡标题（节点名；SuspendableNode.suspendTitle） */
    @TableField("title")
    private String title;

    /** 审批说明（节点 prompt 配置） */
    @TableField("prompt")
    private String prompt;

    /** 挂起时求值的待审内容（JSON：content/prompt/allowEditInput） */
    @TableField("content_json")
    private String contentJson;

    /** pending / approved / rejected */
    @TableField("status")
    private String status;

    @TableField("decision_comment")
    private String decisionComment;

    /** 审批人修改后输入（allowEditInput=true 时可填；恢复时回填 approval.editedInput） */
    @TableField("edited_input")
    private String editedInput;

    /** 决策来源：user / timeout */
    @TableField("decision_source")
    private String decisionSource;

    @TableField("allow_edit_input")
    private Boolean allowEditInput;

    /** 超时秒数；0 = 不限时 */
    @TableField("timeout_seconds")
    private Long timeoutSeconds;

    /** auto_pass / auto_reject（timeout_seconds>0 时生效） */
    @TableField("timeout_policy")
    private String timeoutPolicy;

    /** 超时时刻（timeout_seconds=0 时为空） */
    @TableField("expires_at")
    private LocalDateTime expiresAt;

    /** 版本锁定 DSL（挂起运行的 schema；恢复续跑用，遵循 NC-08 不依赖执行时当前版本） */
    @TableField("schema_json")
    private String schemaJson;

    /** 链状态快照（Chain.captureState 产物；恢复时 restoreState） */
    @TableField("paused_context_json")
    private String pausedContextJson;

    @TableField("decided_at")
    private LocalDateTime decidedAt;

    /** 决策后新 run 的 taskId（续跑产生的新运行行） */
    @TableField("resumed_run_task_id")
    private String resumedRunTaskId;

    @TableField("created_at")
    private LocalDateTime createdAt;
}
