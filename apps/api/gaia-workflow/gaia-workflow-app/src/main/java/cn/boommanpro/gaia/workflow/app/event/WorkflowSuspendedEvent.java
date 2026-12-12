package cn.boommanpro.gaia.workflow.app.event;

import cn.boommanpro.gaia.workflow.app.domain.testrun.input.TaskRunInput;
import cn.boommanpro.gaia.workflow.app.domain.testrun.model.TaskInfo;
import cn.boommanpro.gaia.workflow.base.GaiaWorkflow;
import lombok.Getter;

/**
 * 工作流挂起事件（2026-12-12 HITL 审批节点）。
 * 执行器在完成回调里检测到 SUSPEND 后发布；WorkflowApprovalService 监听并完成
 * 审批登记 + 链状态快照落库。以事件解耦 executor ↔ approvalService（后者恢复续跑
 * 需要调 executor 的 executeResumeAsync，直接互调会循环依赖）。
 */
@Getter
public class WorkflowSuspendedEvent {

    private final String taskId;
    private final TaskInfo taskInfo;
    private final GaiaWorkflow workflow;
    private final TaskRunInput input;

    public WorkflowSuspendedEvent(String taskId, TaskInfo taskInfo, GaiaWorkflow workflow, TaskRunInput input) {
        this.taskId = taskId;
        this.taskInfo = taskInfo;
        this.workflow = workflow;
        this.input = input;
    }
}
