package cn.boommanpro.gaia.workflow.app.agent.mcp.server;

import cn.boommanpro.gaia.workflow.app.executor.WorkflowExecutor;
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
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * MCP 服务面（/mcp/invoke）验收（2026-12-12 提案 A1/A2）：
 * tools/list 只含已上架工作流且 schema 与 start outputs 同构；tools/call 走执行链并落
 * channel=mcp 日志；未上架/无生效版本/执行失败各自报错明示。
 */
class GaiaMcpInvokeTest {

    private GaiaWorkflowApiService apiService;
    private GaiaWorkflowService workflowService;
    private GaiaWorkflowVersionService versionService;
    private WorkflowExecutor workflowExecutor;
    private WorkflowInvokeLogRecorder logRecorder;
    private GaiaMcpInvokeController controller;

    private static final String DSL = "{\"nodes\":["
        + "{\"id\":\"start_0\",\"type\":\"start\",\"data\":{\"title\":\"Start\","
        + "\"outputs\":{\"type\":\"object\",\"properties\":{\"city\":{\"type\":\"string\",\"title\":\"城市\"}}}}},"
        + "{\"id\":\"end_0\",\"type\":\"end\",\"data\":{\"title\":\"End\"}}],\"edges\":[]}";

    @BeforeEach
    void setUp() {
        apiService = mock(GaiaWorkflowApiService.class);
        workflowService = mock(GaiaWorkflowService.class);
        versionService = mock(GaiaWorkflowVersionService.class);
        workflowExecutor = mock(WorkflowExecutor.class);
        logRecorder = mock(WorkflowInvokeLogRecorder.class);
        controller = new GaiaMcpInvokeController(
            apiService, workflowService, versionService, workflowExecutor, logRecorder);
    }

    private void stubPublished(GaiaWorkflowApi... apis) {
        when(apiService.listPublished()).thenReturn(List.of(apis));
    }

    private static GaiaWorkflowApi api(String code) {
        GaiaWorkflowApi api = new GaiaWorkflowApi();
        api.setWorkflowCode(code);
        api.setApiKey("sk-test1234567890");
        api.setStatus(1);
        return api;
    }

    private void stubWorkflowWithVersion(String code) {
        GaiaWorkflow workflow = new GaiaWorkflow();
        workflow.setWorkflowCode(code);
        workflow.setWorkflowName("天气查询");
        workflow.setWorkflowDesc("查询城市天气");
        workflow.setCurrentVersionId(11L);
        when(workflowService.getOne(any())).thenReturn(workflow);

        GaiaWorkflowVersion version = new GaiaWorkflowVersion();
        version.setWorkflowCode(code);
        version.setVersionNumber("v1.2");
        version.setWorkflowData(DSL);
        when(versionService.getOne(any())).thenReturn(version);
    }

    private JSONObject rpc(String method, JSONObject params) {
        JSONObject req = new JSONObject().set("jsonrpc", "2.0").set("id", 1).set("method", method);
        if (params != null) {
            req.set("params", params);
        }
        MockHttpServletResponse response = new MockHttpServletResponse();
        Object raw = controller.handle(req.toString(), response);
        return raw == null ? new JSONObject() : JSONUtil.parseObj(raw.toString());
    }

    @Test
    @DisplayName("initialize：回服务端信息 gaia-workflows")
    void initializeReturnsServerInfo() {
        JSONObject resp = rpc("initialize", new JSONObject().set("protocolVersion", "2025-03-26"));
        JSONObject result = resp.getJSONObject("result");
        assertEquals("gaia-workflows", result.getJSONObject("serverInfo").getStr("name"));
        assertEquals("2025-03-26", result.getStr("protocolVersion"));
    }

    @Test
    @DisplayName("tools/list：已上架工作流映射为工具，inputSchema 与 start outputs 同构")
    void toolsListMapsPublishedWorkflows() {
        stubPublished(api("wf_weather"));
        stubWorkflowWithVersion("wf_weather");

        JSONObject resp = rpc("tools/list", null);
        JSONArray tools = resp.getJSONObject("result").getJSONArray("tools");
        assertEquals(1, tools.size());
        JSONObject tool = tools.getJSONObject(0);
        assertEquals("wf_weather", tool.getStr("name"));
        assertTrue(tool.getStr("description").contains("天气查询"));
        assertTrue(tool.getStr("description").contains("查询城市天气"));
        JSONObject schema = tool.getJSONObject("inputSchema");
        assertTrue(schema.getJSONObject("properties").containsKey("city"));
    }

