package cn.boommanpro.gaia.workflow.app.agent.tool.impl;

import cn.boommanpro.gaia.workflow.app.agent.core.AgentRunContext;
import cn.boommanpro.gaia.workflow.app.agent.core.ExecutionSurface;
import cn.boommanpro.gaia.workflow.app.agent.mcp.McpHttpClient;
import cn.boommanpro.gaia.workflow.app.agent.tool.ToolArgsValidator;
import cn.boommanpro.gaia.workflow.app.agent.tool.ToolExecutor;
import cn.boommanpro.gaia.workflow.app.agent.tool.ToolGroup;
import cn.boommanpro.gaia.workflow.app.agent.tool.ToolResult;
import cn.boommanpro.gaia.workflow.app.service.AgentToolRegistry;
import cn.boommanpro.gaia.workflow.infra.manage.entity.AgentConfig;
import cn.boommanpro.gaia.workflow.infra.manage.service.AgentConfigService;
import cn.hutool.json.JSONArray;
import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.function.BooleanSupplier;
import java.util.function.UnaryOperator;

/**
 * web_search —— 联网搜索（Keenable / Tavily / TinySearch / Parallel MCP）。
 *
 * <p>服务与密钥来源（前端「工具定义 → web_search → 配置」优先）：
 * agent_config 表 {@code tool:web_search} 的 configData.apiKey + configData.provider
 * （缺省 provider = tavily，兼容已保存的旧配置）→ 环境变量 KEENABLE_API_KEY → TAVILY_API_KEY → TINYFISH_API_KEY 兜底。
 * 不复用 harness 内置 WebSearchTool —— 它只读环境变量，无法承接前端配置的密钥。
 * 默认关闭；仅显式选择 Parallel 时免密钥，且不读取或回退到其他服务的密钥。</p>
 */
@Slf4j
@Component
public class WebSearchToolExecutor implements ToolExecutor {

    private static final String CONFIG_KEY = "tool:web_search";
    static final String TAVILY = "tavily";
    static final String KEENABLE = "keenable";
    static final String TINYFISH = "tinyfish";
    static final String PARALLEL = "parallel";
    private static final int MAX_PARALLEL_BYTES = 32 * 1024;
    static final String PARALLEL_API = "https://mcp.parallel.ai/mcp?tools=web_search";
    private static final String TAVILY_API = "https://api.tavily.com/search";
    private static final String KEENABLE_API = "https://api.keenable.ai/v1/search";
    private static final String TINYFISH_API = "https://api.search.tinyfish.ai/";
    /** TinySearch 查询上限 2000 字符 */
    private static final int TINYFISH_MAX_QUERY_LENGTH = 2_000;
    private static final int KEENABLE_SNIPPET_MAX_LENGTH = 1_000;
    private static final long TIMEOUT_MS = 30_000;

    private final AgentConfigService configService;
    private final UnaryOperator<String> env;
    private final String tavilyApi;
    private final String keenableApi;
    private final String tinyfishApi;
    private final String parallelApi;
    private final BooleanSupplier searchEnabled;

    @Autowired
    public WebSearchToolExecutor(AgentConfigService configService, AgentToolRegistry registry) {
        this(configService, System::getenv, TAVILY_API, KEENABLE_API, TINYFISH_API, PARALLEL_API,
            () -> registry.getToolDefinitions().stream().anyMatch(d -> "web_search".equals(d.getToolName())));
    }

    /** 测试入口：注入环境变量读取、服务地址与工具开关 */
    WebSearchToolExecutor(AgentConfigService configService, UnaryOperator<String> env,
                          String tavilyApi, String keenableApi, String tinyfishApi,
                          String parallelApi, BooleanSupplier searchEnabled) {
        this.parallelApi = parallelApi;
        this.searchEnabled = searchEnabled;
        this.configService = configService;
        this.env = env;
        this.tavilyApi = tavilyApi;
        this.keenableApi = keenableApi;
        this.tinyfishApi = tinyfishApi;
    }

