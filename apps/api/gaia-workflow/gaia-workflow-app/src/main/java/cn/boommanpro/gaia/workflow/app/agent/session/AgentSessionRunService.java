package cn.boommanpro.gaia.workflow.app.agent.session;

import cn.boommanpro.gaia.workflow.app.agent.core.AgentRequest;
import cn.boommanpro.gaia.workflow.app.agent.core.AgentRunResult;
import cn.boommanpro.gaia.workflow.app.agent.core.ConversationStore;
import cn.boommanpro.gaia.workflow.app.agent.core.ToolExecutionMode;
import cn.boommanpro.gaia.workflow.app.agent.engine.AgentExecutionRouter;
import cn.boommanpro.gaia.workflow.app.agent.event.AgentEventSink;
import cn.boommanpro.gaia.workflow.app.agent.event.BusAgentEventSink;
import cn.boommanpro.gaia.workflow.app.service.AgentProviderConfigService;
import cn.boommanpro.gaia.workflow.infra.manage.entity.AgentSession;
import cn.boommanpro.gaia.workflow.infra.manage.service.AgentSessionService;
import cn.boommanpro.gaia.workflow.infra.manage.service.AgentToolCallLogService;
import cn.hutool.json.JSONObject;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

import javax.annotation.PostConstruct;
import javax.annotation.PreDestroy;
import java.time.LocalDateTime;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * 会话级异步运行编排 —— 「纯后端、多窗口、关窗继续」的入口。
 *
 * <p>与旧链路（前端 POST /agent/chat 拿 SSE、收到 tool_call 后前端执行再回灌）的区别：</p>
 * <ul>
 *   <li>调用方发一条消息即返回，后端在独立线程里用执行引擎跑完整循环
 *       （local 自研编排 / ark 方舟托管，由 {@link AgentExecutionRouter} 按 Agent 定义选择）</li>
 *   <li>循环与工具执行都在后端，不依赖任何浏览器窗口存活</li>
 *   <li>运行事件进 {@link SessionEventBus}，任意数量窗口可订阅 / 回放</li>
 * </ul>
 */
@Slf4j
@Service
public class AgentSessionRunService {

    /** 同一会话同一时刻只允许一个运行，避免消息交叉 */
    public static final class RunHandle {
        private final String runId;
        private final String sessionKey;
        private final long startedAt;
        private final AtomicBoolean cancelled = new AtomicBoolean(false);
        private final AtomicBoolean finished = new AtomicBoolean(false);
        /** 取消原因（user_stop / ask_handoff / liveness_timeout）：ask 交接不是异常中断，收尾呈现要区分 */
        private volatile String cancelReason;
        /** 最近一次活动时间（任意事件外发均刷新）：活性看门狗据此识别假死 run */
        private volatile long lastProgressAt = System.currentTimeMillis();
        /** 执行本 run 的后台线程：看门狗/用户停止据此中断卡在阻塞调用上的 run */
        private volatile Thread workerThread;
        private final AtomicBoolean livenessKilled = new AtomicBoolean(false);

        RunHandle(String runId, String sessionKey) {
            this.runId = runId;
            this.sessionKey = sessionKey;
            this.startedAt = System.currentTimeMillis();
        }

        public String getRunId() {
            return runId;
        }

        public String getSessionKey() {
            return sessionKey;
        }

        public boolean isCancelled() {
            return cancelled.get();
        }

        public boolean isFinished() {
            return finished.get();
        }

        public String getCancelReason() {
            return cancelReason;
        }

        /** 距上次活动静默了多少毫秒（看门狗判定假死的依据） */
        long idleMs() {
            return System.currentTimeMillis() - lastProgressAt;
        }

        /** 任意事件外发时刷新活动戳（BusAgentEventSink 每条事件都会调；跨包故 public） */
        public void touchProgress() {
            lastProgressAt = System.currentTimeMillis();
        }

        boolean isLivenessKilled() {
            return livenessKilled.get();
        }

        void bindWorkerThread(Thread thread) {
            this.workerThread = thread;
        }

        void releaseWorkerThread() {
            this.workerThread = null;
        }

        void cancel(String reason) {
            cancelled.set(true);
            cancelReason = reason;
        }

        /**
         * 用户停止：标记取消并立即中断绑定线程。不中断的话，卡在模型调用
         * （agentscope 传输层 5 分钟超时）或阻塞工具上的 run 要等超时才真正退出，
         * 停止按钮在这期间形同虚设。
         */
        void stopNow() {
            cancel("user_stop");
            interruptWorkerQuietly();
        }

        /**
         * 活性看门狗请求击杀：句柄已结束时不动作；未绑定线程（任务仍在队列）时仅置位
         * 标记 —— 任务起跑后引擎的取消检查会让它立即退出；已绑定线程则标记 + 中断。
         * 返回是否实际中断了线程（看门狗据此区分「击杀」与「排队中标记」两种日志）。
         */
        boolean requestLivenessKill() {
            synchronized (this) {
                if (finished.get()) {
                    return false;
                }
                livenessKilled.set(true);
                cancel("liveness_timeout");
                if (workerThread == null) {
                    return false;
                }
                interruptWorkerQuietly();
                return true;
            }
        }

