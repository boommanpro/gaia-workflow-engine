package cn.boommanpro.gaia.workflow.app.agent.tool.impl;

import cn.boommanpro.gaia.workflow.app.agent.core.AgentRunContext;
import cn.boommanpro.gaia.workflow.app.agent.core.ExecutionSurface;
import cn.boommanpro.gaia.workflow.app.agent.tool.ToolExecutor;
import cn.boommanpro.gaia.workflow.app.agent.tool.ToolGroup;
import cn.boommanpro.gaia.workflow.app.agent.tool.ToolResult;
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
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.function.UnaryOperator;

/**
 * web_search —— 联网搜索（Keenable / Tavily / TinySearch）。
 *
 * <p>服务与密钥来源（前端「工具定义 → web_search → 配置」优先）：
 * agent_config 表 {@code tool:web_search} 的 configData.apiKey + configData.provider
 * （缺省 provider = tavily，兼容已保存的旧配置）→ 环境变量 KEENABLE_API_KEY → TAVILY_API_KEY → TINYFISH_API_KEY 兜底。
 * 不复用 harness 内置 WebSearchTool —— 它只读环境变量，无法承接前端配置的密钥。
 * 默认关闭（工具定义 seed 以 disabled 落库），配好密钥后自行开启。</p>
 */
@Slf4j
@Component
public class WebSearchToolExecutor implements ToolExecutor {

    private static final String CONFIG_KEY = "tool:web_search";
    static final String TAVILY = "tavily";
    static final String KEENABLE = "keenable";
    static final String TINYFISH = "tinyfish";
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

    @Autowired
    public WebSearchToolExecutor(AgentConfigService configService) {
        this(configService, System::getenv, TAVILY_API, KEENABLE_API, TINYFISH_API);
    }

    /** 测试入口：注入环境变量读取与服务地址 */
    WebSearchToolExecutor(AgentConfigService configService, UnaryOperator<String> env,
                          String tavilyApi, String keenableApi) {
        this(configService, env, tavilyApi, keenableApi, TINYFISH_API);
    }

    /** 测试入口：额外注入 TinySearch 地址 */
    WebSearchToolExecutor(AgentConfigService configService, UnaryOperator<String> env,
                          String tavilyApi, String keenableApi, String tinyfishApi) {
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
        return "联网搜索：关键词 → 标题+摘要+链接（密钥在 Agent 配置中心 · 工具定义页配置）";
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
                String key = data.getStr("apiKey");
                if (key != null && !key.isBlank()) {
                    String saved = data.getStr("provider");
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
        String query = args.getStr("query");
        if (query == null || query.isBlank()) {
            return ToolResult.invalidArgs(null, "query is required");
        }
        Credential credential = resolveCredential();
        if (credential == null) {
            return ToolResult.fail(
                new JSONObject().set("error", "KEENABLE_API_KEY, TAVILY_API_KEY or TINYFISH_API_KEY is not set").toString(),
                "未配置搜索密钥（Keenable、Tavily 或 TinySearch）：请在 Agent 配置中心 · 工具定义 → web_search → 配置 里填写 API Key 并启用该工具");
        }
        Integer maxResults = args.getInt("max_results");
        if (maxResults == null) maxResults = args.getInt("maxResults");
        if (maxResults == null || maxResults <= 0 || maxResults > 10) maxResults = 5;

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
                log.warn("[web_search] {} HTTP {}: {}", credential.label(), code, respBody.substring(0, Math.min(200, respBody.length())));
                return ToolResult.fail(
                    new JSONObject().set("error", credential.provider() + " http " + code).toString(),
                    "搜索服务返回 HTTP " + code + "（密钥无效或额度不足，请检查配置）");
            }
            JSONArray results = JSONUtil.parseObj(respBody).getJSONArray("results");
            if (results == null && credential.keenable()) {
                return ToolResult.fail(
                    new JSONObject().set("error", "keenable response has no results").toString(),
                    "搜索服务返回了无法识别的响应");
            }
            String contentField = credential.keenable() ? "snippet" : "content";
            StringBuilder sb = new StringBuilder();
            if (results == null || results.isEmpty()) {
                sb.append("No results.");
            } else {
                for (Object o : results) {
                    JSONObject r = (JSONObject) o;
                    sb.append(r.getStr("title", "")).append('\n')
                      .append(r.getStr(contentField, "")).append('\n')
                      .append(r.getStr("url", "")).append("\n\n");
                }
            }
            return ToolResult.ok(new JSONObject().set("results", sb.toString().trim()).toString());
        } catch (Exception e) {
            log.warn("[web_search] 调用失败：{}", e.getMessage());
            return ToolResult.fail(
                new JSONObject().set("error", e.getMessage()).toString(),
                "搜索请求失败：" + e.getMessage());
        }
    }

    /** TinySearch：GET + X-API-Key，单页最多 10 条，摘要字段为 snippet */
    private ToolResult searchTinyfish(Credential credential, String query, int maxResults) throws Exception {
        String url = tinyfishApi + "?query=" + URLEncoder.encode(query, StandardCharsets.UTF_8);
        HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(10_000);
        conn.setReadTimeout((int) TIMEOUT_MS);
        conn.setRequestProperty("Accept", "application/json");
        conn.setRequestProperty("X-API-Key", credential.apiKey());
        conn.setRequestProperty("X-TF-Client-Name", "gaia-workflow-engine");
        int code = conn.getResponseCode();
        String respBody = readAll(conn, code >= 400);
        conn.disconnect();
        if (code != 200) {
            log.warn("[web_search] {} HTTP {}: {}", credential.label(), code, respBody.substring(0, Math.min(200, respBody.length())));
            return ToolResult.fail(
                new JSONObject().set("error", credential.provider() + " http " + code).toString(),
                "搜索服务返回 HTTP " + code + "（密钥无效或额度不足，请检查配置）");
        }
        JSONArray results = JSONUtil.parseObj(respBody).getJSONArray("results");
        if (results == null) {
            return ToolResult.fail(
                new JSONObject().set("error", "tinyfish response has no results").toString(),
                "搜索服务返回了无法识别的响应");
        }
        StringBuilder sb = new StringBuilder();
        int count = 0;
        for (Object o : results) {
            if (count++ >= maxResults) break;
            JSONObject r = (JSONObject) o;
            sb.append(r.getStr("title", "")).append('\n')
              .append(r.getStr("snippet", "")).append('\n')
              .append(r.getStr("url", "")).append("\n\n");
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
