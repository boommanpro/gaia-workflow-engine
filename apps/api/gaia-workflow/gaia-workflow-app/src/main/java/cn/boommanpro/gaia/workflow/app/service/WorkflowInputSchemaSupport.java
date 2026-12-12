package cn.boommanpro.gaia.workflow.app.service;

import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 工作流入参 schema 支持（2026-12-12 MCP 工具暴露提案）：
 * 从工作流 DSL 的 start 节点 outputs 派生「入参 JSON Schema」——与调度器
 * 入参派生、subflow-options 同一事实源（start.outputs，P-01）。
 * 该 schema 仅面向 Agent 的工具说明，运行时校验仍由执行链负责（P-03：人机同规）。
 */
public final class WorkflowInputSchemaSupport {

    private WorkflowInputSchemaSupport() {
    }

    public static final Map<String, Object> EMPTY_OBJECT_SCHEMA = emptyObjectSchema();

    public static Map<String, Object> emptyObjectSchema() {
        Map<String, Object> schema = new LinkedHashMap<>();
        schema.put("type", "object");
        schema.put("properties", new LinkedHashMap<>());
        return schema;
    }

    /**
     * 解析 workflowData（DSL JSON 字符串）取 start 节点 data.outputs 作为入参 schema。
     * 解析失败/无 start/无 outputs 一律返回空 object schema（调用方统一按无参数处理）。
     */
    public static Map<String, Object> startOutputSchema(String workflowDataJson) {
        try {
            JSONObject doc = JSONUtil.parseObj(workflowDataJson);
            var nodes = doc.getJSONArray("nodes");
            if (nodes == null) {
                return emptyObjectSchema();
            }
            for (int i = 0; i < nodes.size(); i++) {
                JSONObject node = nodes.getJSONObject(i);
                if (node != null && "start".equals(node.getStr("type"))) {
                    JSONObject data = node.getJSONObject("data");
                    if (data != null && data.getJSONObject("outputs") != null) {
                        JSONObject outputs = data.getJSONObject("outputs");
                        // outputs 自身就是 JSON Schema 形状（type=object + properties）
                        @SuppressWarnings("unchecked")
                        Map<String, Object> schema = new LinkedHashMap<>(outputs);
                        return schema;
                    }
                }
            }
        } catch (Exception ignore) {
            // 单份 DSL 解析失败按无参数处理，与既有 extractNodeSchema 口径一致
        }
        return emptyObjectSchema();
    }
}
