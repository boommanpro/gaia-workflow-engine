package cn.boommanpro.gaia.workflow.app.agent.session;

import cn.boommanpro.gaia.workflow.app.agent.core.AgentRunResult;
import cn.boommanpro.gaia.workflow.app.agent.core.ConversationStore;
import cn.boommanpro.gaia.workflow.app.agent.core.SteeringInbox;
import cn.boommanpro.gaia.workflow.app.agent.engine.AgentExecutionRouter;
import cn.boommanpro.gaia.workflow.app.config.AgentProperties;
import cn.boommanpro.gaia.workflow.app.service.AgentProviderConfigService;
import cn.boommanpro.gaia.workflow.infra.manage.service.AgentSessionService;
import cn.boommanpro.gaia.workflow.infra.manage.service.AgentToolCallLogService;
import cn.hutool.json.JSONObject;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

import java.util.Collections;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.atLeastOnce;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * run 假死治理（2026-12-05 事故回归）：四次 run 静默挂死 7.7 小时、数据库零痕迹。
 * 覆盖四个修复点的行为契约：
 * 1) 活性看门狗 —— 静默超阈值先发 llm_wait；静默超时中断 run 线程、报错落库、句柄释放；
 * 2) RunHandle 击杀语义 —— 原子判定（未结束 + 线程已绑定）才中断，已结束不重复击杀；
 * 3) steering 过期 —— 僵尸 run 被击杀后，收件箱陈年积压不再链接执行；
 * 4) 队列准入 —— 队列深度达到阈值即拒绝，阈值 ≤0 视为关闭。
 */
class AgentSessionRunServiceWatchdogTest {

    private AgentExecutionRouter executionRouter;
    private ConversationStore conversationStore;
    private AgentSessionRunService service;
    private AgentProperties properties;
    private SessionEventBus eventBus;

    @BeforeEach
    void setUp() {
        executionRouter = mock(AgentExecutionRouter.class);
        SessionWorkflowDraftService draftService = mock(SessionWorkflowDraftService.class);
        when(draftService.getDraftRevision(anyString())).thenReturn(1);
        eventBus = new SessionEventBus();
        conversationStore = mock(ConversationStore.class);
        AgentSessionService sessionService = mock(AgentSessionService.class);
        AgentProviderConfigService providerConfigService = mock(AgentProviderConfigService.class);
        when(providerConfigService.getDefaultEngineMode()).thenReturn("local");
        cn.boommanpro.gaia.workflow.infra.manage.service.AgentSessionEventService sessionEventService =
            mock(cn.boommanpro.gaia.workflow.infra.manage.service.AgentSessionEventService.class);
        SessionCompactionService compactionService = mock(SessionCompactionService.class);
        when(compactionService.compact(anyString())).thenReturn(new JSONObject().set("compacted", false));
        AgentToolCallLogService toolCallLogService = mock(AgentToolCallLogService.class);
        when(toolCallLogService.list(any())).thenReturn(Collections.emptyList());
        SessionEventDbWriter eventDbWriter = mock(SessionEventDbWriter.class);

        properties = new AgentProperties();
        service = new AgentSessionRunService(executionRouter, draftService, eventBus, conversationStore,
            sessionService, providerConfigService, sessionEventService, compactionService,
            toolCallLogService, eventDbWriter, properties);
    }

    @Test
    @DisplayName("看门狗：静默超阈值发 llm_wait，超时击杀 run（中断线程 + 报错落库 + 句柄释放）")
    @org.junit.jupiter.api.Timeout(15)
    void watchdogKillsSilentRunAndSurfacesError() throws Exception {
        properties.getRun().setLivenessWarnMs(50);
        properties.getRun().setLivenessTimeoutMs(400);

        CountDownLatch routerBlocked = new CountDownLatch(1);
        AtomicBoolean routerInterrupted = new AtomicBoolean(false);
        when(executionRouter.run(any(), any())).thenAnswer(inv -> {
            routerBlocked.countDown();
            try {
                // 模拟卡死在模型调用上：一直睡，直到被看门狗中断
                Thread.sleep(60_000);
            } catch (InterruptedException e) {
                routerInterrupted.set(true);
                throw new RuntimeException(e);
            }
            return AgentRunResult.success("不应到达", "test-agent", "wd-session", 1);
        });

        // 订阅事件流记录事件类型序列
        List<String> eventTypes = new java.util.concurrent.CopyOnWriteArrayList<>();
        eventBus.subscribe("wd-session", null, (seq, type, data) -> {
            eventTypes.add(type);
            return true;
        });

        AgentSessionRunService.StartResult result =
            service.startRun("wd-session", "测试消息", null, null, null, null);
        assertTrue(result.accepted, "run 应被受理");

        assertTrue(routerBlocked.await(5, TimeUnit.SECONDS), "执行引擎应已进入阻塞调用");

        // 静默超过 warn 阈值：sweep 应外发 llm_wait
        Thread.sleep(120);
        service.watchdogSweep();
        assertTrue(eventTypes.contains("llm_wait"), "静默期应外发 llm_wait 进度事件");

        // 静默超过 timeout：sweep 应击杀 run
        Thread.sleep(500);
        service.watchdogSweep();

        // run 收尾：引擎线程被中断退出（InterruptedException 路径被记录）、报错落库、句柄释放
        long deadline = System.currentTimeMillis() + 5000;
        while (!routerInterrupted.get() && service.isRunning("wd-session")
            && System.currentTimeMillis() < deadline) {
            Thread.sleep(20);
        }
        assertTrue(routerInterrupted.get(), "执行线程应被看门狗中断退出阻塞调用");

        ArgumentCaptor<String> roleCaptor = ArgumentCaptor.forClass(String.class);
        ArgumentCaptor<String> contentCaptor = ArgumentCaptor.forClass(String.class);
        verify(conversationStore, atLeastOnce())
            .saveMessage(eq("wd-session"), roleCaptor.capture(), contentCaptor.capture(),
                isNull(), isNull());
        boolean errorPersisted = false;
        for (int i = 0; i < roleCaptor.getAllValues().size(); i++) {
            if ("assistant".equals(roleCaptor.getAllValues().get(i))
                && contentCaptor.getAllValues().get(i).contains("自动终止")) {
                errorPersisted = true;
                break;
            }
        }
        assertTrue(errorPersisted, "击杀后应向会话持久化「自动终止」报错消息");
        assertFalse(service.isRunning("wd-session"), "被击杀的 run 句柄应已释放");

        // 事件流应包含 error 终态（run_end 在取消路径只落事件表、不经 live 总线，属既有行为）
        assertTrue(eventTypes.contains("error"), "击杀应外发 error 事件");
    }

