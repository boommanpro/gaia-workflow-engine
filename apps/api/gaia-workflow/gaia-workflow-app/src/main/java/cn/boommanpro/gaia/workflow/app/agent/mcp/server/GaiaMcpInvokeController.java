package cn.boommanpro.gaia.workflow.app.agent.mcp.server;

import cn.boommanpro.gaia.workflow.app.executor.WorkflowExecutor;
import cn.boommanpro.gaia.workflow.app.service.WorkflowInputSchemaSupport;
import cn.boommanpro.gaia.workflow.app.service.WorkflowInvokeLogRecorder;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflow;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflowApi;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflowVersion;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowApiService;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowService;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowVersionService;
import cn.hutool.json.JSONArray;
import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

import javax.servlet.http.HttpServletResponse;
import java.time.LocalDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/**
 * 已发布工作流的 MCP 服务面（2026-12-12 MCP 工具暴露提案）—— {@code POST /mcp/invoke}。
 *
 * <p>与建流控制面（{@code /mcp/gaia/{sessionKey}}）分开、互不影响：
 * 这里把每一条 <b>已发布（上架）</b> 的工作流映射为一个 MCP 工具，任何 streamable-http
 * MCP 客户端（Claude Code / Cursor / DeepSeek 等）接入后 tools/list 即可发现并调用——
 * 「工作流成为本地 Agent 的工具」。</p>
 *
 * <ul>
 *   <li>可见性开关 = 既有「发布/下架」（gaia_workflow_api.status），不新增开关字段</li>
 *   <li>inputSchema 从当前生效版本 start 节点 outputs 派生（仅工具说明，运行时仍由执行链校验）</li>
 *   <li>tools/call 与 REST invoke（POST /api/v1/wf/{code}）同一条执行与日志链路，
 *       落 {@code gaia_workflow_log(invoke_channel="mcp")}</li>
 *   <li>鉴权 = 实例级 X-API-Key（GAIA_API_KEY），与建流面同轨；
 *       未配置 = 本地单机信任模式放行（公网部署必须配置，页面有横幅提示）</li>
 * </ul>
 */
@Slf4j
@RestController
public class GaiaMcpInvokeController {

    private static final String SUPPORTED_PROTOCOL_VERSION = "2025-03-26";
    private static final String SERVER_NAME = "gaia-workflows";
    private static final String SERVER_VERSION = "1.0.0";
    private static final String INVOKE_CHANNEL = "mcp";

    private final GaiaWorkflowApiService apiService;
    private final GaiaWorkflowService workflowService;
    private final GaiaWorkflowVersionService versionService;
    private final WorkflowExecutor workflowExecutor;
    private final WorkflowInvokeLogRecorder logRecorder;

    public GaiaMcpInvokeController(GaiaWorkflowApiService apiService,
                                   GaiaWorkflowService workflowService,
                                   GaiaWorkflowVersionService versionService,
                                   WorkflowExecutor workflowExecutor,
                                   WorkflowInvokeLogRecorder logRecorder) {
        this.apiService = apiService;
        this.workflowService = workflowService;
        this.versionService = versionService;
        this.workflowExecutor = workflowExecutor;
        this.logRecorder = logRecorder;
    }

