package cn.boommanpro.gaia.workflow.app.service;

import cn.boommanpro.gaia.workflow.infra.extend.security.CredentialCrypto;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 凭证静态加密闭环（2026-12-12 安全基线提案 B，裁决 R1=P1+P2）：
 * 加密幂等 / 往返 / 篡改可读报错 / DSL 落库加密 + 读取解密 + 执行侧解密（parseValue 同源）。
 * 密钥经 gaia.secret.file 系统属性隔离到临时目录，不污染工作目录。
 */
class CredentialCryptoIntegrationTest {

    private static Path keyFile;

    @BeforeAll
    static void setUpKey() throws Exception {
        keyFile = Files.createTempFile("gaia-test-secret", ".key");
        Files.writeString(keyFile, "test-only-key-material-0123456789abcdef");
        System.setProperty("gaia.secret.file", keyFile.toString());
        CredentialCrypto.resetKeyCacheForTest();
    }

    @AfterAll
    static void tearDown() {
        System.clearProperty("gaia.secret.file");
        CredentialCrypto.resetKeyCacheForTest();
    }

    private static final String DSL = "{\"nodes\":["
            + "{\"id\":\"llm_0\",\"type\":\"llm\",\"data\":{\"title\":\"LLM\",\"inputsValues\":{"
            + "\"modelName\":{\"type\":\"constant\",\"content\":\"deepseek-v4-pro\"},"
            + "\"apiKey\":{\"type\":\"constant\",\"content\":\"sk-supersecret999999\"},"
            + "\"prompt\":{\"type\":\"template\",\"content\":\"总结\"}},"
            + "\"headersValues\":{\"Authorization\":\"Bearer abcdef12345678\"}"
            + "}},"
            + "{\"id\":\"http_0\",\"type\":\"http\",\"data\":{\"title\":\"HTTP\","
            + "\"headersValues\":{\"Accept\":\"application/json\"}}}"
            + "],\"edges\":[]}";

    @Test
    void encryptIsIdempotentAndPrefixMarked() {
        String once = CredentialCrypto.encrypt("sk-supersecret999999");
        assertTrue(CredentialCrypto.isEncrypted(once));
        assertEquals(once, CredentialCrypto.encrypt(once), "已加密值再加密必须原样返回（幂等）");
        assertEquals("sk-supersecret999999", CredentialCrypto.decrypt(once));
        assertNotEquals("sk-supersecret999999", once);
    }

    @Test
    void blankAndNullPassThrough() {
        assertEquals("", CredentialCrypto.encrypt(""));
        assertEquals(null, CredentialCrypto.encrypt(null));
        assertEquals("plain-value", CredentialCrypto.decrypt("plain-value"));
        assertFalse(CredentialCrypto.isEncrypted("plain-value"));
    }

    @Test
    void tamperedCiphertextFailsWithReadableError() {
        String enc = CredentialCrypto.encrypt("sk-supersecret999999");
        String tampered = enc.substring(0, enc.length() - 4) + "AAAA";
        IllegalStateException e = assertThrows(IllegalStateException.class,
                () -> CredentialCrypto.decrypt(tampered));
        assertTrue(e.getMessage().contains("重新录入"), "错误必须可读并指引重录");
    }

    @Test
    void dslEncryptStoreRoundTripKeepsEditorExperience() {
        // 1) 落库加密：明文 DSL → 密文 DSL
        String stored = WorkflowCredentialScanner.encryptCredentials(DSL);
        assertTrue(stored.contains(CredentialCrypto.PREFIX));
        assertFalse(stored.contains("sk-supersecret999999"), "存储态不得含明文凭证");
        assertFalse(stored.contains("Bearer abcdef12345678"));

        // 2) 幂等：编辑器回传密文占位再次落库 → 单层密文不变
        String storedAgain = WorkflowCredentialScanner.encryptCredentials(stored);
        assertEquals(stored, storedAgain);

        // 3) 读取出口解密：编辑器所见与既有体验一致（明文）
        String loaded = WorkflowCredentialScanner.decryptCredentials(stored);
        assertTrue(loaded.contains("sk-supersecret999999"));
        assertTrue(loaded.contains("Bearer abcdef12345678"));
        assertEquals(cn.hutool.json.JSONUtil.parseObj(DSL), cn.hutool.json.JSONUtil.parseObj(loaded),
                "解密应完整还原原文（键序不敏感比较）");
    }

    @Test
    void plainDslPassesThroughUnchanged() {
        // 存量明文（旧数据/无凭证文档）双向零变化
        String noCredential = "{\"nodes\":[],\"edges\":[]}";
        assertEquals(cn.hutool.json.JSONUtil.parseObj(noCredential),
                cn.hutool.json.JSONUtil.parseObj(WorkflowCredentialScanner.encryptCredentials(noCredential)));
        assertEquals(cn.hutool.json.JSONUtil.parseObj(noCredential),
                cn.hutool.json.JSONUtil.parseObj(WorkflowCredentialScanner.decryptCredentials(noCredential)));
    }

