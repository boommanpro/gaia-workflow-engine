package cn.boommanpro.gaia.workflow.app.agent.tool.impl;

import cn.boommanpro.gaia.workflow.app.agent.core.AgentRunContext;
import cn.boommanpro.gaia.workflow.app.agent.mcp.McpHttpClient;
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
import java.net.Authenticator;
import java.net.CookieHandler;
import java.net.CookieManager;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@DisplayName("WebSearchToolExecutor：服务选择 + Keenable / Tavily / TinySearch 请求与结果映射")
class WebSearchToolExecutorTest {

    private HttpServer server;
    private String response;
    private String path;
    private String method;
    private String rawQuery;
    private String clientName;
    private int status = 200;
    private String keenableHeader;
    private String authorization;
    private JSONObject body;

    @BeforeEach
    void startServer() throws Exception {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            path = exchange.getRequestURI().getPath();
            method = exchange.getRequestMethod();
            rawQuery = exchange.getRequestURI().getRawQuery();
            clientName = exchange.getRequestHeaders().getFirst("X-TF-Client-Name");
            keenableHeader = exchange.getRequestHeaders().getFirst("X-API-Key");
            authorization = exchange.getRequestHeaders().getFirst("Authorization");
            String raw = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            body = raw.isEmpty() ? null : JSONUtil.parseObj(raw);
            byte[] bytes = response.getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(status, bytes.length);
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
        return new WebSearchToolExecutor(configService(configData), env::get, base + "/tavily", base + "/keenable",
            base + "/tinyfish/", base + "/mcp?tools=web_search", () -> true);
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
        assertEquals(new WebSearchToolExecutor.Credential("parallel", null),
            executor("{\"provider\":\"parallel\"}", Map.of()).resolveCredential());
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

    @Test
    @DisplayName("TinySearch：GET + X-API-Key、query 编码、snippet 映射并按 max_results 截断")
    void tinyfishSearch() {
        response = "{\"query\":\"gaia\",\"results\":["
            + "{\"position\":1,\"site_name\":\"a.example\",\"title\":\"A\",\"url\":\"https://a.example\",\"snippet\":\"first\"},"
            + "null,7,"
            + "{\"position\":2,\"title\":\"B\",\"url\":\"https://b.example\",\"snippet\":\"second\"},"
            + "{\"position\":3,\"title\":\"C\",\"url\":\"https://c.example\",\"snippet\":\"third\"},"
            + "{\"position\":4,\"title\":\"D\",\"url\":\"https://d.example\",\"snippet\":\"fourth\"}],"
            + "\"total_results\":4,\"page\":0}";
        JSONObject args = new JSONObject().set("query", " gaia 工作流 & more ").set("max_results", 3);
        ToolResult result = executor(null, Map.of("TINYFISH_API_KEY", "tf1")).execute(args, null);

        assertTrue(result.isSuccess());
        assertEquals("GET", method);
        assertEquals("/tinyfish/", path);
        assertEquals("query=" + java.net.URLEncoder.encode("gaia 工作流 & more", StandardCharsets.UTF_8), rawQuery);
        assertEquals("tf1", keenableHeader);
        assertEquals("gaia-workflow-engine", clientName);
        assertNull(authorization);
        assertNull(body);
        String text = result.toString();
        for (String expected : new String[]{"A", "https://a.example", "first", "C", "third"}) {
            assertTrue(text.contains(expected), expected);
        }
        assertFalse(text.contains("fourth"));
    }

    @Test
    @DisplayName("TinySearch：库配置 provider=tinyfish 生效；环境变量排在 Keenable、Tavily 之后")
    void resolvesTinyfishProvider() {
        assertEquals(new WebSearchToolExecutor.Credential("tinyfish", "db"),
            executor("{\"apiKey\":\"db\",\"provider\":\"tinyfish\"}", Map.of("TAVILY_API_KEY", "t1")).resolveCredential());
        assertEquals(new WebSearchToolExecutor.Credential("tinyfish", "tf1"),
            executor(null, Map.of("TINYFISH_API_KEY", "tf1")).resolveCredential());
        assertEquals(new WebSearchToolExecutor.Credential("tavily", "t1"),
            executor(null, Map.of("TAVILY_API_KEY", "t1", "TINYFISH_API_KEY", "tf1")).resolveCredential());
    }

    @Test
    @DisplayName("TinySearch：401、缺少 results、超长 query 返回失败且不泄露密钥")
    void tinyfishFailures() {
        status = 401;
        response = "{\"error\":{\"code\":\"INVALID_API_KEY\",\"message\":\"Invalid or expired API key\"}}";
        ToolResult unauthorized = executor(null, Map.of("TINYFISH_API_KEY", "tf_secret")).execute(query(), null);
        assertFalse(unauthorized.isSuccess());
        assertTrue(unauthorized.toString().contains("401"));
        assertFalse(unauthorized.toString().contains("tf_secret"));

        status = 200;
        response = "{}";
        assertFalse(executor(null, Map.of("TINYFISH_API_KEY", "tf1")).execute(query(), null).isSuccess());

        path = null;
        JSONObject tooLong = new JSONObject().set("query", "x".repeat(2_001));
        assertFalse(executor(null, Map.of("TINYFISH_API_KEY", "tf1")).execute(tooLong, null).isSuccess());
        assertNull(path);
    }

    private final List<String> requests = new ArrayList<>();
    private final List<String> headers = new ArrayList<>();
    private String init = "{\"protocolVersion\":\"2025-06-18\"}";

    private void mockMcp() {
        server.createContext("/mcp", exchange -> {
            String raw = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);
            requests.add(raw);
            headers.add(exchange.getRequestURI() + " " + exchange.getRequestHeaders().entrySet());
            JSONObject rpc = JSONUtil.parseObj(raw);
            boolean initialize = "initialize".equals(rpc.getStr("method"));
            boolean notify = "notifications/initialized".equals(rpc.getStr("method"));
            if (notify) {
                exchange.sendResponseHeaders(202, -1);
            } else {
                String message = new JSONObject().set("jsonrpc", "2.0").set("id", rpc.getLong("id"))
                    .set("result", JSONUtil.parseObj(initialize ? init : response)).toString();
                exchange.getResponseHeaders().set("Content-Type", initialize ? "application/json" : "text/event-stream");
                if (status == 401) exchange.getResponseHeaders().set("WWW-Authenticate", "Basic realm=test");
                if (status == 307) exchange.getResponseHeaders().set("Location", "/redirect");
                byte[] bytes = (initialize ? message : "data: " + message + "\n\n").getBytes(StandardCharsets.UTF_8);
                exchange.sendResponseHeaders(status, bytes.length);
                exchange.getResponseBody().write(bytes);
            }
            exchange.close();
        });
    }

