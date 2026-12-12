package cn.boommanpro.gaia.workflow.app.controller.api;

import cn.boommanpro.gaia.workflow.app.chat.WorkflowChatEventBus;
import cn.boommanpro.gaia.workflow.app.domain.testrun.input.TaskRunInput;
import cn.boommanpro.gaia.workflow.app.domain.testrun.model.NodeStatus;
import cn.boommanpro.gaia.workflow.app.domain.testrun.model.TaskInfo;
import cn.boommanpro.gaia.workflow.app.service.TaskRepository;
import cn.boommanpro.gaia.workflow.app.service.WorkflowTaskService;
import cn.boommanpro.gaia.workflow.app.service.WorkflowDslValidator;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflow;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflowApi;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflowVersion;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowApiService;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowService;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowVersionService;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.CrossOrigin;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * 对话运行面（2026-12-12 对话运行面提案 A）：已发布工作流的人的对话入口。
 *
 * <p>执行语义（R1）：一条消息 = 一次工作流执行（trigger_channel=chat，走完整校验链）；
 * history 由前端按 start 声明注入（未声明的工作流零改动兼容）。事件通道：节点级
 * 事件 + run_finished(run_waiting)，服务端以任务报告为事实源 300ms 差分推进，
 * 总线缓冲供断线 Last-Event-ID 精确重放。token 级流式另案。</p>
 *
 * <p>鉴权（R4）：跟随本地信任模式；gaia.auth.enabled=true 时 /api/** 由
 * AuthInterceptor 统一拦截（本控制器路径以 /api/ 开头自动纳入）。</p>
 */
@Slf4j
@RestController
@RequestMapping("api/v1/app")
@CrossOrigin(origins = "*", allowCredentials = "false", allowedHeaders = "*",
    methods = {RequestMethod.GET, RequestMethod.POST, RequestMethod.OPTIONS})
public class GaiaWorkflowChatController {

    private final WorkflowTaskService workflowTaskService;
    private final TaskRepository taskRepository;
    private final GaiaWorkflowApiService apiService;
    private final GaiaWorkflowService workflowService;
    private final GaiaWorkflowVersionService workflowVersionService;
    private final WorkflowChatEventBus eventBus;

    /** 进行中 chat 执行的差分游标：executionId → 上次已上报的节点状态 */
    private final Map<String, Map<String, String>> progressCursors = new ConcurrentHashMap<>();

    private static final ScheduledExecutorService DIFF_EXECUTOR = new ScheduledThreadPoolExecutor(1, r -> {
        Thread t = new Thread(r, "chat-event-diff");
        t.setDaemon(true);
        return t;
    });

    @Autowired
    public GaiaWorkflowChatController(WorkflowTaskService workflowTaskService,
                                      TaskRepository taskRepository,
                                      GaiaWorkflowApiService apiService,
                                      GaiaWorkflowService workflowService,
                                      GaiaWorkflowVersionService workflowVersionService,
                                      WorkflowChatEventBus eventBus) {
        this.workflowTaskService = workflowTaskService;
        this.taskRepository = taskRepository;
        this.apiService = apiService;
        this.workflowService = workflowService;
        this.workflowVersionService = workflowVersionService;
        this.eventBus = eventBus;
    }

    /**
     * 发送消息 = 触发一次执行。
     * body: {message: string, history?: [{role, content}], sessionId?}
     * start 节点声明了 message/history 入参的工作流自动收到对应字段（未声明的忽略多余键，
     * 入参校验由执行链负责——与 /api/execute 同一校验语义）。
     */
    @PostMapping("{workflowCode}/chat")
    public ResponseEntity<Map<String, Object>> chat(@PathVariable String workflowCode,
                                                    @RequestBody Map<String, Object> body) {
        GaiaWorkflowApi api = apiService.getMeta(workflowCode);
        if (api == null || api.getStatus() == null || api.getStatus() != 1) {
            return error(HttpStatus.NOT_FOUND, "工作流未发布或不存在（对话入口跟随发布状态）");
        }

        String message = body.get("message") != null ? body.get("message").toString() : "";
        if (message.isBlank()) {
            return error(HttpStatus.BAD_REQUEST, "message 不能为空");
        }
        if (message.length() > 20_000) {
            return error(HttpStatus.BAD_REQUEST, "message 超长（上限 20000 字符）");
        }

        Map<String, Object> inputs = new HashMap<>();
        inputs.put("message", message);
        Object history = body.get("history");
        if (history instanceof List) {
            inputs.put("history", history);
        }

        // 发布时已校验过的 DSL，这里仍走 runWorkflow 的统一校验链（NC-05 无旁路）
        TaskRunInput input = new TaskRunInput();
        input.setSchema(null);
        // schema 取该发布记录锁定的版本 DSL：gaia_workflow_api 记录的是发布时版本，
        // 与 MCP invoke/REST invoke 同源读取（当前生效版本）
        String schema = resolveSchema(workflowCode);
        if (schema == null) {
            return error(HttpStatus.NOT_FOUND, "工作流生效版本不存在");
        }
        java.util.List<WorkflowDslValidator.Issue> issues = WorkflowDslValidator.validate(schema);
        if (WorkflowDslValidator.hasErrors(issues)) {
            return error(HttpStatus.CONFLICT, "工作流校验未通过：" + WorkflowDslValidator.errorSummary(issues));
        }
        input.setSchema(schema);
        input.setInputs(inputs);
        input.setWorkflowCode(workflowCode);
        input.setTriggerChannel("chat");

        try {
            cn.boommanpro.gaia.workflow.app.domain.testrun.output.TaskRunOutput output =
                workflowTaskService.runWorkflow(input);
            if (output.getTaskID() == null) {
                return error(HttpStatus.CONFLICT, "工作流无法运行：校验未通过");
            }
            Map<String, Object> result = new LinkedHashMap<>();
            result.put("executionId", output.getTaskID());
            result.put("published", true);
            return ResponseEntity.ok(result);
        } catch (Exception e) {
            log.warn("[app-chat] 执行触发失败 workflow={}: {}", workflowCode, e.getMessage());
            return error(HttpStatus.INTERNAL_SERVER_ERROR, "执行触发失败: " + e.getMessage());
        }
    }

