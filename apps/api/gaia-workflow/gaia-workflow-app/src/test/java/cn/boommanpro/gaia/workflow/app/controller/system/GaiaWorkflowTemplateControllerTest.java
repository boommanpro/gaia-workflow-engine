package cn.boommanpro.gaia.workflow.app.controller.system;

import cn.boommanpro.gaia.workflow.app.service.BuiltinTemplateCatalog;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflow;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflowTemplate;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflowVersion;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowService;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowTemplateAppService;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowVersionService;
import cn.hutool.json.JSONUtil;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;
import org.springframework.http.ResponseEntity;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 模板中心端点验收（2026-12-12 提案 D1/D2）：
 * 导出剥离、导入四路径（合法/JSON 非法/DSL 非法/凭证阻断）、另存为模板。
 */
class GaiaWorkflowTemplateControllerTest {

    private GaiaWorkflowTemplateAppService templateAppService;
    private GaiaWorkflowService workflowService;
    private GaiaWorkflowVersionService versionService;
    private GaiaWorkflowTemplateController controller;

    @BeforeEach
    void setUp() {
        templateAppService = mock(GaiaWorkflowTemplateAppService.class);
        workflowService = mock(GaiaWorkflowService.class);
        versionService = mock(GaiaWorkflowVersionService.class);
        controller = new GaiaWorkflowTemplateController(
                templateAppService, new BuiltinTemplateCatalog(), workflowService, versionService);
    }

    /** 合法 DSL（nodes+edges，end 引用 llm 输出——与校验链对 end 的要求一致） */
    private static final String CLEAN_DSL_JSON = "{"
            + "\"nodes\":["
            + "{\"id\":\"start_0\",\"type\":\"start\",\"meta\":{\"position\":{\"x\":180,\"y\":200}},"
            + "\"data\":{\"title\":\"Start\",\"outputs\":{\"type\":\"object\",\"properties\":{\"q\":{\"type\":\"string\"}}}}},"
            + "{\"id\":\"llm_0\",\"type\":\"llm\",\"meta\":{\"position\":{\"x\":460,\"y\":200}},"
            + "\"data\":{\"title\":\"LLM\",\"outputMode\":\"text\",\"inputsValues\":{"
            + "\"temperature\":{\"type\":\"constant\",\"content\":0.7},"
            + "\"prompt\":{\"type\":\"template\",\"content\":\"总结\"}},"
            + "\"outputs\":{\"type\":\"object\",\"properties\":{\"result\":{\"type\":\"string\"}}}}},"
            + "{\"id\":\"end_0\",\"type\":\"end\",\"meta\":{\"position\":{\"x\":740,\"y\":200}},"
            + "\"data\":{\"title\":\"End\",\"inputsValues\":{\"result\":{\"type\":\"ref\",\"content\":[\"llm_0\",\"result\"]}},"
            + "\"inputs\":{\"type\":\"object\",\"properties\":{\"result\":{\"type\":\"string\"}}}}}"
            + "],\"edges\":["
            + "{\"sourceNodeID\":\"start_0\",\"targetNodeID\":\"llm_0\"},"
            + "{\"sourceNodeID\":\"llm_0\",\"targetNodeID\":\"end_0\"}]}";

    /** 完整模板文档（分享/导入形态） */
    private static String fullTemplate(String dsl) {
        return "{\"templateCode\":\"shared-flow\",\"templateName\":\"共享流程\","
                + "\"templateDesc\":\"演示\",\"category\":\"办公\","
                + "\"templateData\":" + dsl + "}";
    }

    private static String templateWithCredential() {
        // 在 CLEAN DSL 基础上给 llm 节点加明文 apiKey（仅 DSL 部分，与版本/模板存储形态一致）
        var doc = JSONUtil.parseObj(CLEAN_DSL_JSON);
        doc.getJSONArray("nodes").getJSONObject(1)
                .getJSONObject("data").getJSONObject("inputsValues")
                .set("apiKey", JSONUtil.parseObj("{\"type\":\"constant\",\"content\":\"sk-abcdef1234567890\"}"));
        return doc.toString();
    }