        private void interruptWorkerQuietly() {
            // synchronized(this) 语义由调用方保证（stopNow 与 requestLivenessKill 都在锁内/单线程路径）
            Thread thread = this.workerThread;
            if (thread != null) {
                try {
                    thread.interrupt();
                } catch (Exception ignored) {
                    // 线程恰已退出：中断失败无碍，取消标记已生效
                }
            }
        }

        void markFinished() {
            finished.set(true);
        }
    }

    /** 启动运行的结果 */
    public static final class StartResult {
        public final boolean accepted;
        public final String sessionKey;
        public final String runId;
        public final String error;

        private StartResult(boolean accepted, String sessionKey, String runId, String error) {
            this.accepted = accepted;
            this.sessionKey = sessionKey;
            this.runId = runId;
            this.error = error;
        }

        public static StartResult accepted(String sessionKey, String runId) {
            return new StartResult(true, sessionKey, runId, null);
        }

        public static StartResult conflict(String error) {
            return new StartResult(false, null, null, error);
        }

        public JSONObject toJson() {
            JSONObject json = new JSONObject().set("accepted", accepted);
            if (sessionKey != null) {
                json.set("sessionKey", sessionKey);
            }
            if (runId != null) {
                json.set("runId", runId);
            }
            if (error != null) {
                json.set("error", error);
            }
            return json;
        }
    }

    /** 工作区后端自治 Agent 的默认 id（请求未指定时使用） */
    public static final String DEFAULT_AGENT_ID = "workspace-backend";

    private final AgentExecutionRouter executionRouter;
    private final SessionWorkflowDraftService draftService;
    private final SessionEventBus eventBus;
    private final ConversationStore conversationStore;
    private final AgentSessionService sessionService;
    private final AgentToolCallLogService toolCallLogService;
    private final AgentProviderConfigService providerConfigService;
    private final cn.boommanpro.gaia.workflow.infra.manage.service.AgentSessionEventService sessionEventService;
    private final SessionCompactionService compactionService;
    private final SessionEventDbWriter eventDbWriter;
    private final cn.boommanpro.gaia.workflow.app.config.AgentProperties properties;

    private final ConcurrentMap<String, RunHandle> runs = new ConcurrentHashMap<>();
    /** 会话级 steering 收件箱：run 进行中的新消息在 turn 边界注入；run 结束后残留消息链接成新 run */
    private final ConcurrentMap<String, cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox> steeringInboxes =
        new ConcurrentHashMap<>();

    /**
     * 有界运行线程池：runs 是分钟级长任务，无界 cachedThreadPool 会在并发会话风暴时
     * 无限开线程（架构评审 P0-2）。饱和时明确拒绝（返回 accepted:false），不假装受理。
     */
    private final java.util.concurrent.ThreadPoolExecutor executor =
        new java.util.concurrent.ThreadPoolExecutor(
            4, 8, 60L, java.util.concurrent.TimeUnit.SECONDS,
            new java.util.concurrent.LinkedBlockingQueue<>(32),
            r -> {
                Thread t = new Thread(r, "agent-session-run");
                t.setDaemon(true);
                return t;
            },
            new java.util.concurrent.ThreadPoolExecutor.AbortPolicy());

    public AgentSessionRunService(AgentExecutionRouter executionRouter,
                                  SessionWorkflowDraftService draftService,
                                  SessionEventBus eventBus,
                                  ConversationStore conversationStore,
                                  AgentSessionService sessionService,
                                  AgentProviderConfigService providerConfigService,
                                  cn.boommanpro.gaia.workflow.infra.manage.service.AgentSessionEventService sessionEventService,
                                  SessionCompactionService compactionService,
                                  cn.boommanpro.gaia.workflow.infra.manage.service.AgentToolCallLogService toolCallLogService,
                                  SessionEventDbWriter eventDbWriter,
                                  cn.boommanpro.gaia.workflow.app.config.AgentProperties properties) {
        this.executionRouter = executionRouter;
        this.draftService = draftService;
        this.eventBus = eventBus;
        this.conversationStore = conversationStore;
        this.sessionService = sessionService;
        this.providerConfigService = providerConfigService;
        this.sessionEventService = sessionEventService;
        this.compactionService = compactionService;
        this.toolCallLogService = toolCallLogService;
        this.eventDbWriter = eventDbWriter;
        this.properties = properties;
    }

