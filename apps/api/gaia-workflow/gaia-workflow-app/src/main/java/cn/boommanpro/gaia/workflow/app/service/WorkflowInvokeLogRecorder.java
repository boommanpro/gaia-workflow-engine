package cn.boommanpro.gaia.workflow.app.service;

import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflowLog;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowLogService;
import cn.hutool.json.JSONUtil;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.LocalDateTime;

/**
 * 对外调用日志记录器（2026-12-12 MCP 工具暴露提案抽取共享）：
 * REST invoke 与 MCP invoke 共用同一条落库口径（P-07：抽共享机制，不扩散重复）。
 * 记录失败不反噬调用主流程。
 */
@Component
public class WorkflowInvokeLogRecorder {

    @Autowired
    private GaiaWorkflowLogService workflowLogService;

    /**
     * @param channel 调用渠道（api / mcp；鉴权拦截器的失败记录自写，不经此方法）
     */
    public void record(String workflowCode, String versionNumber, String executionId,
                       LocalDateTime startTime, Object inputs, Object outputs,
                       String errorMessage, String status, String apiPath, String apiKeyPrefix,
                       String channel) {
        try {
            LocalDateTime endTime = LocalDateTime.now();
            Long duration = Duration.between(startTime, endTime).toMillis();
            GaiaWorkflowLog log = new GaiaWorkflowLog();
            log.setWorkflowCode(workflowCode);
            log.setVersionNumber(versionNumber);
            log.setExecutionId(executionId);
            log.setStartTime(startTime);
            log.setEndTime(endTime);
            log.setStatus(status);
            log.setInputParams(inputs != null ? JSONUtil.toJsonStr(inputs) : null);
            log.setOutputParams(outputs != null ? JSONUtil.toJsonStr(outputs) : null);
            log.setErrorMessage(errorMessage);
            log.setExecutionDuration(duration);
            log.setInvokeChannel(channel);
            log.setApiPath(apiPath);
            log.setApiKeyPrefix(apiKeyPrefix);
            log.setCreatedAt(endTime);
            workflowLogService.save(log);
        } catch (Exception ignored) {
            // 记录日志失败不影响调用主流程
        }
    }

    /** key 只留前 8 位入日志（既有口径） */
    public static String maskPrefix(String key) {
        if (key == null || key.length() <= 8) {
            return key;
        }
        return key.substring(0, 8);
    }
}
