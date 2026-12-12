package cn.boommanpro.gaia.workflow.app.controller.system;

import cn.boommanpro.gaia.workflow.app.service.BuiltinTemplateCatalog;
import cn.boommanpro.gaia.workflow.app.service.WorkflowCredentialScanner;
import cn.boommanpro.gaia.workflow.app.service.WorkflowDslValidator;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflow;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflowTemplate;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaWorkflowVersion;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowService;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowTemplateAppService;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaWorkflowVersionService;
import cn.hutool.http.HttpRequest;
import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.nio.charset.StandardCharsets;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 模板 CRUD（既有）+ 模板中心能力（2026-12-12 提案）：
 * 内置目录只读端点、导出（凭证剥离）、导入（校验链 + 凭证阻断）、从工作流另存为模板。
 * 内置模板不入库（BuiltinTemplateCatalog），DB 只存 user/imported 模板。
 */
@Slf4j
@RestController
@RequestMapping("/api/template")
public class GaiaWorkflowTemplateController {

    private static final String SOURCE_USER = "user";
    private static final String SOURCE_IMPORTED = "imported";

    private final GaiaWorkflowTemplateAppService templateAppService;
    private final BuiltinTemplateCatalog builtinTemplateCatalog;
    private final GaiaWorkflowService workflowService;
    private final GaiaWorkflowVersionService versionService;

    public GaiaWorkflowTemplateController(GaiaWorkflowTemplateAppService templateAppService,
                                          BuiltinTemplateCatalog builtinTemplateCatalog,
                                          GaiaWorkflowService workflowService,
                                          GaiaWorkflowVersionService versionService) {
        this.templateAppService = templateAppService;
        this.builtinTemplateCatalog = builtinTemplateCatalog;
        this.workflowService = workflowService;
        this.versionService = versionService;
    }

    // ---------------- 既有 CRUD ----------------

    /** 获取所有模板列表（用户/导入模板；内置模板走 /builtin） */
    @GetMapping("/list")
    public List<GaiaWorkflowTemplate> listTemplates() {
        return templateAppService.list();
    }

    @GetMapping("/{id}")
    public GaiaWorkflowTemplate getTemplateById(@PathVariable Long id) {
        return templateAppService.getById(id);
    }

    @PostMapping("/create")
    public boolean createTemplate(@RequestBody GaiaWorkflowTemplate template) {
        if (template.getSource() == null || template.getSource().isBlank()) {
            template.setSource(SOURCE_USER);
        }
        template.setCreatedAt(LocalDateTime.now());
        template.setUpdatedAt(LocalDateTime.now());
        return templateAppService.save(template);
    }

    @PutMapping("/update")
    public boolean updateTemplate(@RequestBody GaiaWorkflowTemplate template) {
        template.setCreatedAt(null);
        template.setSource(null); // 来源不随编辑改动
        return templateAppService.updateById(template);
    }

    @DeleteMapping("/delete/{id}")
    public boolean deleteTemplate(@PathVariable Long id) {
        return templateAppService.removeById(id);
    }

    // ---------------- 内置模板目录（只读，不入库） ----------------

    /** 内置模板列表（不含 templateData 全文） */
    @GetMapping("/builtin")
    public List<Map<String, Object>> listBuiltinTemplates() {
        List<Map<String, Object>> result = new ArrayList<>();
        for (BuiltinTemplateCatalog.BuiltinTemplate t : builtinTemplateCatalog.getTemplates()) {
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("templateCode", t.getTemplateCode());
            item.put("templateName", t.getTemplateName());
            item.put("templateDesc", t.getTemplateDesc());
            item.put("category", t.getCategory());
            item.put("nodeCount", t.getNodeCount());
            item.put("source", "builtin");
            result.add(item);
        }
        return result;
    }

    /** 内置模板全文（含 templateData），供预览/使用 */
    @GetMapping("/builtin/{templateCode}")
    public ResponseEntity<?> getBuiltinTemplate(@PathVariable String templateCode) {
        BuiltinTemplateCatalog.BuiltinTemplate t = builtinTemplateCatalog.getByCode(templateCode);
        if (t == null) {
            return ResponseEntity.status(404).body(Map.of("message", "内置模板不存在: " + templateCode));
        }
        return ResponseEntity.ok(t.getRaw());
    }

    // ---------------- 导出 / 导入 / 另存为模板 ----------------

