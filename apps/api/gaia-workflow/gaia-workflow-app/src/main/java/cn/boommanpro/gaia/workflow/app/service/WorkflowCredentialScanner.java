package cn.boommanpro.gaia.workflow.app.service;

import cn.boommanpro.gaia.workflow.infra.extend.security.CredentialCrypto;
import cn.hutool.json.JSONArray;
import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.function.BiConsumer;
import java.util.regex.Pattern;

/**
 * 工作流凭证扫描/变换器 —— 凭证字段语义的唯一来源（P-01）。
 *
 * <p>消费方（不允许绕过本类自行匹配凭证字段）：</p>
 * <ul>
 *   <li>模板：导出剥离 / 导入阻断 / 另存为模板剥离（2026-12-12 模板中心提案）</li>
 *   <li>落库加密：applyDsl 版本落库 + 会话草稿镜像（2026-12-12 安全基线提案 B，裁决 R1=P1+P2）</li>
 *   <li>读取解密：版本读取出口 / 编辑器 document（保证编辑器所见与既有体验一致——明文）</li>
 *   <li>执行解密兜底：LlmNode 凭证读取（存内密文时按前缀解密，无前缀原样）</li>
 * </ul>
 *
 * <p>输出 Finding 不携带凭证值本身；错误信息与日志不得含值（P-06）。
 * 加解密经 {@link CredentialCrypto}（enc:v1: 前缀，幂等）。</p>
 */
public final class WorkflowCredentialScanner {

    /** 凭证类字段名（inputsValues 键名忽略大小写匹配） */
    private static final Set<String> CREDENTIAL_KEYS = Set.of(
            "apikey", "api_key", "token", "secret", "password", "accesstoken",
            "access_token", "refreshtoken", "refresh_token", "client_secret");

    /** 值形态：OpenAI 风格 key / Bearer 头 / Authorization 头 */
    private static final Pattern SK_KEY = Pattern.compile("^sk-[A-Za-z0-9_-]{8,}$");
    private static final Pattern BEARER = Pattern.compile("^Bearer\\s+[A-Za-z0-9._-]{8,}$");
    private static final Pattern AUTH_HEADER = Pattern.compile("^Authorization\\s*:", Pattern.CASE_INSENSITIVE);

    /** http headersValues 中按头名命中的键（忽略大小写） */
    private static final Set<String> SENSITIVE_HEADERS = Set.of("authorization", "x-api-key", "proxy-authorization");

    private WorkflowCredentialScanner() {
    }

    /** 一处命中：定位到节点与字段路径，不含值本身 */
    public static final class Finding {
        private final String nodeId;
        private final String fieldPath;
        private final String kind;

        Finding(String nodeId, String fieldPath, String kind) {
            this.nodeId = nodeId;
            this.fieldPath = fieldPath;
            this.kind = kind;
        }

        public String getNodeId() {
            return nodeId;
        }

        public String getFieldPath() {
            return fieldPath;
        }

        public String getKind() {
            return kind;
        }

        @Override
        public String toString() {
            return "Finding{node=" + nodeId + ", path=" + fieldPath + ", kind=" + kind + "}";
        }
    }

    /** 命中访问者：holder 为承载字段的对象（inputsValues / headersValues），key 为字段名 */
    private interface CredentialVisitor {
        void onHit(String nodeId, String path, JSONObject holder, String key, String kind);
    }

    // ---------------- 对外动作 ----------------

    /** 扫描完整 DSL；非法 JSON 按无命中处理（调用方另有校验链兜底） */
    public static List<Finding> scan(String workflowDataJson) {
        List<Finding> findings = new ArrayList<>();
        if (workflowDataJson == null || workflowDataJson.isBlank()) {
            return findings;
        }
        try {
            walk(JSONUtil.parseObj(workflowDataJson), (nodeId, path, holder, key, kind) ->
                    findings.add(new Finding(nodeId, path, kind)));
        } catch (Exception ignore) {
            // 非法 JSON 交给校验链报错，扫描器不重复报
        }
        return findings;
    }

    /** 剥离全部命中值（置空），返回剥离处数；doc 原地修改。导出/另存为模板的默认清洗。 */
    public static int strip(JSONObject doc) {
        int[] stripped = {0};
        walk(doc, (nodeId, path, holder, key, kind) -> {
            blank(holder, key);
            stripped[0]++;
        });
        return stripped[0];
    }

    /** 落库加密（幂等，enc:v1: 已加密跳过；空占位不加密）。返回加密处数。 */
    public static int encryptCredentials(JSONObject doc) {
        int[] n = {0};
        walk(doc, (nodeId, path, holder, key, kind) -> {
            Object v = holder.get(key);
            if (v instanceof JSONObject wrapped) {
                String content = wrapped.getStr("content", "");
                if (!content.isEmpty() && !CredentialCrypto.isEncrypted(content)) {
                    wrapped.set("content", CredentialCrypto.encrypt(content));
                    n[0]++;
                }
            } else if (v instanceof String s && !s.isEmpty() && !CredentialCrypto.isEncrypted(s)) {
                holder.set(key, CredentialCrypto.encrypt(s));
                n[0]++;
            }
        });
        return n[0];
    }