    @Test
    void applyServiceStoresCiphertextAndDiffsOnPlaintext() {
        var versionService = Mockito.mock(cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowVersionService.class);
        var workflowService = Mockito.mock(cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowService.class);
        var modelConfigService = Mockito.mock(AgentModelConfigService.class);
        var diffService = Mockito.mock(WorkflowDiffService.class);
        var service = new WorkflowDslApplyService(versionService, workflowService, modelConfigService, diffService);

        Mockito.when(workflowService.getOne(Mockito.any())).thenReturn(null);
        Mockito.when(diffService.diff(Mockito.any(), Mockito.any()))
                .thenReturn(new cn.hutool.json.JSONObject());
        Mockito.when(diffService.isEmpty(Mockito.any())).thenReturn(true);
        Mockito.when(versionService.list(Mockito.any())).thenReturn(java.util.List.of());

        var options = new WorkflowDslApplyService.ApplyOptions();
        options.setCreateIfMissing(true);
        options.setWorkflowName("加密闭环");
        // 含凭证的合法 DSL（start→end 引用 + llm 凭证齐备，过完整校验链）
        String dsl = "{\"nodes\":["
                + "{\"id\":\"start_0\",\"type\":\"start\",\"meta\":{\"position\":{\"x\":180,\"y\":200}},"
                + "\"data\":{\"title\":\"Start\",\"outputs\":{\"type\":\"object\",\"properties\":{\"q\":{\"type\":\"string\"}}}}},"
                + "{\"id\":\"llm_0\",\"type\":\"llm\",\"meta\":{\"position\":{\"x\":460,\"y\":200}},"
                + "\"data\":{\"title\":\"LLM\",\"inputsValues\":{"
                + "\"modelName\":{\"type\":\"constant\",\"content\":\"m1\"},"
                + "\"apiHost\":{\"type\":\"constant\",\"content\":\"https://api.example-llm.cn/v1\"},"
                + "\"apiKey\":{\"type\":\"constant\",\"content\":\"sk-livekey9876543210\"},"
                + "\"prompt\":{\"type\":\"template\",\"content\":\"回答 {{ start_0.q }}\"}},"
                + "\"outputs\":{\"type\":\"object\",\"properties\":{\"result\":{\"type\":\"string\"}}}}},"
                + "{\"id\":\"end_0\",\"type\":\"end\",\"meta\":{\"position\":{\"x\":740,\"y\":200}},"
                + "\"data\":{\"title\":\"End\",\"inputsValues\":{\"result\":{\"type\":\"ref\",\"content\":[\"llm_0\",\"result\"]}},"
                + "\"inputs\":{\"type\":\"object\",\"properties\":{\"result\":{\"type\":\"string\"}}}}}"
                + "],\"edges\":[{\"sourceNodeID\":\"start_0\",\"targetNodeID\":\"llm_0\"},"
                + "{\"sourceNodeID\":\"llm_0\",\"targetNodeID\":\"end_0\"}]}";

        var result = service.apply("wf_crypto_e2e", dsl, options);
        assertTrue(result.isSuccess(), "落库应成功: " + result.getError());

        var captor = org.mockito.ArgumentCaptor.forClass(
                cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflowVersion.class);
        Mockito.verify(versionService).save(captor.capture());
        String storedData = captor.getValue().getWorkflowData();
        assertTrue(storedData.contains(CredentialCrypto.PREFIX), "版本正文应为密文存储");
        assertFalse(storedData.contains("sk-livekey9876543210"), "存储态不得含明文凭证");
        // 读取出口解密还原明文（编辑器体验不变）
        String loaded = WorkflowCredentialScanner.decryptCredentials(storedData);
        assertTrue(loaded.contains("sk-livekey9876543210"));
        // 执行侧同源解密（LlmNode parseValue 读到密文 → CredentialCrypto.decrypt）
        assertEquals("sk-livekey9876543210",
                CredentialCrypto.decrypt(extractEncryptedValue(storedData)));
    }

    /** 从存储态 DSL 里取 llm.apiKey 的密文值（模拟 LlmNode 读到的东西） */
    private static String extractEncryptedValue(String storedData) {
        try {
            var doc = new cn.hutool.json.JSONObject(storedData);
            var nodes = doc.getJSONArray("nodes");
            for (Object o : nodes) {
                var node = (cn.hutool.json.JSONObject) o;
                if ("llm".equals(node.getStr("type"))) {
                    return node.getJSONObject("data").getJSONObject("inputsValues")
                            .getJSONObject("apiKey").getStr("content");
                }
            }
        } catch (Exception ignore) {
        }
        return null;
    }
}