    @Test
    @DisplayName("tools/list：无生效版本的工作流按空参数 schema 呈现（仍上架可见）")
    void toolsListWithoutVersionUsesEmptySchema() {
        stubPublished(api("wf_noversion"));
        when(workflowService.getOne(any())).thenReturn(null);

        JSONObject resp = rpc("tools/list", null);
        JSONArray tools = resp.getJSONObject("result").getJSONArray("tools");
        assertEquals(1, tools.size());
        assertTrue(tools.getJSONObject(0).getJSONObject("inputSchema")
            .getJSONObject("properties").isEmpty());
    }

    @Test
    @DisplayName("tools/call：成功执行落 channel=mcp SUCCESS 日志，返回 executionId")
    void toolsCallExecutesAndLogsSuccess() {
        stubPublished(api("wf_weather"));
        stubWorkflowWithVersion("wf_weather");
        when(workflowExecutor.execute(anyString(), any()))
            .thenReturn(Map.of("weather", "晴 26℃"));

        JSONObject resp = rpc("tools/call", new JSONObject()
            .set("name", "wf_weather")
            .set("arguments", new JSONObject().set("city", "北京")));
        JSONObject result = resp.getJSONObject("result");
        assertEquals(Boolean.FALSE, result.getBool("isError"));
        assertTrue(result.getJSONArray("content").getJSONObject(0).getStr("text").contains("executionId"));

        ArgumentCaptor<String> channel = ArgumentCaptor.forClass(String.class);
        verify(logRecorder, times(1)).record(eq("wf_weather"), eq("v1.2"), anyString(),
            any(), any(), any(), isNull(), eq("SUCCESS"), eq("/mcp/invoke"), anyString(),
            channel.capture());
        assertEquals("mcp", channel.getValue());
    }

    @Test
    @DisplayName("tools/call：未上架 name 报错明示（不进执行器）")
    void toolsCallRejectsUnpublished() {
        stubPublished(api("wf_other"));
        JSONObject resp = rpc("tools/call", new JSONObject().set("name", "wf_hidden"));
        JSONObject result = resp.getJSONObject("result");
        assertEquals(Boolean.TRUE, result.getBool("isError"));
        assertTrue(result.getJSONArray("content").getJSONObject(0).getStr("text").contains("未发布"));
        verify(workflowExecutor, times(0)).execute(anyString(), any());
        verify(logRecorder, times(1)).record(eq("wf_hidden"), eq("unknown"), anyString(),
            any(), any(), isNull(), anyString(), eq("FAILED"), eq("/mcp/invoke"),
            isNull(), eq("mcp"));
    }

    @Test
    @DisplayName("tools/call：执行异常 → isError + FAILED 日志（错误文案不带堆栈）")
    void toolsCallFailureIsErrorResult() {
        stubPublished(api("wf_weather"));
        stubWorkflowWithVersion("wf_weather");
        when(workflowExecutor.execute(anyString(), any())).thenThrow(new RuntimeException("上游超时"));

        JSONObject resp = rpc("tools/call", new JSONObject().set("name", "wf_weather"));
        JSONObject result = resp.getJSONObject("result");
        assertEquals(Boolean.TRUE, result.getBool("isError"));
        assertTrue(result.getJSONArray("content").getJSONObject(0).getStr("text").contains("上游超时"));
        verify(logRecorder, times(1)).record(eq("wf_weather"), eq("v1.2"), anyString(),
            any(), any(), isNull(), anyString(), eq("FAILED"), eq("/mcp/invoke"),
            anyString(), eq("mcp"));
    }

    @Test
    @DisplayName("ping 空结果；未知方法 -32601")
    void pingAndUnknownMethod() {
        JSONObject ping = rpc("ping", null);
        assertEquals(new JSONObject(), ping.getJSONObject("result"));

        JSONObject unknown = rpc("resources/list", null);
        assertEquals(-32601, unknown.getJSONObject("error").getInt("code"));
    }
}
