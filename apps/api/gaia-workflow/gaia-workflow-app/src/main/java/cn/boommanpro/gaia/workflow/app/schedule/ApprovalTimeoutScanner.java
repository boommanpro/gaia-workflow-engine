package cn.boommanpro.gaia.workflow.app.schedule;

import cn.boommanpro.gaia.workflow.app.service.ApprovalOrchestrator;
import lombok.extern.slf4j.Slf4j;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 审批超时代管扫描（2026-12-12 HITL 提案 B4）。
 *
 * <p>骨架与 {@code WorkflowSchedulerService} 同款纪律：单线程 fixedDelay 天然不重叠、
 * DB 是唯一事实源、单条失败不拖垮整轮。到期判定在
 * {@link ApprovalOrchestrator#processTimeouts()}（expires_at <= now 且 pending，
 * CAS 抢占防与人工决策重复派发）。</p>
 */
@Slf4j
@Component
public class ApprovalTimeoutScanner {

    private final ApprovalOrchestrator approvalOrchestrator;

    public ApprovalTimeoutScanner(ApprovalOrchestrator approvalOrchestrator) {
        this.approvalOrchestrator = approvalOrchestrator;
    }

    /** 每 30s 扫一轮到期审批，按 timeoutPolicy 代批（0=不限时的记录不会出现在到期集合里）。 */
    @Scheduled(fixedDelay = 30_000, initialDelay = 30_000)
    public void scan() {
        try {
            int dispatched = approvalOrchestrator.processTimeouts();
            if (dispatched > 0) {
                log.info("[approval-timeout] 本轮代批 {} 条", dispatched);
            }
        } catch (Exception e) {
            log.warn("[approval-timeout] 扫描失败（不拖垮调度）: {}", e.getMessage());
        }
    }
}