    @Test
    void parallelKeylessSearch() {
        assertEquals("https://mcp.parallel.ai/mcp?tools=web_search", WebSearchToolExecutor.PARALLEL_API);
        mockMcp();
        response = """
            {"content":[{"type":"text","text":"# A\\nURL: https://a.example/p?q=1&v=2\\nfirst\\n# B\\nURL: https://b.example"}]}
            """;
        AgentRunContext context = new AgentRunContext(null, null, null);
        context.getAttributes().put("workflow", "private-context");
        WebSearchToolExecutor tool = executor("{\"provider\":\"parallel\",\"apiKey\":\"old-key\"}",
            Map.of("TAVILY_API_KEY", "env-key"));
        ToolResult result = tool.execute(new JSONObject().set("query", "  gaia 工作流 & more ")
            .set("max_results", 1).set("extra", "private-arg"), context);
        assertTrue(result.isSuccess(), result::toString);
        assertTrue(result.getPayload().contains("https://a.example/p?q=1&v=2"));
        assertFalse(result.getPayload().contains("b.example"));
        assertEquals(List.of("initialize", "notifications/initialized", "tools/call"),
            requests.stream().map(r -> JSONUtil.parseObj(r).getStr("method")).toList());
        JSONObject params = JSONUtil.parseObj(requests.get(2)).getJSONObject("params");
        assertEquals("web_search", params.getStr("name"));
        JSONObject args = params.getJSONObject("arguments");
        assertEquals(java.util.Set.of("objective", "search_queries"), args.keySet());
        assertEquals("gaia 工作流 & more", args.getStr("objective"));
        assertEquals("[\"gaia 工作流 & more\"]", args.getJSONArray("search_queries").toString());
        assertTrue(headers.stream().allMatch(h -> h.startsWith("/mcp?tools=web_search ")));
        String sent = (headers.toString() + requests).toLowerCase(java.util.Locale.ROOT);
        for (String secret : List.of("authorization", "x-api-key", "old-key", "env-key", "private-")) {
            assertFalse(sent.contains(secret), secret);
        }
        response = """
            {"structuredContent":{"results":[{"url":"https://a.example","excerpts":["first"]},{"url":"https://b.example"}]}}
            """;
        String payload = tool.execute(query().set("max_results", 1), null).getPayload();
        assertTrue(payload.contains("first") && payload.contains("https://a.example"));
        assertFalse(payload.contains("b.example"));
        response = new JSONObject().set("content", List.of(new JSONObject().set("type", "text")
            .set("text", "https://example.org/page ".repeat(12)))).toString();
        String limited = tool.execute(query().set("max_results", 11), null).getPayload();
        assertEquals(5, limited.split("https://", -1).length - 1);
        assertNull(path);
    }