    /** 事件流（SSE）：seq 单调 + Last-Event-ID 精确重放 + 20s 心跳（喂前端看门狗）。 */
    @GetMapping(value = "{workflowCode}/chat/{executionId}/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter events(@PathVariable String workflowCode,
                             @PathVariable String executionId,
                             @RequestHeader(value = "Last-Event-ID", required = false) Long lastEventId) {
        SseEmitter emitter = new SseEmitter(0L);
        cn.boommanpro.gaia.workflow.app.agent.event.SseStreamWriter writer =
            new cn.boommanpro.gaia.workflow.app.agent.event.SseStreamWriter(emitter, "app-chat-" + executionId);
        AtomicReference<Runnable> unsubscribeRef = new AtomicReference<>(() -> { });

        java.util.concurrent.ScheduledFuture<?> heartbeat = AgentSseHeartbeat.pool.scheduleAtFixedRate(() -> {
            try {
                writer.ping();
            } catch (Exception e) {
                try {
                    emitter.complete();
                } catch (Exception ignored) {
                    // ignore
                }
            }
        }, 20, 20, TimeUnit.SECONDS);

        Runnable cleanup = () -> {
            heartbeat.cancel(false);
            writer.close();
            Runnable unsub = unsubscribeRef.get();
            if (unsub != null) {
                unsub.run();
            }
        };
        emitter.onCompletion(cleanup);
        emitter.onTimeout(cleanup);

        // SseStreamWriter.send(seq,type,data) 签名与 Subscriber 一致，lambda 桥接
        WorkflowChatEventBus.Subscriber subscriber = writer::send;
        unsubscribeRef.set(eventBus.subscribe(executionId, lastEventId, subscriber));
        DIFF_EXECUTOR.execute(() -> pumpEvents(executionId));
        return emitter;
    }