    /** DSL 字符串便捷形态：解析→加密→回吐字符串；解析失败原样返回（交由校验链报错） */
    public static String encryptCredentials(String dslJson) {
        if (dslJson == null || dslJson.isBlank()) {
            return dslJson;
        }
        try {
            JSONObject doc = JSONUtil.parseObj(dslJson);
            encryptCredentials(doc);
            return doc.toString();
        } catch (Exception e) {
            return dslJson;
        }
    }

    /** 读取解密（幂等）：enc:v1: 前缀值解密为明文，其余原样。编辑器读取出口用。 */
    public static String decryptCredentials(String dslJson) {
        if (dslJson == null || dslJson.isBlank() || !dslJson.contains(CredentialCrypto.PREFIX)) {
            return dslJson;
        }
        try {
            JSONObject doc = JSONUtil.parseObj(dslJson);
            walk(doc, (nodeId, path, holder, key, kind) -> {
                Object v = holder.get(key);
                if (v instanceof JSONObject wrapped) {
                    String content = wrapped.getStr("content", "");
                    if (CredentialCrypto.isEncrypted(content)) {
                        wrapped.set("content", CredentialCrypto.decrypt(content));
                    }
                } else if (v instanceof String s && CredentialCrypto.isEncrypted(s)) {
                    holder.set(key, CredentialCrypto.decrypt(s));
                }
            });
            return doc.toString();
        } catch (Exception e) {
            // 解密失败不拦读取（明文文档不受影响；密文文档在 LlmNode 执行时再兜底报业务错误）
            return dslJson;
        }
    }

    // ---------------- 命中遍历（唯一凭证字段定义） ----------------

    /**
     * 遍历全部节点：inputsValues（包装值 {type, content} 或裸字符串）与 http headersValues。
     * 容器内子节点与顶层节点同在一个 nodes 数组（与校验器口径一致）。
     *
     * <p>键名命中仅当值非空：剥离后的空占位（apiKey:""）不再命中，
     * 保证「导出剥离 → 再导入」「加密落库 → 再保存」不被自己阻断。</p>
     */
    private static void walk(JSONObject doc, CredentialVisitor visitor) {
        JSONArray nodes = doc.getJSONArray("nodes");
        if (nodes == null) {
            return;
        }
        for (int i = 0; i < nodes.size(); i++) {
            JSONObject node = nodes.getJSONObject(i);
            if (node == null) {
                continue;
            }
            String nodeId = node.getStr("id", "node#" + i);
            JSONObject data = node.getJSONObject("data");
            if (data == null) {
                continue;
            }
            JSONObject inputsValues = data.getJSONObject("inputsValues");
            if (inputsValues != null) {
                for (String key : inputsValues.keySet()) {
                    String lower = key.toLowerCase(Locale.ROOT);
                    Object v = inputsValues.get(key);
                    if (v instanceof JSONObject wrapped) {
                        boolean keyHit = CREDENTIAL_KEYS.contains(lower) && hasNonBlankContent(wrapped);
                        if (keyHit || looksLikeSecretValue(wrapped)) {
                            visitor.onHit(nodeId, "data.inputsValues." + key, inputsValues, key, classify(wrapped.getStr("content", "")));
                        }
                    } else if (v instanceof String s) {
                        boolean keyHit = CREDENTIAL_KEYS.contains(lower) && !s.isBlank();
                        boolean valueHit = SK_KEY.matcher(s.trim()).matches() || BEARER.matcher(s.trim()).matches();
                        if (keyHit || valueHit) {
                            visitor.onHit(nodeId, "data.inputsValues." + key, inputsValues, key,
                                    valueHit ? "credential-value" : "credential-key");
                        }
                    }
                }
            }
            JSONObject headersValues = data.getJSONObject("headersValues");
            if (headersValues != null) {
                for (String key : headersValues.keySet()) {
                    String lower = key.toLowerCase(Locale.ROOT);
                    Object v = headersValues.get(key);
                    boolean headerNameHit = SENSITIVE_HEADERS.contains(lower) && hasNonBlankValue(v);
                    if (v instanceof JSONObject wrapped) {
                        if (headerNameHit || looksLikeSecretValue(wrapped)) {
                            visitor.onHit(nodeId, "data.headersValues." + key, headersValues, key,
                                    classify(wrapped.getStr("content", "")));
                        }
                    } else if (v instanceof String s) {
                        boolean valueHit = SK_KEY.matcher(s.trim()).matches() || BEARER.matcher(s.trim()).matches();
                        if (headerNameHit || valueHit) {
                            visitor.onHit(nodeId, "data.headersValues." + key, headersValues, key,
                                    valueHit ? "credential-value" : "credential-key");
                        }
                    }
                }
            }
        }
    }

    private static void blank(JSONObject holder, String key) {
        Object v = holder.get(key);
        if (v instanceof JSONObject wrapped) {
            wrapped.set("content", "");
        } else {
            holder.set(key, "");
        }
    }

    private static String classify(String content) {
        String t = content == null ? "" : content.trim();
        if (SK_KEY.matcher(t).matches() || BEARER.matcher(t).matches() || AUTH_HEADER.matcher(t).find()) {
            return "credential-value";
        }
        return "credential-key";
    }

    private static boolean looksLikeSecretValue(JSONObject wrapped) {
        return classify(wrapped.getStr("content", "")).equals("credential-value");
    }

    private static boolean hasNonBlankContent(JSONObject wrapped) {
        String content = wrapped.getStr("content", "");
        return !content.isBlank();
    }

    private static boolean hasNonBlankValue(Object v) {
        return v instanceof String s && !s.isBlank();
    }
}