    /**
     * 导出用户模板为分享 JSON（默认剥离凭证命中值；keepCredentials=true 需显式确认保留）。
     * 剥离处数通过响应头 X-Gaia-Scan-Stripped 告知。
     */
    @GetMapping("/{id}/export")
    public ResponseEntity<?> exportTemplate(@PathVariable Long id,
                                            @RequestParam(defaultValue = "false") boolean keepCredentials) {
        GaiaWorkflowTemplate template = templateAppService.getById(id);
        if (template == null) {
            return ResponseEntity.status(404).body(Map.of("message", "模板不存在"));
        }
        JSONObject doc;
        try {
            doc = JSONUtil.parseObj(template.getTemplateData());
        } catch (Exception e) {
            return ResponseEntity.unprocessableEntity()
                    .body(Map.of("message", "模板数据不是合法 JSON，无法导出"));
        }
        int stripped = 0;
        if (!keepCredentials) {
            stripped = WorkflowCredentialScanner.strip(doc);
            if (stripped > 0) {
                log.info("[template-export] stripped {} credential hits for template {}", stripped, id);
            }
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("templateCode", template.getTemplateCode());
        payload.put("templateName", template.getTemplateName());
        payload.put("templateDesc", template.getTemplateDesc());
        payload.put("category", template.getCategory());
        payload.put("templateData", doc);
        byte[] body = JSONUtil.toJsonStr(payload).getBytes(StandardCharsets.UTF_8);
        String filename = "gaia-template-" + template.getTemplateCode() + ".json";
        HttpHeaders headers = new HttpHeaders();
        headers.setContentDisposition(ContentDisposition.attachment()
                .filename(filename, StandardCharsets.UTF_8).build());
        headers.setContentType(MediaType.APPLICATION_JSON);
        headers.set("X-Gaia-Scan-Stripped", String.valueOf(stripped));
        return ResponseEntity.ok().headers(headers).body(body);
    }

    /**
     * 导入分享模板。来源二选一：{"source":"json","json":"<模板 JSON 全文>"} 或 {"source":"url","url":"..."}。
     * 链路：拉取 → 结构校验（缺失字段）→ DSL 校验链（S1–S4）→ 凭证扫描（命中阻断）→ 入库 source=imported。
     */
    @PostMapping("/import")
    public ResponseEntity<?> importTemplate(@RequestBody Map<String, Object> body) {
        String source = String.valueOf(body.getOrDefault("source", "json"));
        String raw;
        if ("url".equals(source)) {
            String url = String.valueOf(body.getOrDefault("url", ""));
            if (url.isBlank() || !(url.startsWith("http://") || url.startsWith("https://"))) {
                return badRequest("INVALID_URL", "url 必须是 http/https 地址");
            }
            try {
                raw = HttpRequest.get(url).timeout(10_000).execute().body();
            } catch (Exception e) {
                return badRequest("FETCH_FAILED", "拉取失败：" + e.getMessage());
            }
        } else {
            raw = String.valueOf(body.getOrDefault("json", ""));
            if (raw.isBlank()) {
                return badRequest("INVALID_JSON", "json 内容为空");
            }
        }

        JSONObject parsed;
        try {
            parsed = JSONUtil.parseObj(raw);
        } catch (Exception e) {
            return badRequest("INVALID_JSON", "内容不是合法 JSON：" + e.getMessage());
        }
        if (parsed.getJSONObject("templateData") == null || parsed.getStr("templateName") == null) {
            return badRequest("INVALID_JSON", "缺少 templateName 或 templateData 字段");
        }

        // DSL 校验链（S1–S4），与草稿/落版同一套规则（P-03 人机同规）；
        // 模板路径豁免「LLM 凭证缺失」fatal（NC-05 白名单：未选择凭证属编辑起点不完整状态），其余强度不变
        List<WorkflowDslValidator.Issue> issues =
                WorkflowDslValidator.validateForTemplate(parsed.getJSONObject("templateData").toString());
        if (WorkflowDslValidator.hasErrors(issues)) {
            return badRequest("INVALID_DSL", WorkflowDslValidator.errorSummary(issues));
        }

        // 凭证扫描：命中静态值即阻断（P-06）
        List<WorkflowCredentialScanner.Finding> findings =
                WorkflowCredentialScanner.scan(parsed.getJSONObject("templateData").toString());
        if (!findings.isEmpty()) {
            return ResponseEntity.status(422).body(Map.of(
                    "success", false,
                    "error", "CREDENTIAL_HIT",
                    "detail", "检出疑似凭证的静态值 " + findings.size() + " 处，导入被阻断；请在分享前剥离凭证",
                    "findings", findings));
        }

        GaiaWorkflowTemplate template = new GaiaWorkflowTemplate();
        template.setTemplateCode(uniqueCode(parsed.getStr("templateCode", "imported-template")));
        template.setTemplateName(parsed.getStr("templateName"));
        template.setTemplateDesc(parsed.getStr("templateDesc", ""));
        template.setCategory(parsed.getStr("category", ""));
        template.setSource(SOURCE_IMPORTED);
        template.setTemplateData(parsed.getJSONObject("templateData").toString());
        template.setCreatedAt(LocalDateTime.now());
        template.setUpdatedAt(LocalDateTime.now());
        templateAppService.save(template);
        log.info("[template-import] imported template {} from {}", template.getTemplateCode(), source);
        return ResponseEntity.ok(Map.of("success", true, "templateId", template.getId(),
                "templateCode", template.getTemplateCode()));
    }

    /**
     * 从工作流另存为模板：取当前生效版本 DSL → 凭证剥离（默认）→ 建用户模板。
     * 响应携带剥离处数，供前端告知。
     */
    @PostMapping("/save-from-workflow")
    public ResponseEntity<?> saveFromWorkflow(@RequestBody Map<String, Object> body) {
        String workflowCode = String.valueOf(body.getOrDefault("workflowCode", ""));
        if (workflowCode.isBlank()) {
            return badRequest("INVALID_PARAM", "workflowCode 不能为空");
        }
        GaiaWorkflow workflow = workflowService.getOne(
                new QueryWrapper<GaiaWorkflow>().eq("workflow_code", workflowCode).last("LIMIT 1"));
        if (workflow == null) {
            return ResponseEntity.status(404).body(Map.of("message", "工作流不存在: " + workflowCode));
        }
        if (workflow.getCurrentVersionId() == null) {
            return badRequest("NO_VERSION", "工作流没有生效版本，请先发布");
        }
        GaiaWorkflowVersion version = versionService.getById(workflow.getCurrentVersionId());
        if (version == null || version.getWorkflowData() == null) {
            return badRequest("NO_VERSION", "生效版本数据缺失");
        }
        JSONObject doc;
        try {
            doc = JSONUtil.parseObj(version.getWorkflowData());
        } catch (Exception e) {
            return badRequest("INVALID_DSL", "生效版本数据不是合法 JSON");
        }
        int stripped = WorkflowCredentialScanner.strip(doc);

        GaiaWorkflowTemplate template = new GaiaWorkflowTemplate();
        template.setTemplateCode(uniqueCode("wf-" + workflowCode));
        template.setTemplateName(strOrDefault(body.get("templateName"), workflow.getWorkflowName()));
        template.setTemplateDesc(strOrDefault(body.get("templateDesc"), ""));
        template.setCategory(strOrDefault(body.get("category"), ""));
        template.setSource(SOURCE_USER);
        template.setTemplateData(doc.toString());
        template.setCreatedAt(LocalDateTime.now());
        template.setUpdatedAt(LocalDateTime.now());
        templateAppService.save(template);
        log.info("[template-save] saved workflow {} as template {} (stripped {})",
                workflowCode, template.getTemplateCode(), stripped);
        return ResponseEntity.ok(Map.of("success", true, "templateId", template.getId(),
                "templateCode", template.getTemplateCode(), "stripped", stripped));
    }

    // ---------------- helpers ----------------

    private static String strOrDefault(Object v, String dft) {
        if (v == null) {
            return dft;
        }
        String s = String.valueOf(v);
        return s.isBlank() ? dft : s;
    }

    /** 模板编码唯一化：冲突时追加 -2/-3…（导入来源不可控，不能依赖分享者保证唯一） */
    private String uniqueCode(String base) {
        String code = base == null || base.isBlank() ? "imported-template" : base;
        String candidate = code;
        int n = 2;
        while (templateAppService.count(new QueryWrapper<GaiaWorkflowTemplate>()
                .eq("template_code", candidate)) > 0) {
            candidate = code + "-" + n++;
        }
        return candidate;
    }

    private static ResponseEntity<Map<String, Object>> badRequest(String error, String detail) {
        return ResponseEntity.badRequest().body(Map.of("success", false, "error", error, "detail", detail));
    }
}