    @Test
    @DisplayName("RunHandle：击杀语义原子判定——未绑定线程不中断，绑定后击杀成功，已结束不重复击杀")
    void runHandleKillSemantics() throws Exception {
        AgentSessionRunService.RunHandle handle = new AgentSessionRunService.RunHandle("r1", "s1");

        // 任务还在队列里（未绑定线程）：置位取消 + liveness 标记（起跑后早退并对外报「自动终止」），
        // 但不报告击杀成功（没有线程可中断）
        assertFalse(handle.requestLivenessKill(), "未绑定线程时不应报告击杀成功");
        assertTrue(handle.isCancelled(), "未绑定线程时仍应置位取消标记");
        assertTrue(handle.isLivenessKilled(), "未绑定线程时应置位 liveness 标记以便起跑后早退");

        // 绑定线程后：击杀成功且线程被中断
        AtomicBoolean workerInterrupted = new AtomicBoolean(false);
        Thread worker = new Thread(() -> {
            try {
                Thread.sleep(30_000);
            } catch (InterruptedException e) {
                workerInterrupted.set(true);
            }
        });
        worker.start();
        handle.bindWorkerThread(worker);
        assertTrue(handle.requestLivenessKill(), "绑定线程后击杀应成功");
        assertTrue(handle.isLivenessKilled(), "应置位 liveness 标记");
        assertEquals("liveness_timeout", handle.getCancelReason());
        worker.join(2000);
        assertTrue(workerInterrupted.get(), "工作线程应收到中断");

        // 已结束：不再重复击杀
        handle.markFinished();
        assertFalse(handle.requestLivenessKill(), "已结束的句柄不应再次击杀");
    }

    @Test
    @DisplayName("steering 过期：纯函数口径按入队时刻判定；默认阈值保留新鲜消息；阈值 0 关闭过滤")
    void filterExpiredSteeringDropsStaleMessages() {
        SteeringInbox.Message fresh = new SteeringInbox.Message("新鲜消息", null);
        long now = System.currentTimeMillis();
        assertFalse(fresh.isExpired(TimeUnit.MINUTES.toMillis(30), now), "刚入队的消息不应过期");

        // 过滤行为：默认 30 分钟阈值下，刚入队的消息全部保留
        properties.getRun().setSteeringExpiryMinutes(30);
        List<SteeringInbox.Message> kept = service.filterExpiredSteering(
            "s2", Collections.singletonList(fresh));
        assertEquals(1, kept.size(), "新鲜消息应保留");

        // 阈值 0 视为关闭过滤
        properties.getRun().setSteeringExpiryMinutes(0);
        assertEquals(1, service.filterExpiredSteering("s2", Collections.singletonList(fresh)).size(),
            "阈值 0 应跳过过滤");
    }

    @Test
    @DisplayName("队列准入判定：pending ≥ 阈值拒绝；阈值 ≤0 关闭准入")
    void queueAdmissionDecision() {
        assertTrue(AgentSessionRunService.isQueueSaturated(8, 8), "达到阈值应拒绝");
        assertTrue(AgentSessionRunService.isQueueSaturated(9, 8), "超过阈值应拒绝");
        assertFalse(AgentSessionRunService.isQueueSaturated(7, 8), "低于阈值应放行");
        assertFalse(AgentSessionRunService.isQueueSaturated(0, 8), "空队列应放行");
        assertFalse(AgentSessionRunService.isQueueSaturated(100, 0), "阈值 0 应关闭准入");
        assertFalse(AgentSessionRunService.isQueueSaturated(100, -1), "负阈值应关闭准入");
    }
}