    /**
     * run 活性看门狗：30s 扫一遍活跃 run。假死 run（模型端点停滞 / 工具挂死）不会自己
     * 报错 —— 引擎里的取消标记只在事件到达时轮询，卡在阻塞调用上时永远轮不到；
     * 唯一兜底是 STREAM_TIMEOUT 30 分钟，期间用户只看到无限转圈。
     * 看门狗据此做两件事：静默超阈值外发 llm_wait 进度事件（消除假死感）；
     * 静默超时中断 run 线程强制收尾（句柄释放、报错落库、steering 收件箱由收尾链消费）。
     * 背景：2026-12-05 会话 4c83b45d/bcce67c3 四次 run 静默挂死 7.7 小时，数据库零痕迹。
     */
    private final java.util.concurrent.ScheduledExecutorService livenessWatchdog =
        java.util.concurrent.Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "run-liveness-watchdog");
            t.setDaemon(true);
            return t;
        });

    @PostConstruct
    public void startLivenessWatchdog() {
        livenessWatchdog.scheduleWithFixedDelay(this::watchdogSweep, 30, 30, TimeUnit.SECONDS);
    }

    /** 看门狗单次扫描（包级可见供测试）：击杀超时 run / 给长静默 run 发进度事件 */
    void watchdogSweep() {
        long timeoutMs = properties.getRun().getLivenessTimeoutMs();
        long warnMs = properties.getRun().getLivenessWarnMs();
        if (timeoutMs <= 0) {
            return;
        }
        for (RunHandle handle : runs.values()) {
            if (handle.isFinished()) {
                continue;
            }
            long idle = handle.idleMs();
            if (idle >= timeoutMs) {
                boolean killed = handle.requestLivenessKill();
                if (killed) {
                    log.warn("[session-run] liveness watchdog killed session={} runId={} idleMs={} (no events for {}s)",
                        handle.getSessionKey(), handle.getRunId(), idle, idle / 1000);
                } else if (handle.isLivenessKilled()) {
                    // 已标记但任务仍在队列里没起线程：runAsync 起跑时看到取消标记即早退
                    log.info("[session-run] liveness kill on queued run session={} runId={}",
                        handle.getSessionKey(), handle.getRunId());
                }
            } else if (warnMs > 0 && idle >= warnMs) {
                eventBus.publish(handle.getSessionKey(), "llm_wait", new JSONObject()
                    .set("runId", handle.getRunId())
                    .set("idleMs", idle)
                    .set("message", "仍在执行，已 " + (idle / 1000) + " 秒无输出"));
            }
        }
    }

    @PreDestroy
    public void destroy() {
        executor.shutdown();
        livenessWatchdog.shutdownNow();
    }

    // ---------------- 运行入口 ----------------

    /**
     * 在指定会话上异步启动一次后端自治运行。
     * 立即返回受理结果；运行在后台线程推进，事件进会话事件总线。
     *
     * <p>run 进行中再来消息不再拒绝（旧 conflict 语义），而是进入 steering 收件箱：
     * 运行循环在下一个 turn 边界把它注入当前对话；若 run 已到尾声来不及注入，
     * 收尾阶段会把它链接成新的 run 继续执行。</p>
     */
    public StartResult startRun(String sessionKey, String message, String pageContext,
                                String locale, List<String> images, String agentId) {
        if (sessionKey == null || sessionKey.isEmpty()) {
            return StartResult.conflict("sessionKey is required");
        }
        if (sessionKey.startsWith("draft-")) {
            // 前端本地伪会话键：ensureSession 会把它建成无归属的孤儿会话，
            // 且前端 SSE 不订阅 draft- 键，回复永不渲染（表现为发送静默失败）。
            // 正式会话必须先走 /agent/session/create 物化。
            return StartResult.conflict("draft session key must be materialized before run");
        }
        if (message == null || message.trim().isEmpty()) {
            return StartResult.conflict("message is required");
        }

        // 会话锁：与 run 收尾（markFinished + 摘除 + chainSteering）互斥。
        // 实测竞态：作答编排是 stop → startRun 两步，若旧 run 的收尾恰好在两步之间
        // 排空了空收件箱，随后入队的答案将永远无人消费（新轮不再启动）——
        // 「检查活跃 run + 入队/启动」与「摘除 run」串行化后，顺序只有两种且都正确：
        // 先入队 → 收尾链接消费；先摘除 → 直接开新 run。
        synchronized (sessionLock(sessionKey)) {
            RunHandle existing = runs.get(sessionKey);
            if (existing != null && !existing.isFinished()) {
                // steering：消息入库 + 进收件箱（turn 边界注入或收尾链接）
                conversationStore.saveMessage(sessionKey, "user", message, null, null, images);
                steeringInboxes.computeIfAbsent(sessionKey, k ->
                    new cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox())
                    .offer(new cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox.Message(
                        message, images, pageContext, locale, agentId));
                eventBus.publish(sessionKey, "steering_queued",
                    new JSONObject().set("content", message).set("runId", existing.getRunId()));
                log.info("[session-run] steering queued session={} activeRun={}", sessionKey, existing.getRunId());
                return StartResult.accepted(sessionKey, existing.getRunId());
            }

            // 队列准入：待执行任务超过阈值直接拒绝（明确报错），而不是收进看不见的队列。
            // 排队中的任务无任何反馈，用户侧表现为「发送成功但永远没有下文」——假死形态之一。
            // 拒绝必须发生在消息入库之前，否则用户消息落了库却没有对应 run。阈值 ≤0 = 关闭准入。
            int pending = executor.getQueue().size();
            if (isQueueSaturated(pending, properties.getRun().getQueueRejectThreshold())) {
                log.warn("[session-run] rejected session={} (queue depth {} >= threshold {})",
                    sessionKey, pending, properties.getRun().getQueueRejectThreshold());
                return StartResult.conflict("系统繁忙：运行队列已满，请稍后重试");
            }

            ensureSession(sessionKey, message);

            // 用户消息入库（含多模态图片）
            conversationStore.saveMessage(sessionKey, "user", message, null, null, images);

            boolean accepted = startExecution(sessionKey, message, pageContext, locale,
                (agentId != null && !agentId.isEmpty()) ? agentId : resolveDefaultAgentId(), images, true);
            if (!accepted) {
                return StartResult.conflict("系统繁忙：运行队列已满，请稍后重试");
            }
        }

        return StartResult.accepted(sessionKey, currentRunId(sessionKey));
    }

    /** 内部：把一次执行挂到线程池（persistedUserMessage 表示用户消息已入库，避免链接式重复落）。
     *  返回 false = 线程池饱和被拒（调用方据此向用户明确报错）。 */
    private boolean startExecution(String sessionKey, String message, String pageContext, String locale,
                                   String agent, List<String> images, boolean persistedUserMessage) {
        String runId = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        RunHandle handle = new RunHandle(runId, sessionKey);
        runs.put(sessionKey, handle);

        JSONObject runningState = new JSONObject()
            .set("status", "running")
            .set("phase", "llm")
            .set("runId", runId)
            .set("sessionKey", sessionKey)
            .set("turn", 0)
            .set("assistantContent", "")
            .set("toolCalls", new cn.hutool.json.JSONArray())
            // run 真实起点（epoch ms）：前端刷新/重连后据此续走秒表，而不是从 0 重计
            .set("startedAt", System.currentTimeMillis());
        eventBus.setState(sessionKey, runningState);

        try {
            executor.execute(() -> runAsync(sessionKey, message, pageContext, locale, agent, handle, persistedUserMessage));
        } catch (java.util.concurrent.RejectedExecutionException saturated) {
            // 线程池饱和：摘除句柄、快照归位为明确错误（不假装受理）
            runs.remove(sessionKey, handle);
            eventBus.setState(sessionKey, new JSONObject()
                .set("status", "error")
                .set("phase", "error")
                .set("sessionKey", sessionKey)
                .set("error", "系统繁忙：运行队列已满"));
            log.warn("[session-run] rejected session={} runId={} (executor saturated)", sessionKey, runId);
            return false;
        }
        log.info("[session-run] accepted session={} runId={} agent={} persistedUserMessage={}",
            sessionKey, runId, agent, persistedUserMessage);
        return true;
    }

    private String currentRunId(String sessionKey) {
        RunHandle handle = runs.get(sessionKey);
        return handle != null ? handle.getRunId() : null;
    }

    /**
     * 请求未指定 Agent 时的默认选择（管理端「默认执行引擎」开关驱动，agent.engine.default）：
     * mode=ark 且方舟已配置（apiKey + environmentId）→ 方舟托管 Agent
     * （defaultAgentId 已填用之，否则内置 ark-assistant，首次运行自动同步创建远端资源）；
     * mode=as-service 且 Service 已配置（baseUrl + apiKey + adminPassword）→ as-service-assistant；
     * 其余情况 → local 默认 workspace-backend。读取失败一律回退，保证聊天永不被配置问题打挂。
     */
    private String resolveDefaultAgentId() {
        try {
            if ("ark".equals(providerConfigService.getDefaultEngineMode())
                && providerConfigService.isArkConfiguredForDefault()) {
                String defaultAgentId = providerConfigService.getArkConfig().getDefaultAgentId();
                return defaultAgentId != null && !defaultAgentId.isEmpty()
                    ? defaultAgentId : "ark-assistant";
            }
            if (AgentProviderConfigService.AS_SERVICE_ENGINE_MODE
                    .equals(providerConfigService.getDefaultEngineMode())
                && providerConfigService.isAsServiceConfiguredForDefault()) {
                return "as-service-assistant";
            }
        } catch (Exception e) {
            log.warn("[session-run] resolve default agent failed, fallback to {}: {}",
                DEFAULT_AGENT_ID, e.getMessage());
        }
        return DEFAULT_AGENT_ID;
    }

    /** 停止当前运行（尽力而为：标记取消，事件不再进总线；后台线程自然结束） */
    public void stop(String sessionKey) {
        stop(sessionKey, "user_stop");
    }

    /**
     * 停止当前运行并注明原因。原因会透传给引擎的收尾逻辑：
     * {@code ask_handoff}（作答交接，答案已开启新一轮对话）不落「已被中断」
     * marker、不发 interrupted 事件 —— 它是正常交接而不是异常中断。
     */
    public void stop(String sessionKey, String reason) {
        if (sessionKey == null) {
            return;
        }
        RunHandle handle = runs.get(sessionKey);
        if (handle != null && !handle.isFinished()) {
            handle.stopNow();
            eventBus.setState(sessionKey, new JSONObject()
                .set("status", "stopped")
                .set("phase", "stopped")
                .set("runId", handle.getRunId())
                .set("sessionKey", sessionKey));
            eventBus.publish(sessionKey, "done", new JSONObject().set("stopped", true));
            log.info("[session-run] stopped session={} runId={} reason={}", sessionKey, handle.getRunId(), reason);
        }
    }

    public boolean isRunning(String sessionKey) {
        RunHandle handle = runs.get(sessionKey);
        return handle != null && !handle.isFinished();
    }

    // ---------------- 订阅 / 状态 ----------------

    /**
     * 订阅会话事件流（SSE 用），返回取消句柄。
     *
     * <p>断线续传：{@code lastEventId} 非空且总线缓冲覆盖时，精确重放缺失事件；
     * 否则回放当前运行快照。订阅者应是异步写出器（{@code SseStreamWriter}），
     * 慢客户端不会阻塞 run 线程。</p>
     */
    public Runnable subscribe(String sessionKey, Long lastEventId, SessionEventBus.Subscriber subscriber) {
        // 僵尸快照归位：进程重启 / 线程被杀等情况下 latestState 可能停留在 "running"，
        // 回放给新订阅窗口会被当成 live 消息，把旧 token 流（含模型回显的工具输出）
        // 整段注入对话框。凡是没有活跃 run 却自称 running 的，一律改写为 idle 再回放。
        JSONObject stale = eventBus.getState(sessionKey);
        if ("running".equals(stale.getStr("status")) && !isRunning(sessionKey)) {
            stale.set("status", "idle").set("phase", "idle");
            eventBus.setState(sessionKey, stale);
        }
        return eventBus.subscribe(sessionKey, lastEventId, subscriber);
    }

    /** 当前运行快照（轮询兜底 / 初始渲染用） */
    public JSONObject getStatus(String sessionKey) {
        JSONObject state = eventBus.getState(sessionKey);
        if (state != null && state.containsKey("status")) {
            return state;
        }
        return new JSONObject().set("status", "idle");
    }

    // ---------------- 内部 ----------------

    /** run 工具的 target 缺省即 workflow；args_digest 是原始参数 JSON（超长截断，截断后按非整流处理） */
    private static boolean isWorkflowRun(String argsDigest) {
        if (argsDigest == null || argsDigest.trim().isEmpty()) {
            return true;
        }
        try {
            String target = cn.hutool.json.JSONUtil.parseObj(argsDigest).getStr("target");
            return target == null || "workflow".equals(target);
        } catch (Exception e) {
            return false;
        }
    }

    /** 把 run 失败原因持久化为 assistant 消息，保证切走/刷新后用户仍能看到失败原因 */
    private void persistRunError(String sessionKey, String errorText) {
        try {
            conversationStore.saveMessage(sessionKey, "assistant",
                "⚠️ 本次执行失败：" + errorText, null, null);
        } catch (Exception e) {
            log.warn("[session-run] persist run error failed session={}: {}", sessionKey, e.getMessage());
        }
    }

    private void runAsync(String sessionKey, String message, String pageContext, String locale,
                          String agentId, RunHandle handle) {
        runAsync(sessionKey, message, pageContext, locale, agentId, handle, true);
    }

    private void runAsync(String sessionKey, String message, String pageContext, String locale,
                          String agentId, RunHandle handle, boolean persistedUserMessage) {
        // 清掉可能残留的中断标记（看门狗偶发中断到刚取到任务的池线程时，标记会带进新任务）
        Thread.interrupted();
        handle.bindWorkerThread(Thread.currentThread());
        handle.touchProgress();
        // 调用日志录制器：旁路记录 llm_end / tool_call / tool_result，结束后并入 debug_data（会话审查数据源）
        ToolLogRecorder recorder = new ToolLogRecorder(
            new BusAgentEventSink(sessionKey, eventBus, handle), sessionService,
            sessionEventService, eventDbWriter, handle.getRunId(), sessionKey, message);
        AgentRunResult result = null;
        // run_end 是否已发（正常路径在 done 之前先发；finally 兜底 stop/异常路径）
        boolean runEndEmitted = false;
        try {
            // run 的触发输入随事件流落库（TrajectoryPanel 据此渲染用户输入行，
            // 「任务输入（完整提示词）」与任务名回退；SSE 侧前端不认识该事件，自然忽略）
            recorder.emit(cn.boommanpro.gaia.workflow.app.agent.event.AgentEvent.of(
                "run_input", new JSONObject()
                    .set("content", message)
                    .set("draftRevision", draftService.getDraftRevision(sessionKey))));
            AgentRequest request = new AgentRequest(
                sessionKey, message, locale != null ? locale : "zh-CN", pageContext,
                agentId, ToolExecutionMode.BACKEND, null, handle.getRunId());
            if (request.getVariables() == null) {
                request.setVariables(new java.util.HashMap<>());
            }
            // 协作式中断：主循环在轮边界/工具前后/重试等待轮询本句柄
            request.getVariables().put("interrupt", (java.util.function.BooleanSupplier) handle::isCancelled);
            // 取消原因（ask_handoff 等）：引擎据此区分「异常中断」与「作答交接」的收尾呈现
            request.getVariables().put("interruptReason",
                (java.util.function.Supplier<String>) handle::getCancelReason);
            // steering 收件箱（会话级）：turn 边界注入；收尾残留由此处的链接逻辑消费
            request.getVariables().put("steeringInbox",
                steeringInboxes.computeIfAbsent(sessionKey, k ->
                    new cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox()));
            request.getVariables().put("persistedUserMessage", persistedUserMessage);

        AgentEventSink sink = recorder;
        // 跨 run 压缩闭环（对标 dsh compaction-basic 的 pre-run 触发位）：历史压力过阈值时
        // 先摘要再推理。压缩本身会调一次 LLM（阻塞在此线程，run 线程无碍）；结果外发
        // compaction 事件让前端播报「已压缩历史」——压缩必须可见，不能只默默变短。
        try {
            JSONObject compactResult = compactionService.compact(sessionKey);
            if (Boolean.TRUE.equals(compactResult.getBool("compacted"))) {
                recorder.emit(cn.boommanpro.gaia.workflow.app.agent.event.AgentEvent.of("compaction",
                    compactResult.set("kind", "summary")));
            }
        } catch (Exception e) {
            log.debug("[session-run] pre-run compaction failed (ignored): {}", e.getMessage());
        }
        result = executionRouter.run(request, sink);

            // 活性看门狗击杀：引擎被中断后返回的 result 是 interrupted 语义，
            // 这里必须以 error 口径对外呈现（用户要知道 run 是被系统终止的，而不是悄悄停了）
            boolean livenessKill = handle.isLivenessKilled();
            if (!handle.isCancelled() || livenessKill) {
                if (livenessKill) {
                    String errorText = "运行长时间无进展（超过 "
                        + (properties.getRun().getLivenessTimeoutMs() / 1000)
                        + " 秒无任何事件），已被系统自动终止。可重发消息重试；若持续失败请检查模型服务。";
                    persistRunError(sessionKey, errorText);
                    eventBus.publish(sessionKey, "error",
                        new JSONObject().set("message", errorText));
                } else if (result.isError()) {
                    String errorText = result.getErrorMessage() != null ? result.getErrorMessage() : "未知错误";
                    // 失败要落消息：否则用户切走再回来/刷新后，失败原因凭空消失，界面只剩沉默
                    persistRunError(sessionKey, errorText);
                    eventBus.publish(sessionKey, "error",
                        new JSONObject().set("message", errorText));
                }
                // 假绿裁定（owb task-verdict 思想）：改了工作流草稿却从未成功试运行 = 未经验证的交付。
                // 不阻断收尾（那会死循环），但显式警告 + 归因链标记，用户和下一轮模型都看得见。
                try {
                    java.util.List<cn.boommanpro.gaia.workflow.infra.manage.entity.AgentToolCallLog> calls =
                        toolCallLogService.list(new QueryWrapper<cn.boommanpro.gaia.workflow.infra.manage.entity.AgentToolCallLog>()
                            .eq("run_id", handle.getRunId()));
                    boolean mutated = calls.stream().anyMatch(c ->
                        ("node".equals(c.getToolName()) || "edge".equals(c.getToolName()))
                            && "SUCCESS".equals(c.getOutcome()));
                    boolean runVerified = calls.stream().anyMatch(c ->
                        "run".equals(c.getToolName()) && "SUCCESS".equals(c.getOutcome())
                            && isWorkflowRun(c.getArgsDigest()));
                    if (mutated && !runVerified) {
                        String warn = "本轮修改了工作流草稿，但没有成功整流验证过——交付未经验证。"
                            + "请先 run(target=workflow) 验证（正反两组输入），验证通过后提醒用户「保存为版本」。";
                        eventBus.publish(sessionKey, "delivery_warning",
                            new JSONObject().set("message", warn));
                        if (result != null && result.getFailureChain() != null) {
                            result.getFailureChain().add("unverified_delivery");
                        }
                        log.warn("[session-run] unverified delivery session={} (mutated without successful run)", sessionKey);
                    }
                } catch (Exception ex) {
                    log.debug("[session-run] delivery check skipped: {}", ex.getMessage());
                }

                // run_end 必须先于 done 到达：前端 onRunEnd（时间账小结卡）若晚于 onDone
                // （settleRun 摘 live 行），小结卡会插进不再渲染的时间线——正常路径在此先发
                runEndEmitted = emitRunEnd(sessionKey, handle, result, recorder);
                eventBus.publish(sessionKey, "done",
                    new JSONObject()
                        .set("turns", result.getTurns())
                        .set("abortedByTurnLimit", result.isAbortedByTurnLimit())
                        .set("interrupted", result.isInterrupted()));
            }
        } catch (Exception e) {
            log.error("[session-run] run failed session={} runId={}", sessionKey, handle.getRunId(), e);
            // 看门狗击杀会让阻塞调用抛中断异常走到这里：取消标记虽已置位，报错仍要对外呈现
            if (!handle.isCancelled() || handle.isLivenessKilled()) {
                String errorText = handle.isLivenessKilled()
                    ? "运行长时间无进展（超过 "
                        + (properties.getRun().getLivenessTimeoutMs() / 1000)
                        + " 秒无任何事件），已被系统自动终止。可重发消息重试；若持续失败请检查模型服务。"
                    : (e.getMessage() != null ? e.getMessage() : "运行异常");
                persistRunError(sessionKey, errorText);
                eventBus.publish(sessionKey, "error",
                    new JSONObject().set("message", errorText));
            }
        } finally {
            // 释放线程绑定：看门狗的原子击杀据此判定「线程已还池」，不再误中断池线程
            handle.releaseWorkerThread();
            // run_end 终态事件（dsh 崩溃恢复依赖）：先落日志再收尾，
            // 启动归位组件据此区分「正常结束」与「进程死亡时仍在跑」。
            // 正常路径已在 done 前发过；这里兜底覆盖 stop/异常路径（此时 done 已发，尽力补记）。
            if (!runEndEmitted) {
                emitRunEnd(sessionKey, handle, result, recorder);
            }
            // 先同步等事件账落库（终态 durable），再并 debug_data —— 事件表与消息表同批可见
            recorder.flushAndWait(sessionKey, 3000);
            // AI 构建完成后的自动分层布局（一字长蛇阵修复）：用户手动摆过则永久让位；
            // 放在终态落库之后——布局广播触发的 document 事件属于下一观测窗口
            try {
                draftService.autoLayoutIfUntouched(sessionKey);
            } catch (Exception e) {
                log.debug("[session-run] auto-layout skipped: {}", e.getMessage());
            }
            // 交错时间线持久化（对标 dsh「快照即结构」）：把本次 run 的真实调用链路
            // （思考 → 工具 → 思考 → … → 正文）附到本 run 的 assistant 行上 ——
            // 刷新后前端按原样还原，不再退化成「合并思考+合并正文+工具链」。
            // 取自事件总线快照，引擎无关（local/ark 通用）。
            try {
                cn.hutool.json.JSONArray timeline = eventBus.getState(sessionKey).getJSONArray("timeline");
                if (timeline != null && !timeline.isEmpty()) {
                    conversationStore.attachTimelineToLastAssistant(sessionKey,
                        capTimelineForPersist(timeline).toString());
                }
            } catch (Exception e) {
                log.debug("[session-run] attach timeline failed session={}: {}", sessionKey, e.getMessage());
            }
            // 兜底收尾：任何路径离开 run 都不允许快照停留在 running，
            // 否则重启前订阅的新窗口会回放到僵尸 running 并注入旧内容
            JSONObject state = eventBus.getState(sessionKey);
            if ("running".equals(state.getStr("status"))) {
                state.set("status", handle.isCancelled() ? "stopped" : "done").set("phase", "done");
                eventBus.setState(sessionKey, state);
            }
            // 会话锁内完成「终态标记 + 摘除」：与 startRun 的「检查 + 入队」互斥，
            // 保证 chainSteering 排空时能看到此前已入队的全部消息（竞态见 startRun 注释）
            synchronized (sessionLock(sessionKey)) {
                handle.markFinished();
                runs.remove(sessionKey, handle);
            }
            // steering 链接：run 结束时收件箱里还有消息（到达太晚没赶上 turn 边界），
            // 不丢给用户一个「已发送但没人处理」的沉默——链接成新 run 继续执行
            chainSteering(sessionKey);
        }
    }

    /**
     * run_end 终态事件（SSE 与事件表各得一份）：结构化归因（失败链/时间账/token）——
     * 调试面板归因卡、对话页 run 小结卡（token 用量）与执行追踪页的数据源。
     *
     * @return 是否成功发出（失败只记 debug，不影响主链路）
     */
    private boolean emitRunEnd(String sessionKey, RunHandle handle, AgentRunResult result,
                               ToolLogRecorder recorder) {
        try {
            String outcome = handle.isLivenessKilled() ? "error"
                : handle.isCancelled() ? "stopped"
                : (result != null && result.isError() ? "error" : "done");
            JSONObject runEnd = new JSONObject()
                .set("outcome", outcome)
                .set("turns", result != null ? result.getTurns() : 0)
                // 观测与版本绑定（2026-10-25 用户要求）：run 结果必须能对上「跑的是哪版草稿」
                .set("draftRevision", draftService.getDraftRevision(sessionKey));
            if (result != null) {
                runEnd.set("engine", result.getEngine())
                    .set("durationMs", result.getDurationMs())
                    .set("toolTimeMs", result.getToolTimeMs())
                    .set("promptTokens", result.getPromptTokens())
                    .set("completionTokens", result.getCompletionTokens())
                    .set("llmRetries", result.getLlmRetries());
                if (result.getFailureChain() != null && !result.getFailureChain().isEmpty()) {
                    cn.hutool.json.JSONArray chain = new cn.hutool.json.JSONArray();
                    for (String item : result.getFailureChain()) {
                        chain.add(item);
                    }
                    runEnd.set("failureChain", chain);
                }
            }
            recorder.emit(cn.boommanpro.gaia.workflow.app.agent.event.AgentEvent.of("run_end", runEnd));
            return true;
        } catch (Exception e) {
            log.debug("[session-run] run_end emit failed: {}", e.getMessage());
            return false;
        }
    }

    /** 持久化时间线里单个工具结果/入参的截断上限（时间线只服务展示，明细以工具日志/追踪为准） */
    private static final int TIMELINE_FIELD_CAP = 6000;

    /**
     * 时间线深拷贝 + 大字段截断：时间线里的工具条目与事件总线快照共享引用，
     * 直接截断会污染快照本体；args/result 超限截断加省略号标记。
     */
    private static cn.hutool.json.JSONArray capTimelineForPersist(cn.hutool.json.JSONArray timeline) {
        cn.hutool.json.JSONArray out = new cn.hutool.json.JSONArray();
        for (Object item : timeline) {
            if (!(item instanceof JSONObject)) {
                continue;
            }
            JSONObject entry = cn.hutool.json.JSONUtil.parseObj(item);
            JSONObject call = entry.getJSONObject("call");
            if (call != null) {
                capTimelineField(call, "result");
                capTimelineField(call, "args");
            }
            out.add(entry);
        }
        return out;
    }

    /** 把 call 内指定字符串字段截断到上限（非字符串或超限 JSON 化后截断） */
    private static void capTimelineField(JSONObject call, String field) {
        Object value = call.get(field);
        if (value == null) {
            return;
        }
        String text = value instanceof String ? (String) value : value.toString();
        if (text.length() > TIMELINE_FIELD_CAP) {
            call.set(field, text.substring(0, TIMELINE_FIELD_CAP) + "…[已截断，明细见执行追踪]");
        }
    }

    /** 把收件箱残留消息链接成新 run（消息已入库，跳过重复持久化；后续消息由链接链继续处理） */
    private void chainSteering(String sessionKey) {
        // 同锁串行：与 startRun 的「检查 + 入队」互斥 —— 这里排空后若有并发入队，
        // 入队方必然看到「无活跃 run」而直接开新 run，不会产生孤儿消息
        synchronized (sessionLock(sessionKey)) {
            if (handleIsActive(sessionKey)) {
                return; // 新 run 已经抢先注册（极端竞态），收件箱归它消费
            }
            cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox inbox = steeringInboxes.get(sessionKey);
            if (inbox == null) {
                return;
            }
            java.util.List<cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox.Message> remaining =
                filterExpiredSteering(sessionKey, inbox.drain());
            if (remaining.isEmpty()) {
                steeringInboxes.remove(sessionKey, inbox);
                return;
            }
            cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox.Message next = remaining.remove(0);
            // 更晚到达的消息回填：链接 run 的收尾会再次进入这里，逐条顺序执行
            for (cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox.Message m : remaining) {
                inbox.offer(m);
            }
            String agent = next.agentId != null && !next.agentId.isEmpty()
                ? next.agentId : resolveDefaultAgentId();
            log.info("[session-run] chaining steering message session={}: {}", sessionKey, next.content);
            if (!startExecution(sessionKey, next.content, next.pageContext, next.locale, agent, next.images, false)) {
                // 链接被拒（线程池饱和）：消息保留在收件箱，用户重发或下次触发时继续
                inbox.offer(next);
                log.warn("[session-run] steering chain rejected (executor saturated), message kept session={}", sessionKey);
            }
        }
    }

    /** 会话级串行锁：startRun 的入队 / run 收尾摘除 / chainSteering 三者互斥 */
    private final ConcurrentMap<String, Object> sessionLocks = new ConcurrentHashMap<>();

    /** 队列准入判定（包级可见供测试）：threshold ≤0 = 关闭；否则 pending ≥ threshold 即拒绝 */
    static boolean isQueueSaturated(int pendingTasks, int threshold) {
        return threshold > 0 && pendingTasks >= threshold;
    }

    /**
     * steering 过期过滤（包级可见供测试）：僵尸 run 被看门狗击杀后，收件箱积压
     * 是用户对着假死界面的多次重发 —— 链接执行会把陈年消息突然全部跑一遍。
     * 超过 steering-expiry-minutes 的消息直接丢弃（消息本体仍在会话历史里可见）。
     */
    java.util.List<cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox.Message> filterExpiredSteering(
        String sessionKey,
        java.util.List<cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox.Message> messages) {
        long expiryMs = java.util.concurrent.TimeUnit.MINUTES.toMillis(properties.getRun().getSteeringExpiryMinutes());
        if (expiryMs <= 0) {
            return messages;
        }
        java.util.List<cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox.Message> fresh = new java.util.ArrayList<>();
        long now = System.currentTimeMillis();
        for (cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox.Message m : messages) {
            if (m.isExpired(expiryMs, now)) {
                log.warn("[session-run] steering expired (queued {} min ago), dropped session={}: {}",
                    (System.currentTimeMillis() - m.enqueuedAt) / 60000, sessionKey, m.content);
            } else {
                fresh.add(m);
            }
        }
        return fresh;
    }

    private Object sessionLock(String sessionKey) {
        return sessionLocks.computeIfAbsent(sessionKey, k -> new Object());
    }

    private boolean handleIsActive(String sessionKey) {
        RunHandle handle = runs.get(sessionKey);
        return handle != null && !handle.isFinished();
    }

    /** 会话不存在时自动创建（标题取首条消息前 30 字），保证 run 总能落库 */
    private void ensureSession(String sessionKey, String message) {
        try {
            Long count = sessionService.count(
                new QueryWrapper<AgentSession>().eq("session_key", sessionKey));
            if (count != null && count > 0) {
                return;
            }
            AgentSession session = new AgentSession();
            session.setSessionKey(sessionKey);
            String title = message != null ? message.trim().replaceAll("\\s+", " ") : "";
            session.setTitle(title.length() > 30 ? title.substring(0, 30) : (title.isEmpty() ? "新对话" : title));
            session.setScope("chat");
            session.setEngine("agentscope");
            session.setPinned(0);
            session.setArchived(0);
            session.setCreatedAt(LocalDateTime.now());
            session.setUpdatedAt(LocalDateTime.now());
            sessionService.save(session);
            log.info("[session-run] auto-created session {} for run", sessionKey);
        } catch (Exception e) {
            log.warn("[session-run] ensureSession failed for {}: {}", sessionKey, e.getMessage());
        }
    }
}