    /** 生效的搜索服务与密钥 */
    record Credential(String provider, String apiKey) {
        boolean keenable() {
            return KEENABLE.equals(provider);
        }

        boolean tinyfish() {
            return TINYFISH.equals(provider);
        }

        String label() {
            if (PARALLEL.equals(provider)) return "Parallel";
            if (keenable()) return "Keenable";
            return tinyfish() ? "TinySearch" : "Tavily";
        }
    }

    @Override
    public String name() {
        return "web_search";
    }

    @Override
    public ToolGroup group() {
        return ToolGroup.COMMON;
    }

    @Override
    public ExecutionSurface surface() {
        return ExecutionSurface.BACKEND_ONLY;
    }

    @Override
    public String description() {
        return "联网搜索：关键词 → 标题+摘要+链接（在 Agent 配置中心 · 工具定义页选择服务）";
    }

    @Override
    public boolean concurrencySafe() {
        return true;
    }

    /** 服务与密钥解析：DB 配置优先（改完即生效），环境变量兜底（部署态注入） */
    Credential resolveCredential() {
        try {
            AgentConfig cfg = configService.getOne(new QueryWrapper<AgentConfig>()
                .eq("config_key", CONFIG_KEY).last("LIMIT 1"));
            if (cfg != null && cfg.getConfigData() != null) {
                JSONObject data = JSONUtil.parseObj(cfg.getConfigData());
                String saved = data.getStr("provider");
                if (PARALLEL.equals(saved)) return new Credential(PARALLEL, null);
                String key = data.getStr("apiKey");
                if (key != null && !key.isBlank()) {
                    String provider = KEENABLE.equalsIgnoreCase(saved) ? KEENABLE
                        : TINYFISH.equalsIgnoreCase(saved) ? TINYFISH : TAVILY;
                    return new Credential(provider, key.trim());
                }
            }
        } catch (Exception e) {
            log.warn("[web_search] 读取密钥配置失败，回退环境变量：{}", e.getMessage());
        }
        String keenableKey = env.apply("KEENABLE_API_KEY");
        if (keenableKey != null && !keenableKey.isBlank()) return new Credential(KEENABLE, keenableKey.trim());
        String tavilyKey = env.apply("TAVILY_API_KEY");
        if (tavilyKey != null && !tavilyKey.isBlank()) return new Credential(TAVILY, tavilyKey.trim());
        String tinyfishKey = env.apply("TINYFISH_API_KEY");
        if (tinyfishKey != null && !tinyfishKey.isBlank()) return new Credential(TINYFISH, tinyfishKey.trim());
        return null;
    }