    // ---------------- 导入 ----------------

    /** save 桩：回填 id（真实 MyBatis-Plus 落库后自动回填，单测需模拟），避免响应 Map.of NPE */
    private void stubSave() {
        when(templateAppService.save(any())).thenAnswer(inv -> {
            inv.getArgument(0, GaiaWorkflowTemplate.class).setId(123L);
            return true;
        });
    }

    @Test
    void importValidJsonSavesAsImported() {
        when(templateAppService.count(any())).thenReturn(0L);
        stubSave();

        ResponseEntity<?> resp = controller.importTemplate(
                Map.of("source", "json", "json", fullTemplate(CLEAN_DSL_JSON)));

        assertEquals(200, resp.getStatusCode().value());
        @SuppressWarnings("unchecked")
        Map<String, Object> body = (Map<String, Object>) resp.getBody();
        assertEquals(Boolean.TRUE, body.get("success"));

        ArgumentCaptor<GaiaWorkflowTemplate> captor = ArgumentCaptor.forClass(GaiaWorkflowTemplate.class);
        org.mockito.Mockito.verify(templateAppService).save(captor.capture());
        assertEquals("imported", captor.getValue().getSource());
        assertEquals("shared-flow", captor.getValue().getTemplateCode());
    }

    @Test
    void importRejectsMalformedJson() {
        ResponseEntity<?> resp = controller.importTemplate(
                Map.of("source", "json", "json", "not-json{"));
        assertEquals(400, resp.getStatusCode().value());
        assertEquals("INVALID_JSON", errorOf(resp));
    }

    @Test
    void importRejectsInvalidDsl() {
        ResponseEntity<?> resp = controller.importTemplate(Map.of(
                "source", "json",
                "json", "{\"templateCode\":\"x\",\"templateName\":\"x\",\"templateData\":{\"nodes\":[],\"edges\":[]}}"));
        assertEquals(400, resp.getStatusCode().value());
        assertEquals("INVALID_DSL", errorOf(resp));
    }

    @Test
    void importBlocksOnCredentialHit() {
        ResponseEntity<?> resp = controller.importTemplate(
                Map.of("source", "json", "json", fullTemplate(templateWithCredential())));
        assertEquals(422, resp.getStatusCode().value());
        @SuppressWarnings("unchecked")
        Map<String, Object> body = (Map<String, Object>) resp.getBody();
        assertEquals("CREDENTIAL_HIT", body.get("error"));
        // 错误信息不得携带凭证值（P-06）
        assertFalse(String.valueOf(body).contains("sk-abcdef1234567890"));
        org.mockito.Mockito.verify(templateAppService, org.mockito.Mockito.never()).save(any());
    }

    @Test
    void importFromUrlRequiresHttpScheme() {
        ResponseEntity<?> resp = controller.importTemplate(
                Map.of("source", "url", "url", "ftp://example.com/t.json"));
        assertEquals(400, resp.getStatusCode().value());
        assertEquals("INVALID_URL", errorOf(resp));
    }

    // ---------------- 导出 ----------------

    @Test
    void exportStripsCredentialsByDefault() {
        GaiaWorkflowTemplate template = new GaiaWorkflowTemplate();
        template.setId(1L);
        template.setTemplateCode("shared-flow");
        template.setTemplateName("共享流程");
        template.setTemplateData(templateWithCredential());
        when(templateAppService.getById(1L)).thenReturn(template);

        ResponseEntity<?> resp = controller.exportTemplate(1L, false);
        assertEquals(200, resp.getStatusCode().value());
        org.springframework.http.HttpHeaders headers = ((ResponseEntity<byte[]>) resp).getHeaders();
        assertEquals("1", headers.getFirst("X-Gaia-Scan-Stripped"));
        String exported = new String(((ResponseEntity<byte[]>) resp).getBody());
        assertFalse(exported.contains("sk-abcdef1234567890"), "默认导出必须剥离凭证");
        assertTrue(exported.contains("shared-flow"));

        // 剥离后的导出物再导入：应放行（往返约定）
        when(templateAppService.count(any())).thenReturn(0L);
        stubSave();
        var parsed = JSONUtil.parseObj(exported);
        ResponseEntity<?> reimport = controller.importTemplate(
                Map.of("source", "json", "json", parsed.toString()));
        assertEquals(200, reimport.getStatusCode().value(), "剥离后导出物应可再导入");
    }

