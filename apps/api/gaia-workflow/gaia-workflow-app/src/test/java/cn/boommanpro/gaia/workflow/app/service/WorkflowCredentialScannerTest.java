package cn.boommanpro.gaia.workflow.app.service;

import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 凭证扫描器正负样本矩阵（2026-12-12 模板中心提案验收 C1）。
 * 关键往返约定：键名命中仅当值非空——剥离后的空占位（apiKey:""）不再命中，
 * 保证「导出剥离 → 再导入」不被自己阻断。
 */
class WorkflowCredentialScannerTest {

    private static String doc(String nodeDataJson) {
        return "{\"nodes\":[{\"id\":\"llm_0\",\"type\":\"llm\",\"data\":" + nodeDataJson + "}],\"edges\":[]}";
    }

    @Test
    void findsPlaintextApiKeyConstant() {
        String d = doc("{\"inputsValues\":{\"apiKey\":{\"type\":\"constant\",\"content\":\"sk-abcdef1234567890\"}}}");
        List<WorkflowCredentialScanner.Finding> findings = WorkflowCredentialScanner.scan(d);
        assertEquals(1, findings.size());
        assertEquals("credential-value", findings.get(0).getKind());
        assertEquals("llm_0", findings.get(0).getNodeId());
        assertEquals("data.inputsValues.apiKey", findings.get(0).getFieldPath());
    }

    @Test
    void emptyPlaceholderKeyIsNotAFinding() {
        // 剥离后的占位（content 空）不算命中：导出→导入往返约定
        String d = doc("{\"inputsValues\":{\"apiKey\":{\"type\":\"constant\",\"content\":\"\"}}}");
        assertTrue(WorkflowCredentialScanner.scan(d).isEmpty());
    }

    @Test
    void findsBearerValueInSensitiveHeader() {
        String d = doc("{\"headersValues\":{\"Authorization\":{\"type\":\"constant\",\"content\":\"Bearer abcdef123456\"}}}");
        List<WorkflowCredentialScanner.Finding> findings = WorkflowCredentialScanner.scan(d);
        assertEquals(1, findings.size());
        assertEquals("data.headersValues.Authorization", findings.get(0).getFieldPath());
    }

    @Test
    void findsSkValueInOrdinaryHeaderName() {
        // 头名普通，但值形态是密钥
        String d = doc("{\"headersValues\":{\"X-Token\":\"sk-zzzz12345678abcd\"}}");
        assertEquals(1, WorkflowCredentialScanner.scan(d).size());
    }

    @Test
    void shortOrNonSecretValuesAreNotFlagged() {
        // sk- 前缀不足 8 位、普通 URL、普通文本都不命中
        String d = doc("{"
                + "\"inputsValues\":{\"note\":{\"type\":\"constant\",\"content\":\"sk-1\"}},"
                + "\"headersValues\":{\"Accept\":\"application/json\"},"
                + "\"api\":{\"method\":\"GET\",\"url\":\"https://example.com/api\"}"
                + "}");
        assertTrue(WorkflowCredentialScanner.scan(d).isEmpty());
    }

    @Test
    void blankJsonAndInvalidJsonAreClean() {
        assertTrue(WorkflowCredentialScanner.scan(null).isEmpty());
        assertTrue(WorkflowCredentialScanner.scan("").isEmpty());
        assertTrue(WorkflowCredentialScanner.scan("not-json{").isEmpty());
    }

    @Test
    void stripBlanksAllHitsAndRescanIsClean() {
        String d = doc("{"
                + "\"inputsValues\":{\"apiKey\":{\"type\":\"constant\",\"content\":\"sk-abcdef1234567890\"}},"
                + "\"headersValues\":{\"Authorization\":\"Bearer abcdef123456\"}"
                + "}");
        JSONObject obj = JSONUtil.parseObj(d);
        int stripped = WorkflowCredentialScanner.strip(obj);
        assertEquals(2, stripped);
        assertTrue(WorkflowCredentialScanner.scan(obj.toString()).isEmpty(), "剥离后再次扫描应无命中");
        // 剥离不破坏结构：字段还在，值为空
        JSONObject parsed = JSONUtil.parseObj(obj.toString());
        assertEquals("", parsed.getJSONArray("nodes").getJSONObject(0)
                .getJSONObject("data").getJSONObject("inputsValues")
                .getJSONObject("apiKey").getStr("content"));
    }

    @Test
    void findingToStringNeverCarriesValue() {
        String d = doc("{\"inputsValues\":{\"apiKey\":{\"type\":\"constant\",\"content\":\"sk-supersecret9999\"}}}");
        List<WorkflowCredentialScanner.Finding> findings = WorkflowCredentialScanner.scan(d);
        assertFalse(findings.isEmpty());
        for (WorkflowCredentialScanner.Finding f : findings) {
            assertFalse(f.toString().contains("sk-supersecret9999"), "Finding 输出不得携带凭证值（P-06）");
        }
    }
}