    @Override
    public ToolResult execute(JSONObject args, AgentRunContext context) {
        if (args == null || !(args.get("query") instanceof String query) || query.isBlank()) {
            return ToolResult.invalidArgs(java.util.List.of(
                new ToolArgsValidator.Violation("query", "query is required", "请输入搜索关键词")), "query is required");
        }
        Credential credential = resolveCredential();
        if (credential == null) {
            return ToolResult.fail(
                new JSONObject().set("error", "KEENABLE_API_KEY, TAVILY_API_KEY or TINYFISH_API_KEY is not set").toString(),
                "请在 Agent 配置中心 · 工具定义 → web_search → 配置 中选择免密钥服务或填写搜索密钥，并启用该工具");
        }
        Integer maxResults = args.getInt("max_results");
        if (maxResults == null) maxResults = args.getInt("maxResults");
        if (maxResults == null || maxResults <= 0 || maxResults > 10) maxResults = 5;

        if (PARALLEL.equals(credential.provider())) {
            if (!searchEnabled.getAsBoolean()) return ToolResult.rejected("web_search 未开启");
            return searchParallel(query.strip(), maxResults);
        }
        if (credential.tinyfish() && query.strip().length() > TINYFISH_MAX_QUERY_LENGTH) {
            return ToolResult.fail(
                new JSONObject().set("error", "query exceeds " + TINYFISH_MAX_QUERY_LENGTH + " characters").toString(),
                "TinySearch 查询最长 " + TINYFISH_MAX_QUERY_LENGTH + " 字符，请缩短关键词");
        }

        try {
            if (credential.tinyfish()) {
                return searchTinyfish(credential, query.strip(), maxResults);
            }
            JSONObject body = new JSONObject()
                .set("query", query.strip())
                .set("max_results", maxResults);
            if (credential.keenable()) {
                body.set("mode", "realtime")
                    .set("snippet_max_length", KEENABLE_SNIPPET_MAX_LENGTH)
                    .set("disable_cards", true);
            }
            String api = credential.keenable() ? keenableApi : tavilyApi;
            HttpURLConnection conn = (HttpURLConnection) new URL(api).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(10_000);
            conn.setReadTimeout((int) TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            if (credential.keenable()) {
                conn.setRequestProperty("X-API-Key", credential.apiKey());
            } else {
                conn.setRequestProperty("Authorization", "Bearer " + credential.apiKey());
            }
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.toString().getBytes(StandardCharsets.UTF_8));
            }
            int code = conn.getResponseCode();
            String respBody = readAll(conn, code >= 400);
            conn.disconnect();
            if (code != 200) {
                return httpFailure(credential, code, respBody);
            }
            JSONArray results = JSONUtil.parseObj(respBody).getJSONArray("results");
            if (results == null && credential.keenable()) {
                return ToolResult.fail(
                    new JSONObject().set("error", "keenable response has no results").toString(),
                    "搜索服务返回了无法识别的响应");
            }
            String contentField = credential.keenable() ? "snippet" : "content";
            return formatResults(results, contentField, Integer.MAX_VALUE);
        } catch (Exception e) {
            log.warn("[web_search] 调用失败：{}", e.getMessage());
            return ToolResult.fail(
                new JSONObject().set("error", e.getMessage()).toString(),
                "搜索请求失败：" + e.getMessage());
        }
    }

    private ToolResult searchParallel(String query, int limit) {
        McpHttpClient client = McpHttpClient.fixedEndpoint(PARALLEL, parallelApi);
        try {
            client.initialize(TIMEOUT_MS);
            JSONObject result = client.callTool("web_search", new JSONObject()
                .set("objective", query).set("search_queries", new JSONArray().put(query)), TIMEOUT_MS);
            if (result != null && !result.getBool("isError", false)) {
                String text = parallelResults(result, limit);
                String payload = new JSONObject().set("results", text).toString();
                if (!text.isBlank() && payload.getBytes(StandardCharsets.UTF_8).length <= MAX_PARALLEL_BYTES) {
                    return ToolResult.ok(payload);
                }
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (Exception ignored) {
            // 不回显服务端错误正文，不向其他服务重发搜索词。
        } finally {
            client.close();
        }
        return ToolResult.fail("{\"error\":\"parallel search failed\"}", "Parallel 搜索失败，请稍后重试");
    }

    private static final java.util.regex.Pattern SOURCE_URL =
        java.util.regex.Pattern.compile("(?i)https?://[^\\s<>]+");

    private static boolean validSource(String url) {
        try {
            URI uri = URI.create(url);
            return ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))
                && uri.getHost() != null && uri.getRawUserInfo() == null
                && !uri.getRawAuthority().endsWith(":") && uri.getPort() != 0 && uri.getPort() <= 65535;
        } catch (IllegalArgumentException invalid) {
            return false;
        }
    }

    /** MCP 可返回结构化结果，也可将多条带来源的搜索结果放在同一文本块。 */
    private static String parallelResults(JSONObject result, int limit) {
        JSONObject structured = result.getJSONObject("structuredContent");
        JSONArray content = result.getJSONArray("content");
        if (structured == null && content != null && content.size() == 1) {
            String text = content.getJSONObject(0).getStr("text", "").strip();
            if (text.startsWith("{")) structured = JSONUtil.parseObj(text);
        }
        StringBuilder out = new StringBuilder();
        int count = 0;
        if (structured != null && structured.get("results") instanceof JSONArray results) {
            if (results.isEmpty()) return "No results.";
            for (Object item : results) {
                if (!(item instanceof JSONObject row)) continue;
                String url = row.getStr("url", "");
                if (!validSource(url)) continue;
                out.append(row.getStr("title", "")).append('\n');
                if (row.get("excerpts") instanceof JSONArray excerpts) {
                    for (Object excerpt : excerpts) out.append(excerpt).append('\n');
                }
                out.append(url).append("\n\n");
                if (++count == limit) break;
            }
        } else if (content != null) {
            blocks: for (Object item : content) {
                if (!(item instanceof JSONObject block) || !"text".equals(block.getStr("type"))) continue;
                for (String entry : block.getStr("text", "").split("(?m)(?=^#{1,3} |^Title: )")) {
                    var urls = SOURCE_URL.matcher(entry);
                    int before = count;
                    while (urls.find()) {
                        if (count == limit) {
                            entry = entry.substring(0, urls.start());
                            break;
                        }
                        count++;
                    }
                    if (before == count) continue;
                    out.append(entry.strip()).append("\n\n");
                    if (count == limit) break blocks;
                }
            }
        }
        if (out.length() > MAX_PARALLEL_BYTES) return "";
        String text = out.toString().strip();
        var links = SOURCE_URL.matcher(text);
        while (links.find()) {
            String link = links.group();
            if (links.start() > 0 && text.charAt(links.start() - 1) == '(' && link.endsWith(")")) {
                link = link.substring(0, link.length() - 1);
            }
            if (!validSource(link)) return "";
        }
        return text;
    }

    /** TinySearch：GET + X-API-Key，单页最多 10 条，摘要字段为 snippet */
    private ToolResult searchTinyfish(Credential credential, String query, int maxResults) throws Exception {
        String url = tinyfishApi + "?query=" + URLEncoder.encode(query, StandardCharsets.UTF_8);
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setRequestMethod("GET");
        conn.setInstanceFollowRedirects(false);
        conn.setConnectTimeout(10_000);
        conn.setReadTimeout((int) TIMEOUT_MS);
        conn.setRequestProperty("Accept", "application/json");
        conn.setRequestProperty("X-API-Key", credential.apiKey());
        conn.setRequestProperty("X-TF-Client-Name", "gaia-workflow-engine");
        int code = conn.getResponseCode();
        String respBody = readAll(conn, code >= 400);
        conn.disconnect();
        if (code != 200) {
            return httpFailure(credential, code, respBody);
        }
        JSONArray results = JSONUtil.parseObj(respBody).getJSONArray("results");
        if (results == null) {
            return ToolResult.fail(
                new JSONObject().set("error", "tinyfish response has no results").toString(),
                "搜索服务返回了无法识别的响应");
        }
        return formatResults(results, "snippet", maxResults);
    }

    private ToolResult httpFailure(Credential credential, int code, String respBody) {
        log.warn("[web_search] {} HTTP {}: {}", credential.label(), code, respBody.substring(0, Math.min(200, respBody.length())));
        return ToolResult.fail(
            new JSONObject().set("error", credential.provider() + " http " + code).toString(),
            "搜索服务返回 HTTP " + code + "（密钥无效或额度不足，请检查配置）");
    }

    /** 标题 + 摘要 + 链接；跳过非对象条目，最多 limit 条 */
    private static ToolResult formatResults(JSONArray results, String contentField, int limit) {
        StringBuilder sb = new StringBuilder();
        int count = 0;
        if (results != null) {
            for (Object o : results) {
                if (count >= limit) break;
                if (!(o instanceof JSONObject r)) continue;
                count++;
                sb.append(r.getStr("title", "")).append('\n')
                  .append(r.getStr(contentField, "")).append('\n')
                  .append(r.getStr("url", "")).append("\n\n");
            }
        }
        if (sb.length() == 0) sb.append("No results.");
        return ToolResult.ok(new JSONObject().set("results", sb.toString().trim()).toString());
    }

    private String readAll(HttpURLConnection conn, boolean error) {
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(
            error ? conn.getErrorStream() : conn.getInputStream(), StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) sb.append(line);
            return sb.toString();
        } catch (Exception e) {
            return "";
        }
    }
}
