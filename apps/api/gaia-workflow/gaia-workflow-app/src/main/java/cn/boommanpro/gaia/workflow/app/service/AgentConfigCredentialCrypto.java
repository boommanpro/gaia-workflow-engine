package cn.boommanpro.gaia.workflow.app.service;

import cn.boommanpro.gaia.workflow.infra.extend.security.CredentialCrypto;
import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;

import java.util.Set;

/**
 * agent_config 表凭证字段落库加密（2026-12-12 安全基线提案 B-P1）。
 *
 * <p>覆盖 configKey：{@code llm_config}（旧链路）与 {@code provider_config:openai-compatible}
 * （自研引擎连接配置）——configData JSON 内的 {@code apiKey} 字段密文化存储；
 * 读取侧统一在解析函数处解密（CredentialCrypto 幂等，无前缀原样）。</p>
 */
public final class AgentConfigCredentialCrypto {

    public static final Set<String> CREDENTIAL_CONFIG_KEYS = Set.of(
            AgentModelConfigService.LLM_CONFIG_KEY,
            "provider_config:openai-compatible");

    private AgentConfigCredentialCrypto() {
    }

    public static boolean isCredentialConfigKey(String configKey) {
        return configKey != null && CREDENTIAL_CONFIG_KEYS.contains(configKey);
    }

    /** configData 内 apiKey 加密（幂等）；configData 为空/非 JSON 时原样返回 */
    public static String encryptConfigData(String configKey, String configData) {
        if (!isCredentialConfigKey(configKey) || configData == null || configData.isBlank()) {
            return configData;
        }
        try {
            JSONObject json = JSONUtil.parseObj(configData);
            String apiKey = json.getStr("apiKey", "");
            if (!apiKey.isEmpty() && !CredentialCrypto.isEncrypted(apiKey)) {
                json.set("apiKey", CredentialCrypto.encrypt(apiKey));
                return json.toString();
            }
            return configData;
        } catch (Exception e) {
            // 非 JSON 形态的 configData 交给既有解析路径报错，这里不拦
            return configData;
        }
    }
}
