package cn.boommanpro.gaia.workflow.app.service;

import cn.boommanpro.gaia.workflow.app.domain.testrun.input.TaskRunInput;
import cn.boommanpro.gaia.workflow.app.domain.testrun.model.TaskInfo;
import cn.boommanpro.gaia.workflow.app.event.WorkflowSuspendedEvent;
import cn.boommanpro.gaia.workflow.app.executor.AsyncWorkflowExecutor;
import cn.boommanpro.gaia.workflow.base.model.Chain;
import cn.boommanpro.gaia.workflow.base.model.ChainNode;
import cn.boommanpro.gaia.workflow.base.model.SuspendableNode;
import cn.boommanpro.gaia.workflow.infra.manage.entity.WorkflowApproval;
import cn.boommanpro.gaia.workflow.infra.manage.entity.WorkflowRun;
import cn.boommanpro.gaia.workflow.infra.manage.service.WorkflowApprovalService;
import cn.boommanpro.gaia.workflow.infra.manage.service.WorkflowRunService;
import cn.hutool.json.JSONUtil;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import com.baomidou.mybatisplus.core.conditions.update.UpdateWrapper;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * HITL 审批编排（2026-12-12 审批节点提案）：登记 → 决策 → 恢复续跑 → 超时代管。
 *
 * <p>挂起登记：监听 {@link WorkflowSuspendedEvent}（executor 完成回调发布，事件解耦
 * executor ↔ 本服务的循环依赖），捕获链状态快照 + 版本锁定 schema 落
 * workflow_approval（一行即自足恢复单元，跨重启可恢复），并落一行
 * waiting_approval 的 run 留痕。</p>
 *
 * <p>决策恢复：校验 pending（幂等，非 pending 返回当前状态）→ 用快照重建链上下文 →
 * executeResumeAsync 从审批节点起跑（决策经 memory 注入键
 * {@link Chain#APPROVAL_DECISION_KEY_PREFIX}）→ 节点二次执行产出真实输出走对应出边。</p>
 */
@Slf4j
@Service
public class ApprovalOrchestrator {

    /** 快照单列上限：与运行历史 60k/节点同思路的总量保护（memory 含全部节点输出） */
    private static final int PAUSED_CONTEXT_MAX = 400_000;

    private final WorkflowApprovalService approvalService;
    private final WorkflowRunService runService;
    private final AsyncWorkflowExecutor asyncWorkflowExecutor;
    private final cn.boommanpro.gaia.workflow.app.service.TaskRepository taskRepository;

    public ApprovalOrchestrator(WorkflowApprovalService approvalService,
                                WorkflowRunService runService,
                                AsyncWorkflowExecutor asyncWorkflowExecutor,
                                TaskRepository taskRepository) {
        this.approvalService = approvalService;
        this.runService = runService;
        this.asyncWorkflowExecutor = asyncWorkflowExecutor;
        this.taskRepository = taskRepository;
    }

    // ==================== 挂起登记 ====================

    @EventListener
    public void onWorkflowSuspended(WorkflowSuspendedEvent event) {
        try {
            ChainNode suspendedNode = event.getWorkflow().getSuspendedNode();
            if (!(suspendedNode instanceof SuspendableNode)) {
                log.warn("[approval] 挂起节点不是可审批节点，运行按失败处理 taskId={}", event.getTaskId());
                return;
            }
            SuspendableNode node = (SuspendableNode) suspendedNode;

            String chainStateJson = safeJson(event.getWorkflow().captureState(), PAUSED_CONTEXT_MAX);
            WorkflowApproval approval = new WorkflowApproval();
            approval.setTaskId(event.getTaskId());
            approval.setNodeId(suspendedNode.getId());
            approval.setWorkflowCode(resolveWorkflowCode(event));
            approval.setTitle(node.suspendTitle());
            approval.setPrompt(node.suspendPayload().get("prompt") != null
                ? String.valueOf(node.suspendPayload().get("prompt")) : "");
            approval.setContentJson(safeJson(node.suspendPayload(), 60_000));
            approval.setStatus("pending");
            approval.setAllowEditInput(node.suspendAllowEditInput());
            approval.setTimeoutSeconds(node.suspendTimeoutSeconds());
            approval.setTimeoutPolicy(node.suspendTimeoutPolicy());
            approval.setSchemaJson(event.getTaskInfo().getSchema());
            approval.setPausedContextJson(chainStateJson);
            LocalDateTime now = LocalDateTime.now();
            approval.setCreatedAt(now);
            if (node.suspendTimeoutSeconds() > 0) {
                approval.setExpiresAt(now.plusSeconds(node.suspendTimeoutSeconds()));
            }
            approvalService.save(approval);

            recordWaitingRun(event, approval, now);
            log.info("[approval] 审批已登记 approvalId={} taskId={} node={} timeout={}s",
                approval.getId(), event.getTaskId(), suspendedNode.getId(), node.suspendTimeoutSeconds());
        } catch (Exception e) {
            // 登记失败：运行卡在 WAITING_APPROVAL 且无恢复单元——按失败留痕，不给半挂起状态
            log.error("[approval] 审批登记失败，运行标记失败 taskId={}", event.getTaskId(), e);
            markRunFailed(event.getTaskId(), e.getMessage());
        }
    }

    /** 挂起留痕：独立 run 行（status=waiting_approval，无 finished_at）；续跑完成另落终态行。 */
    private void recordWaitingRun(WorkflowSuspendedEvent event, WorkflowApproval approval, LocalDateTime now) {
        WorkflowRun run = new WorkflowRun();
        run.setTaskId(event.getTaskId());
        run.setWorkflowCode(approval.getWorkflowCode());
        run.setStatus("waiting_approval");
        run.setInputsJson(safeJson(event.getInput() != null ? event.getInput().getInputs() : null, 60_000));
        run.setNodeCount(event.getTaskInfo().getNodeReports() != null
            ? event.getTaskInfo().getNodeReports().size() : 0);
        run.setTriggerChannel(event.getInput() != null && event.getInput().getTriggerChannel() != null
            && !event.getInput().getTriggerChannel().isBlank()
            ? event.getInput().getTriggerChannel() : "editor");
        run.setScheduleId(event.getInput() != null ? event.getInput().getScheduleId() : null);
        run.setStartedAt(now);
        run.setCreatedAt(now);
        runService.save(run);
    }

    private void markRunFailed(String taskId, String message) {
        try {
            WorkflowRun run = runService.getOne(new QueryWrapper<WorkflowRun>().eq("task_id", taskId).last("LIMIT 1"));
            if (run != null) {
                run.setStatus("failed");
                run.setErrorMessage("审批登记失败: " + message);
                run.setFinishedAt(LocalDateTime.now());
                runService.updateById(run);
            }
        } catch (Exception ignore) {
            // 留痕失败不影响主流程
        }
    }

    // ==================== 决策与恢复 ====================

    /**
     * 审批决策并恢复续跑。幂等：非 pending 直接返回当前状态，不重复派发。
     *
     * @return {status, approvalId, resumedTaskId?}；status=pending 表示决策前已是终态/不存在
     */
    public Map<String, Object> decide(String approvalId, boolean approved, String comment,
                                      String editedInput, String source) {
        WorkflowApproval approval = approvalService.getById(approvalId);
        Map<String, Object> result = new LinkedHashMap<>();
        if (approval == null) {
            result.put("status", "not_found");
            result.put("approvalId", approvalId);
            return result;
        }
        if (!"pending".equals(approval.getStatus())) {
            result.put("status", approval.getStatus());
            result.put("approvalId", approvalId);
            return result;
        }

        // CAS 抢占（超时扫描与人工决策并发时只允许一方派发）
        boolean claimed = approvalService.update(new UpdateWrapper<WorkflowApproval>()
            .eq("id", approvalId)
            .eq("status", "pending")
            .set("status", approved ? "approved" : "rejected")
            .set("decision_comment", comment)
            .set("edited_input", editedInput)
            .set("decision_source", source)
            .set("decided_at", LocalDateTime.now()));
        if (!claimed) {
            WorkflowApproval latest = approvalService.getById(approvalId);
            result.put("status", latest != null ? latest.getStatus() : "not_found");
            result.put("approvalId", approvalId);
            return result;
        }

        String resumedTaskId = dispatchResume(approval, approved, comment, editedInput, source);
        approvalService.update(new UpdateWrapper<WorkflowApproval>()
            .eq("id", approvalId)
            .set("resumed_run_task_id", resumedTaskId));

        result.put("status", approved ? "approved" : "rejected");
        result.put("approvalId", approvalId);
        result.put("resumedTaskId", resumedTaskId);
        return result;
    }

    /** 用快照重建链上下文，从审批节点续跑（新 taskId = 新 run 行）。 */
    private String dispatchResume(WorkflowApproval approval, boolean approved, String comment,
                                  String editedInput, String source) {
        String resumedTaskId = UUID.randomUUID().toString();

        Map<String, Object> decision = new HashMap<>();
        decision.put("approved", approved);
        decision.put("comment", comment);
        decision.put("editedInput", editedInput);
        decision.put("source", source);

        Map<String, Object> resumeInputs = new HashMap<>();
        resumeInputs.put(Chain.APPROVAL_DECISION_KEY_PREFIX + approval.getNodeId(), decision);

        TaskRunInput input = new TaskRunInput();
        input.setSchema(approval.getSchemaJson());
        input.setInputs(resumeInputs);
        input.setWorkflowCode(approval.getWorkflowCode());
        input.setTriggerChannel(resumeChannel(approval.getTaskId()));

        TaskInfo taskInfo = new TaskInfo(approval.getSchemaJson(), resumeInputs);
        taskRepository.saveTask(resumedTaskId, taskInfo);

        Map<String, Object> pausedState = parsePausedContext(approval.getPausedContextJson());
        asyncWorkflowExecutor.executeResumeAsync(resumedTaskId, taskInfo, input,
            approval.getNodeId(), pausedState);
        log.info("[approval] 决策已派发恢复 approvalId={} {} resumedTaskId={}",
            approval.getId(), approved ? "approve" : "reject", resumedTaskId);
        return resumedTaskId;
    }

    /** 续跑行沿用原触发通道（同一次业务运行的第二段）。 */
    private String resumeChannel(String originalTaskId) {
        WorkflowRun run = runService.getOne(
            new QueryWrapper<WorkflowRun>().eq("task_id", originalTaskId).last("LIMIT 1"));
        return run != null && run.getTriggerChannel() != null ? run.getTriggerChannel() : "editor";
    }

    private Map<String, Object> parsePausedContext(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            return JSONUtil.parseObj(json);
        } catch (Exception e) {
            log.warn("[approval] 链状态快照解析失败，恢复仅从审批节点起跑（并行分支上下文缺失）: {}", e.getMessage());
            return null;
        }
    }

    // ==================== 查询 ====================

    public List<WorkflowApproval> listPending() {
        return approvalService.list(new QueryWrapper<WorkflowApproval>()
            .eq("status", "pending").orderByDesc("created_at").last("LIMIT 100"));
    }

    public Page<WorkflowApproval> listAll(String status, int page, int size) {
        QueryWrapper<WorkflowApproval> wrapper = new QueryWrapper<WorkflowApproval>().orderByDesc("id");
        if (status != null && !status.isBlank()) {
            wrapper.eq("status", status);
        }
        return approvalService.page(new Page<>(Math.max(1, page), Math.min(100, Math.max(1, size))), wrapper);
    }

    // ==================== 超时代管 ====================

    /** 到期代批（ApprovalTimeoutScanner 每 30s 调用）；CAS 抢占防与人工决策重复派发。 */
    public int processTimeouts() {
        List<WorkflowApproval> due = approvalService.list(new QueryWrapper<WorkflowApproval>()
            .eq("status", "pending")
            .isNotNull("expires_at")
            .le("expires_at", LocalDateTime.now()));
        int dispatched = 0;
        for (WorkflowApproval approval : due) {
            boolean autoPass = !"auto_reject".equals(approval.getTimeoutPolicy());
            Map<String, Object> result = decide(approval.getId(), autoPass,
                autoPass ? "超时自动通过（timeoutPolicy=auto_pass）" : "超时自动拒绝（timeoutPolicy=auto_reject）",
                null, cn.boommanpro.gaia.workflow.infra.extend.node.approval.ApprovalNode.SOURCE_TIMEOUT);
            if (!"pending".equals(result.get("status"))) {
                dispatched++;
            }
        }
        return dispatched;
    }

    // ==================== 内部 ====================

    private String resolveWorkflowCode(WorkflowSuspendedEvent event) {
        if (event.getInput() != null && event.getInput().getWorkflowCode() != null
                && !event.getInput().getWorkflowCode().isBlank()) {
            return event.getInput().getWorkflowCode();
        }
        try {
            String code = JSONUtil.parseObj(event.getTaskInfo().getSchema()).getStr("workflowCode");
            return code != null && !code.isBlank() ? code : null;
        } catch (Exception ignore) {
            return null;
        }
    }

    private String safeJson(Object value, int max) {
        if (value == null) {
            return null;
        }
        try {
            String json = JSONUtil.toJsonStr(value);
            return json.length() > max ? json.substring(0, max) + "…(truncated)" : json;
        } catch (Exception e) {
            return null;
        }
    }
}