    @PostMapping("/mcp/invoke")
    public Object handle(@RequestBody(required = false) String rawBody,
                         HttpServletResponse response) {
        JSONObject request;
        try {
            request = rawBody == null || rawBody.isEmpty() ? new JSONObject() : JSONUtil.parseObj(rawBody);
        } catch (Exception e) {
            response.setStatus(400);
            return jsonRpcError(null, -32700, "Parse error");
        }
        String method = request.getStr("method", "");
        Object id = request.get("id");
        boolean isNotification = id == null;
        JSONObject params = request.getJSONObject("params");
        if (params == null) {
            params = new JSONObject();
        }

        switch (method) {
            case "initialize": {
                String requested = params.getStr("protocolVersion");
                String protocolVersion = requested != null && !requested.isEmpty()
                    ? requested : SUPPORTED_PROTOCOL_VERSION;
                return new JSONObject()
                    .set("jsonrpc", "2.0")
                    .set("id", id)
                    .set("result", new JSONObject()
                        .set("protocolVersion", protocolVersion)
                        .set("capabilities", new JSONObject().set("tools", new JSONObject().set("listChanged", false)))
                        .set("serverInfo", new JSONObject().set("name", SERVER_NAME).set("version", SERVER_VERSION))
                        .set("instructions", instructions()));
            }
            case "tools/list": {
                return new JSONObject()
                    .set("jsonrpc", "2.0")
                    .set("id", id)
                    .set("result", new JSONObject().set("tools", toolsSchema()));
            }
            case "tools/call": {
                return new JSONObject()
                    .set("jsonrpc", "2.0")
                    .set("id", id)
                    .set("result", callWorkflow(params));
            }
            case "ping": {
                return new JSONObject().set("jsonrpc", "2.0").set("id", id).set("result", new JSONObject());
            }
            default: {
                if (isNotification) {
                    response.setStatus(202);
                    return null;
                }
                return jsonRpcError(id, -32601, "Method not found: " + method);
            }
        }
    }

    /** 无服务端推送需求：与建流面同语义 405 */
    @GetMapping("/mcp/invoke")
    public void streamNotSupported(HttpServletResponse response) {
        response.setStatus(405);
    }

    /** MCP 会话终止：无服务端状态，幂等空响应 */
    @DeleteMapping("/mcp/invoke")
    public void terminate() {
        // no-op
    }

    // ---------------- 工具映射 ----------------

    private String instructions() {
        return "此服务器把 Gaia 中已发布（上架）的工作流暴露为工具。"
            + "每个工具对应一条工作流：name 为工作流编码，inputSchema 来自该工作流 start 节点的输出声明。"
            + "调用 tools/call 即同步执行工作流并返回结果。发布/下架在工作流管理的 API 文档中操作。";
    }

    /** tools/list：已上架工作流 → 工具描述（当前生效版本 start outputs 派生 schema） */
    private JSONArray toolsSchema() {
        JSONArray tools = new JSONArray();
        List<GaiaWorkflowApi> published = apiService.listPublished();
        if (published == null) {
            return tools;
        }
        for (GaiaWorkflowApi api : published) {
            String code = api.getWorkflowCode();
            String dsl = currentVersionDsl(code);
            Map<String, Object> inputSchema = dsl == null
                ? WorkflowInputSchemaSupport.EMPTY_OBJECT_SCHEMA
                : WorkflowInputSchemaSupport.startOutputSchema(dsl);
            JSONObject tool = new JSONObject()
                .set("name", code)
                .set("description", toolDescription(api))
                .set("inputSchema", new JSONObject(inputSchema));
            tools.add(tool);
        }
        return tools;
    }

    private String toolDescription(GaiaWorkflowApi api) {
        StringBuilder sb = new StringBuilder();
        GaiaWorkflow workflow = workflowService.getOne(
            new QueryWrapper<GaiaWorkflow>().eq("workflow_code", api.getWorkflowCode()).last("LIMIT 1"));
        if (workflow != null && workflow.getWorkflowName() != null) {
            sb.append(workflow.getWorkflowName());
        }
        if (workflow != null && workflow.getWorkflowDesc() != null && !workflow.getWorkflowDesc().isEmpty()) {
            sb.append("：").append(workflow.getWorkflowDesc());
        }
        if (sb.length() == 0) {
            sb.append("Gaia 已发布工作流 ").append(api.getWorkflowCode());
        }
        return sb.toString();
    }

