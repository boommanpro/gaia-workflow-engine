package cn.boommanpro.gaia.workflow.app.agent.tool.impl;

import cn.boommanpro.gaia.workflow.app.agent.tool.ToolResult;
import cn.boommanpro.gaia.workflow.infra.manage.entity.AgentConfig;
import cn.boommanpro.gaia.workflow.infra.manage.service.AgentConfigService;
import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.lang.reflect.Proxy;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

@DisplayName("WebSearchToolExecutor：服务选择 + Keenable / Tavily 请求与结果映射")
class WebSearchToolExecutorTest {

    private HttpServer server;
    private String response;
    private String path;
    private String keenableHeader;
    private String authorization;
    private JSONObject body;

    @BeforeEach
    void startServer() throws Exception {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            path = exchange.getRequestURI().getPath();
            keenableHeader = exchange.getRequestHeaders().getFirst("X-API-Key");
            authorization = exchange.getRequestHeaders().getFirst("Authorization");
            body = JSONUtil.parseObj(new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8));
            byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(200, bytes.length);
            exchange.getResponseBody().write(bytes);
            exchange.close();
        });
        server.start();
    }

    @AfterEach
    void stopServer() {
        server.stop(0);
    }

    /** 只有 getOne 会被调用：返回给定的 configData（null = 没有保存过配置） */
    private static AgentConfigService configService(String configData) {
        return (AgentConfigService) Proxy.newProxyInstance(
            AgentConfigService.class.getClassLoader(), new Class<?>[]{AgentConfigService.class},
            (proxy, method, args) -> {
                if (!"getOne".equals(method.getName())) throw new UnsupportedOperationException(method.getName());
                if (configData == null) return null;
                AgentConfig config = new AgentConfig();
                config.setConfigData(configData);
                return config;
            });
    }

    private WebSearchToolExecutor executor(String configData, Map<String, String> env) {
        String base = "http://127.0.0.1:" + server.getAddress().getPort();
        return new WebSearchToolExecutor(configService(configData), env::get, base + "/tavily", base + "/keenable");
    }

    private static JSONObject query() {
        return new JSONObject().set("query", " gaia ").set("max_results", 3);
    }

    @Test
    @DisplayName("Keenable：请求头、请求体与 snippet 映射")
    void keenableSearch() {
        response = "{\"results\":[{\"title\":\"A\",\"url\":\"https://a.example\",\"snippet\":\"first\"},"
            + "{\"title\":\"B\",\"url\":\"https://b.example\"}]}";
        ToolResult result = executor(null, Map.of("KEENABLE_API_KEY", "k1")).execute(query(), null);

        assertTrue(result.isSuccess());
        assertEquals("/keenable", path);
        assertEquals("k1", keenableHeader);
        assertNull(authorization);
        assertEquals("gaia", body.getStr("query"));
        assertEquals(3, body.getInt("max_results"));
        assertEquals("realtime", body.getStr("mode"));
        String text = result.toString();
        for (String expected : new String[]{"A", "https://a.example", "first", "B", "https://b.example"}) {
            assertTrue(text.contains(expected), expected);
        }
    }

    @Test
    @DisplayName("Tavily：只有 TAVILY_API_KEY 时请求与原来一致")
    void tavilySearchUnchanged() {
        response = "{\"results\":[{\"title\":\"A\",\"url\":\"https://a.example\",\"content\":\"first\"}]}";
        ToolResult result = executor(null, Map.of("TAVILY_API_KEY", "t1")).execute(query(), null);

        assertTrue(result.isSuccess());
        assertEquals("/tavily", path);
        assertEquals("Bearer t1", authorization);
        assertNull(keenableHeader);
        assertEquals(java.util.Set.of("query", "max_results"), body.keySet());
        assertTrue(result.toString().contains("first"));
    }

    @Test
    @DisplayName("服务选择：库配置优先，旧配置视为 Tavily，环境变量 Keenable 先于 Tavily")
    void resolvesProvider() {
        Map<String, String> both = Map.of("KEENABLE_API_KEY", "k1", "TAVILY_API_KEY", "t1");
        assertEquals(new WebSearchToolExecutor.Credential("tavily", "old"),
            executor("{\"apiKey\":\"old\"}", both).resolveCredential());
        assertEquals(new WebSearchToolExecutor.Credential("keenable", "new"),
            executor("{\"apiKey\":\"new\",\"provider\":\"keenable\"}", Map.of()).resolveCredential());
        assertEquals(new WebSearchToolExecutor.Credential("keenable", "k1"), executor(null, both).resolveCredential());
        assertNull(executor(null, Map.of()).resolveCredential());
    }

    @Test
    @DisplayName("未配置密钥、Keenable 响应缺少 results 时返回失败")
    void reportsFailures() {
        assertFalse(executor(null, Map.of()).execute(query(), null).isSuccess());
        assertNull(path);
        response = "{}";
        assertFalse(executor(null, Map.of("KEENABLE_API_KEY", "k1")).execute(query(), null).isSuccess());
    }
}
