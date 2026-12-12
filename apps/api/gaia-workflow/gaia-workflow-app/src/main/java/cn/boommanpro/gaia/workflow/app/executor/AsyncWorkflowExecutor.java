package cn.boommanpro.gaia.workflow.app.executor;

import cn.boommanpro.gaia.workflow.app.domain.testrun.input.TaskRunInput;
import cn.boommanpro.gaia.workflow.app.domain.testrun.model.TaskInfo;

/**
 * 异步工作流执行器接口
 *
 * @author <a href="mailto:boommanpro@gmail.com">boommanpro</a>
 * @date 2025/08/22 16:10
 */
public interface AsyncWorkflowExecutor {

    /**
     * 异步执行工作流
     *
     * @param taskId 任务ID
     * @param taskInfo 任务信息
     * @param input 工作流输入参数
     */
    void executeAsync(String taskId, TaskInfo taskInfo, TaskRunInput input);

    /**
     * HITL（2026-12-12 审批节点）：从挂起节点异步续跑。
     *
     * @param taskId        任务 ID（沿用原 run 的 taskId）
     * @param taskInfo      重建的任务信息
     * @param input         输入（schema = 版本锁定 DSL；inputs = 审批决策注入键值）
     * @param resumeNodeId  挂起节点 ID
     * @param pausedState   挂起时捕获的链状态（{@link cn.boommanpro.gaia.workflow.base.model.Chain#captureState()}）；
     *                      null 表示不恢复上下文（仅从该节点起跑）
     */
    void executeResumeAsync(String taskId, TaskInfo taskInfo, TaskRunInput input,
                            String resumeNodeId, java.util.Map<String, Object> pausedState);
}