    @Test
    void exportKeepsCredentialsWhenExplicitlyConfirmed() {
        GaiaWorkflowTemplate template = new GaiaWorkflowTemplate();
        template.setId(2L);
        template.setTemplateCode("shared-flow");
        template.setTemplateName("共享流程");
        template.setTemplateData(templateWithCredential());
        when(templateAppService.getById(2L)).thenReturn(template);

        ResponseEntity<?> resp = controller.exportTemplate(2L, true);
        String exported = new String(((ResponseEntity<byte[]>) resp).getBody());
        assertTrue(exported.contains("sk-abcdef1234567890"), "显式 keepCredentials=true 保留原文");
        assertEquals("0", ((ResponseEntity<byte[]>) resp).getHeaders().getFirst("X-Gaia-Scan-Stripped"));
    }

    // ---------------- 另存为模板 ----------------

    @Test
    void saveFromWorkflowStripsAndSaves() {
        GaiaWorkflow workflow = new GaiaWorkflow();
        workflow.setWorkflowCode("wf_demo");
        workflow.setWorkflowName("演示流");
        workflow.setCurrentVersionId(9L);
        when(workflowService.getOne(any())).thenReturn(workflow);

        GaiaWorkflowVersion version = new GaiaWorkflowVersion();
        version.setWorkflowData(templateWithCredential());
        when(versionService.getById(9L)).thenReturn(version);
        when(templateAppService.count(any())).thenReturn(0L);
        stubSave();

        ResponseEntity<?> resp = controller.saveFromWorkflow(Map.of("workflowCode", "wf_demo"));
        assertEquals(200, resp.getStatusCode().value());
        @SuppressWarnings("unchecked")
        Map<String, Object> body = (Map<String, Object>) resp.getBody();
        assertEquals(1, ((Number) body.get("stripped")).intValue());

        ArgumentCaptor<GaiaWorkflowTemplate> captor = ArgumentCaptor.forClass(GaiaWorkflowTemplate.class);
        org.mockito.Mockito.verify(templateAppService).save(captor.capture());
        assertEquals("user", captor.getValue().getSource());
        assertEquals("演示流", captor.getValue().getTemplateName());
        assertFalse(captor.getValue().getTemplateData().contains("sk-abcdef1234567890"));
        assertNotEquals("wf_demo", captor.getValue().getTemplateCode());
        assertEquals("wf-wf_demo", captor.getValue().getTemplateCode());
    }

    @Test
    void saveFromWorkflowRejectsMissingVersion() {
        GaiaWorkflow workflow = new GaiaWorkflow();
        workflow.setWorkflowCode("wf_demo");
        workflow.setCurrentVersionId(null);
        when(workflowService.getOne(any())).thenReturn(workflow);

        ResponseEntity<?> resp = controller.saveFromWorkflow(Map.of("workflowCode", "wf_demo"));
        assertEquals(400, resp.getStatusCode().value());
        assertEquals("NO_VERSION", errorOf(resp));
    }

    // ---------------- 内置目录 ----------------

    @Test
    void builtinListExposesReadonlyEntries() {
        var list = controller.listBuiltinTemplates();
        assertFalse(list.isEmpty());
        assertEquals("builtin", list.get(0).get("source"));
    }

    @Test
    void builtinGetUnknownCodeReturns404() {
        assertEquals(404, controller.getBuiltinTemplate("no-such").getStatusCode().value());
    }

    private static String errorOf(ResponseEntity<?> resp) {
        @SuppressWarnings("unchecked")
        Map<String, Object> body = (Map<String, Object>) resp.getBody();
        return String.valueOf(body.get("error"));
    }
}