    /** tools/call：与 REST invoke 同链路（当前生效版本同步执行 + gaia_workflow_log(channel=mcp)） */
    private JSONObject callWorkflow(JSONObject params) {
        String code = params.getStr("name", "");
        JSONObject args = params.getJSONObject("arguments");
        if (args == null) {
            args = new JSONObject();
        }
        Map<String, Object> inputs = new LinkedHashMap<>(args);
        LocalDateTime startTime = LocalDateTime.now();
        String executionId = UUID.randomUUID().toString();

        GaiaWorkflowApi api = publishedApi(code);
        if (api == null) {
            logRecorder.record(code, "unknown", executionId, startTime, inputs, null,
                "工作流未发布或不存在（MCP）", "FAILED", "/mcp/invoke", null, INVOKE_CHANNEL);
            return textResult("工作流未发布或不存在：" + code + "。请先在工作流管理的 API 文档中发布。", true);
        }
        GaiaWorkflowVersion version = currentVersion(code);
        if (version == null || version.getWorkflowData() == null) {
            logRecorder.record(code, "unknown", executionId, startTime, inputs, null,
                "工作流没有生效版本（MCP）", "FAILED", "/mcp/invoke",
                WorkflowInvokeLogRecorder.maskPrefix(api.getApiKey()), INVOKE_CHANNEL);
            return textResult("工作流没有生效版本：" + code + "。请先在编辑器发布。", true);
        }
        long started = System.currentTimeMillis();
        try {
            Map<String, Object> result = workflowExecutor.execute(version.getWorkflowData(), inputs);
            logRecorder.record(code, version.getVersionNumber(), executionId, startTime, inputs, result,
                null, "SUCCESS", "/mcp/invoke",
                WorkflowInvokeLogRecorder.maskPrefix(api.getApiKey()), INVOKE_CHANNEL);
            log.info("[mcp-invoke] workflow={} 执行完成 (cost={}ms)", code, System.currentTimeMillis() - started);
            JSONObject payload = new JSONObject()
                .set("executionId", executionId)
                .set("result", result == null ? new JSONObject() : new JSONObject(result));
            return textResult(payload.toString(), false);
        } catch (Exception e) {
            log.warn("[mcp-invoke] workflow={} 执行失败: {}", code, e.getMessage());
            logRecorder.record(code, version.getVersionNumber(), executionId, startTime, inputs, null,
                e.getMessage(), "FAILED", "/mcp/invoke",
                WorkflowInvokeLogRecorder.maskPrefix(api.getApiKey()), INVOKE_CHANNEL);
            return textResult("执行失败：" + e.getMessage(), true);
        }
    }

    private JSONObject textResult(String text, boolean isError) {
        JSONArray content = new JSONArray();
        content.add(new JSONObject().set("type", "text").set("text", text));
        return new JSONObject().set("content", content).set("isError", isError);
    }

    private GaiaWorkflowApi publishedApi(String code) {
        if (code == null || code.isEmpty()) {
            return null;
        }
        List<GaiaWorkflowApi> published = apiService.listPublished();
        if (published == null) {
            return null;
        }
        for (GaiaWorkflowApi api : published) {
            if (code.equals(api.getWorkflowCode())) {
                return api;
            }
        }
        return null;
    }

    private String currentVersionDsl(String code) {
        GaiaWorkflowVersion version = currentVersion(code);
        return version == null ? null : version.getWorkflowData();
    }

    private GaiaWorkflowVersion currentVersion(String code) {
        GaiaWorkflow workflow = workflowService.getOne(
            new QueryWrapper<GaiaWorkflow>().eq("workflow_code", code).last("LIMIT 1"));
        if (workflow == null || workflow.getCurrentVersionId() == null) {
            return null;
        }
        return versionService.getOne(new QueryWrapper<GaiaWorkflowVersion>()
            .eq("workflow_code", code)
            .eq("id", workflow.getCurrentVersionId())
            .eq("is_current", 1)
            .last("LIMIT 1"));
    }

    private static JSONObject jsonRpcError(Object id, int code, String message) {
        JSONObject error = new JSONObject()
            .set("code", code)
            .set("message", message);
        return new JSONObject()
            .set("jsonrpc", "2.0")
            .set("id", id)
            .set("error", error);
    }
}
