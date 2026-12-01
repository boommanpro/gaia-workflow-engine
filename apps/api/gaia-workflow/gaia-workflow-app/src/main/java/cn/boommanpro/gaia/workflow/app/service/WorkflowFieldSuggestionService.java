package cn.boommanpro.gaia.workflow.app.service;

import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;

/**
 * 工作流新建表单 AI 一键填写（2026-12-01）。
 *
 * <p>给定工作流名称，按「AI 组件配置」页签维护的
 * {@link AgentPromptComposer#KEY_COMPONENT_WORKFLOW_CREATE component.workflow_create}
 * 策略提示词，生成工作流编码（英文小驼峰）与描述。一次性 LLM 补全，AI 只起草——
 * 编码唯一性仍由 create 端点校验，前端把结果填进可编辑表单，用户可改。</p>
 *
 * <p>LLM 失败/输出不可解析时返回 success=false 与原因，不做静默兜底
 * （宁可让用户手填，也不给一个没语义的编码）。</p>
 */
@Slf4j
@Service
public class WorkflowFieldSuggestionService {

    private final LlmCompletionService llmCompletionService;

    private final AgentPromptComposer promptComposer;

    public WorkflowFieldSuggestionService(LlmCompletionService llmCompletionService,
                                          AgentPromptComposer promptComposer) {
        this.llmCompletionService = llmCompletionService;
        this.promptComposer = promptComposer;
    }

    /**
     * @param workflowName 用户输入的工作流名称（必填）
     * @return {success, workflowCode, workflowDesc} 或 {success=false, error}
     */
    public JSONObject suggestFields(String workflowName) {
        JSONObject result = new JSONObject();
        String name = workflowName == null ? "" : workflowName.trim();
        if (name.length() < 2) {
            result.set("success", false).set("error", "请先输入工作流名称（至少 2 个字符）");
            return result;
        }
        String systemPrompt = promptComposer.load(AgentPromptComposer.KEY_COMPONENT_WORKFLOW_CREATE);
        if (systemPrompt == null || systemPrompt.isBlank()) {
            // classpath 默认与 DB 均缺失：不虚构策略，直接失败
            result.set("success", false).set("error", "AI 填写提示词缺失（AI 组件配置 component.workflow_create）");
            return result;
        }
        try {
            String raw = llmCompletionService.complete(systemPrompt, "工作流名称：" + name, 0.2, 300);
            JSONObject fields = parseModelJson(raw);
            String code = fields.getStr("workflowCode");
            String desc = fields.getStr("workflowDesc");
            if (code == null || code.isBlank()) {
                result.set("success", false).set("error", "AI 未返回有效编码，请手动填写");
                return result;
            }
            code = sanitizeCode(code);
            if (code == null) {
                result.set("success", false).set("error", "AI 返回的编码格式不合法，请手动填写");
                return result;
            }
            result.set("success", true);
            result.set("workflowCode", code);
            result.set("workflowDesc", desc == null ? "" : desc.trim());
            return result;
        } catch (Exception e) {
            log.warn("[workflow-suggest] ai fill failed: {}", e.getMessage());
            result.set("success", false).set("error", "AI 生成失败：" + e.getMessage());
            return result;
        }
    }

    /** 容忍模型输出 markdown 代码块/前后杂文：截取首个 { 到最后一个 } 之间的 JSON */
    private JSONObject parseModelJson(String raw) {
        String text = raw == null ? "" : raw.trim();
        int start = text.indexOf('{');
        int end = text.lastIndexOf('}');
        if (start < 0 || end <= start) {
            return new JSONObject();
        }
        try {
            return JSONUtil.parseObj(text.substring(start, end + 1));
        } catch (Exception e) {
            return new JSONObject();
        }
    }

    /** 编码清洗：去空白/连字符/下划线并规范为小驼峰（lowerCamelCase）；不合法返回 null */
    static String sanitizeCode(String code) {
        if (code == null) {
            return null;
        }
        String cleaned = code.trim();
        // 拆开 camelCase / PascalCase / kebab / snake / 空格，重新拼成小驼峰
        String[] parts = cleaned.split("[\\s\\-_]+|(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])");
        StringBuilder sb = new StringBuilder();
        for (String part : parts) {
            if (part.isEmpty()) {
                continue;
            }
            boolean first = sb.length() == 0;
            sb.append(first ? Character.toLowerCase(part.charAt(0)) : Character.toUpperCase(part.charAt(0)));
            if (part.length() > 1) {
                sb.append(part.substring(1).toLowerCase());
            }
        }
        String out = sb.toString();
        if (out.isEmpty() || !out.matches("[A-Za-z][A-Za-z0-9]{1,79}")) {
            return null;
        }
        return out;
    }
}