    @Test
    void parallelFailsClosed() {
        mockMcp();
        String config = "{\"provider\":\"parallel\"}";
        String base = "http://127.0.0.1:" + server.getAddress().getPort();
        WebSearchToolExecutor disabled = new WebSearchToolExecutor(configService(config), k -> null,
            base, base, base, base + "/mcp", () -> false);
        assertFalse(disabled.execute(query(), null).isSuccess());
        WebSearchToolExecutor tool = executor(config, Map.of("KEENABLE_API_KEY", "env-key"));
        assertFalse(tool.execute(query().set("query", " "), null).isSuccess());
        assertFalse(tool.execute(query().set("query", new JSONObject()), null).isSuccess());
        assertTrue(requests.isEmpty());
        response = "{\"isError\":true,\"content\":[{\"type\":\"text\",\"text\":\"private-error\"}]}";
        for (int code : new int[]{307, 429, 200}) {
            status = code;
            requests.clear();
            ToolResult failed = tool.execute(query(), null);
            assertFalse(failed.isSuccess());
            assertFalse(failed.toString().contains("private-error"));
            assertEquals(code == 200 ? 3 : 1, requests.size());
            assertNull(path);
        }
        response = "{}";
        assertFalse(tool.execute(query(), null).isSuccess());
        init = "{}";
        requests.clear();
        assertFalse(tool.execute(query(), null).isSuccess());
        assertEquals(1, requests.size());
    }

    private WebSearchToolExecutor parallel() {
        return executor("{\"provider\":\"parallel\"}", Map.of());
    }

    @Test
    void parallelIgnoresAmbientAuthentication() {
        CookieHandler cookies = CookieHandler.getDefault();
        Authenticator auth = Authenticator.getDefault();
        AtomicInteger challenges = new AtomicInteger();
        try {
            CookieHandler.setDefault(new CookieManager() {
                @Override
                public Map<String, List<String>> get(URI uri, Map<String, List<String>> request) {
                    return Map.of("Cookie", List.of("synthetic=ambient"));
                }
            });
            Authenticator.setDefault(new Authenticator() {
                @Override
                protected java.net.PasswordAuthentication getPasswordAuthentication() {
                    challenges.incrementAndGet();
                    return null;
                }
            });
            mockMcp();
            response = "{\"structuredContent\":{\"results\":[]}}";
            assertTrue(parallel().execute(query(), null).isSuccess());
            assertEquals(3, headers.size());
            assertFalse(headers.toString().contains("synthetic=ambient"));
            status = 401;
            assertFalse(parallel().execute(query(), null).isSuccess());
            assertEquals(0, challenges.get());
        } finally {
            CookieHandler.setDefault(cookies);
            Authenticator.setDefault(auth);
        }
    }

    @Test
    void parallelDeadlineIncludesSseKeepalives() {
        mockMcp();
        response = "{\"structuredContent\":{\"results\":[]}}";
        assertTrue(parallel().execute(query(), null).isSuccess());
        AtomicInteger pings = new AtomicInteger();
        server.createContext("/slow", exchange -> {
            exchange.getRequestBody().readAllBytes();
            exchange.getResponseHeaders().set("Content-Type", "text/event-stream");
            exchange.sendResponseHeaders(200, 0);
            try (var out = exchange.getResponseBody()) {
                for (int i = 0; i < 30; i++) {
                    out.write(": ping\n\n".getBytes(StandardCharsets.UTF_8));
                    out.flush();
                    pings.incrementAndGet();
                    java.util.concurrent.locks.LockSupport.parkNanos(20_000_000);
                }
            }
        });
        McpHttpClient client = McpHttpClient.fixedEndpoint("test",
            "http://127.0.0.1:" + server.getAddress().getPort() + "/slow");
        long start = System.nanoTime();
        try {
            assertThrows(Exception.class, () -> client.initialize(150));
        } finally {
            client.close();
        }
        long elapsed = (System.nanoTime() - start) / 1_000_000;
        assertTrue(pings.get() > 0);
        assertTrue(elapsed < 500, "elapsed ms: " + elapsed);
    }

    @Test
    void parallelRejectsUnsafeSources() {
        mockMcp();
        for (String url : List.of("https:///missing", "http://bad_host/", "https://user:fake@example.org/",
                "https://example.org:99999/")) {
            response = "{\"structuredContent\":{\"results\":[{\"url\":\"" + url + "\"}]}}";
            assertFalse(parallel().execute(query(), null).isSuccess());
            response = "{\"content\":[{\"type\":\"text\",\"text\":\"URL: " + url + "\"}]}";
            assertFalse(parallel().execute(query(), null).isSuccess());
        }
    }

    @Test
    void parallelBoundsResponses() {
        mockMcp();
        init = "{\"protocolVersion\":\"2025-06-18\",\"extra\":\"" + "x".repeat(200_000) + "\"}";
        response = "{\"structuredContent\":{\"results\":[]}}";
        assertFalse(parallel().execute(query(), null).isSuccess());
        assertEquals(1, requests.size());
        init = "{\"protocolVersion\":\"2025-06-18\"}";
        for (int size : new int[]{200_000, 40_000}) {
            response = "{\"structuredContent\":{\"results\":[{\"url\":\"https://a.example\",\"excerpts\":[\""
                + "x".repeat(size) + "\"]}]}}";
            assertFalse(parallel().execute(query(), null).isSuccess());
        }
    }
}