    /** 会话本地摘要（v1 会话历史在前端 localStorage；此端点给出该工作流近期运行留痕） */
    @GetMapping("{workflowCode}/chat/runs")
    public Map<String, Object> recentRuns(@PathVariable String workflowCode) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("workflowCode", workflowCode);
        result.put("note", "会话历史由前端本地保存；运行记录可在工作流管理 → 运行历史查看（trigger_channel=chat）");
        return result;
    }

    // ==================== 差分推进（任务报告 → 事件） ====================

    private void pumpEvents(String executionId) {
        Map<String, String> cursor = progressCursors.computeIfAbsent(executionId, k -> new ConcurrentHashMap<>());
        boolean publishedStart = !cursor.isEmpty();
        for (int i = 0; i < 3000; i++) { // 上限 ≈ 15 分钟（300ms × 3000），防悬挂
            TaskInfo taskInfo = taskRepository.getTask(executionId);
            if (taskInfo == null) {
                // 重启丢失（内存仓）：发布 run_failed，前端给出明确文案
                if (publishedStart || !cursor.isEmpty()) {
                    publish(executionId, "run_failed", new JSONObject()
                        .set("error", "执行上下文不可用（服务可能已重启）"));
                }
                progressCursors.remove(executionId);
                return;
            }
            if (!publishedStart) {
                publish(executionId, "run_started", new JSONObject().set("executionId", executionId));
            }
            // 节点差分
            Map<String, cn.boommanpro.gaia.workflow.app.domain.testrun.model.NodeReport> reports = taskInfo.getNodeReports();
            if (reports != null) {
                List<String> ids = new ArrayList<>(reports.keySet());
                for (String nodeId : ids) {
                    NodeStatus status = NodeStatus.fromValue(reports.get(nodeId).getStatus());
                    String state = status.getValue();
                    String previous = cursor.get(nodeId);
                    if (state.equals(previous)) {
                        continue;
                    }
                    if ("processing".equals(state)) {
                        publish(executionId, "node_started", new JSONObject()
                            .set("nodeId", nodeId).set("status", state));
                    } else if ("succeeded".equals(state) || "failed".equals(state) || "canceled".equals(state)) {
                        JSONObject data = new JSONObject()
                            .set("nodeId", nodeId)
                            .set("status", state)
                            .set("timeCostMs", reports.get(nodeId).getTimeCost());
                        if ("failed".equals(state) && reports.get(nodeId).getSnapshots() != null
                                && !reports.get(nodeId).getSnapshots().isEmpty()) {
                            Object last = reports.get(nodeId).getSnapshots()
                                .get(reports.get(nodeId).getSnapshots().size() - 1);
                            if (last instanceof JSONObject && ((JSONObject) last).get("error") != null) {
                                data.set("error", ((JSONObject) last).get("error"));
                            } else if (last instanceof Map && ((Map<?, ?>) last).get("error") != null) {
                                data.set("error", ((Map<?, ?>) last).get("error"));
                            }
                        }
                        publish(executionId, "node_finished", data);
                    }
                    cursor.put(nodeId, state);
                }
            }

            // 终态
            String workflowStatus = taskInfo.getWorkflowStatus().getStatus();
            if (taskInfo.getWorkflowStatus().isTerminated()) {
                if (NodeStatus.FAIL.getValue().equals(workflowStatus)) {
                    String msg = taskInfo.getMessages() != null
                        && taskInfo.getMessages().getError() != null
                        && !taskInfo.getMessages().getError().isEmpty()
                        ? taskInfo.getMessages().getError().get(0).getMessage() : "执行失败";
                    publish(executionId, "run_failed", new JSONObject().set("error", msg));
                } else {
                    publish(executionId, "run_finished", new JSONObject()
                        .set("outputs", taskInfo.getOutputs())
                        .set("answer", extractAnswer(taskInfo.getOutputs())));
                }
                progressCursors.remove(executionId);
                DIFF_EXECUTOR.schedule(() -> eventBus.scheduleCleanup(executionId), 5, TimeUnit.MINUTES);
                return;
            }
            if (NodeStatus.WAITING_APPROVAL.getValue().equals(workflowStatus)) {
                // HITL：对话里的运行也可能挂在审批节点——出 run_waiting 事件，前端提示去审批中心
                publish(executionId, "run_waiting", new JSONObject()
                    .set("note", "运行等待人工审批，可在审批中心处理"));
                progressCursors.remove(executionId);
                return;
            }
            publishedStart = true;
            try {
                TimeUnit.MILLISECONDS.sleep(300);
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
                return;
            }
        }
        progressCursors.remove(executionId);
        publish(executionId, "run_failed", new JSONObject().set("error", "执行超时（>15 分钟无终态）"));
    }

    private void publish(String executionId, String type, JSONObject data) {
        eventBus.publish(executionId, type, data);
    }

    // ==================== 内部 ====================

    private String resolveSchema(String workflowCode) {
        try {
            GaiaWorkflow workflow = workflowService.getOne(
                new QueryWrapper<GaiaWorkflow>()
                    .eq("workflow_code", workflowCode).last("LIMIT 1"));
            if (workflow == null || workflow.getCurrentVersionId() == null) {
                return null;
            }
            GaiaWorkflowVersion version = workflowVersionService.getOne(
                new QueryWrapper<GaiaWorkflowVersion>()
                    .eq("workflow_code", workflowCode)
                    .eq("id", workflow.getCurrentVersionId())
                    .eq("is_current", 1)
                    .last("LIMIT 1"));
            return version != null ? version.getWorkflowData() : null;
        } catch (Exception e) {
            log.warn("[app-chat] 版本 DSL 读取失败 workflow={}: {}", workflowCode, e.getMessage());
            return null;
        }
    }

    /** answer 选取规则单实现（提案 design：end 输出第一个 string 字段 > JSON 全文） */
    static String extractAnswer(Map<String, Object> outputs) {
        if (outputs == null || outputs.isEmpty()) {
            return "";
        }
        for (Map.Entry<String, Object> entry : outputs.entrySet()) {
            if (entry.getValue() instanceof String && !((String) entry.getValue()).isEmpty()) {
                return (String) entry.getValue();
            }
        }
        try {
            return JSONUtil.toJsonStr(outputs);
        } catch (Exception e) {
            return "";
        }
    }

    private static ResponseEntity<Map<String, Object>> error(HttpStatus status, String message) {
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("success", false);
        body.put("message", message);
        return ResponseEntity.status(status).body(body);
    }

    /** 心跳池（与 AgentSessionRunController 同款单例；静态内部类避免注入顺序问题） */
    private static class AgentSseHeartbeat {
        static final ScheduledExecutorService pool = new ScheduledThreadPoolExecutor(1, r -> {
            Thread t = new Thread(r, "app-chat-sse-heartbeat");
            t.setDaemon(true);
            return t;
        });
    }
}
