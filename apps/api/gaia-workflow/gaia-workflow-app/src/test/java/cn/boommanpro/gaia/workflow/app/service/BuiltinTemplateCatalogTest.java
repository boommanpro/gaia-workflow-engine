package cn.boommanpro.gaia.workflow.app.service;

import cn.boommanpro.gaia.workflow.app.service.BuiltinTemplateCatalog.BuiltinTemplate;
import org.junit.jupiter.api.Test;

import java.util.HashSet;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 内置模板目录验收（2026-12-12 模板中心提案 A1/A2/A3）：
 * 每份模板过完整校验链（S1–S4）、凭证 0 命中（P-06 断言）、编码唯一、分类非空。
 */
class BuiltinTemplateCatalogTest {

    private final BuiltinTemplateCatalog catalog = new BuiltinTemplateCatalog();

    @Test
    void catalogShipsFirstBatch() {
        // 首批 8 份；目录为可选资产，数量下限而非精确断言（新增不破坏测试）
        assertTrue(catalog.getTemplates().size() >= 8,
                "首批内置模板应不少于 8 份，实际 " + catalog.getTemplates().size());
    }

    @Test
    void everyTemplatePassesFullValidationChain() {
        for (BuiltinTemplate t : catalog.getTemplates()) {
            String dsl = t.getTemplateData().toString();
            // 模板路径校验：结构/拓扑/schema/引用全链强度不变，仅豁免「LLM 凭证缺失」fatal
            //（NC-05 白名单：凭证属「未选择凭证」不完整状态，配置发生在使用模板时）
            var issues = WorkflowDslValidator.validateForTemplate(dsl);
            assertFalse(WorkflowDslValidator.hasErrors(issues),
                    "内置模板 " + t.getTemplateCode() + " 未过校验链：" + WorkflowDslValidator.errorSummary(issues));
        }
    }

    @Test
    void everyTemplateIsCredentialFree() {
        for (BuiltinTemplate t : catalog.getTemplates()) {
            assertTrue(WorkflowCredentialScanner.scan(t.getTemplateData().toString()).isEmpty(),
                    "内置模板 " + t.getTemplateCode() + " 检出疑似凭证（P-06 断言）");
        }
    }

    @Test
    void codeNodeScriptsMustNotUseTopLevelReturn() {
        // 代码节点语义：最后一个表达式即返回值，eval 顶层写 return 直接 SyntaxError
        // （2026-12-12 全流程测试实证：三份模板曾因 return 在执行期失败，校验链不执行脚本拦不住）
        var pattern = java.util.regex.Pattern.compile("(?m)^\\s*return\\b");
        for (BuiltinTemplate t : catalog.getTemplates()) {
            var nodes = t.getTemplateData().getJSONArray("nodes");
            for (int i = 0; i < nodes.size(); i++) {
                var node = nodes.getJSONObject(i);
                if (!"code".equals(node.getStr("type"))) {
                    continue;
                }
                String script = node.getJSONObject("data").getJSONObject("script").getStr("content", "");
                assertFalse(pattern.matcher(script).find(),
                        "模板 " + t.getTemplateCode() + " 的 code 节点脚本使用了顶层 return（执行必失败），"
                                + "请改用最后表达式返回，如 ({ result: ... })");
            }
        }
    }

    @Test
    void codesAreUniqueAndMetadataComplete() {
        Set<String> codes = new HashSet<>();
        for (BuiltinTemplate t : catalog.getTemplates()) {
            assertTrue(codes.add(t.getTemplateCode()), "模板编码重复：" + t.getTemplateCode());
            assertNotNull(t.getTemplateName());
            assertFalse(t.getTemplateCode().isBlank());
            assertNotNull(t.getCategory());
            assertTrue(t.getNodeCount() >= 2, "模板至少含 start/end 两个节点");
        }
    }

    @Test
    void getByCodeFindsKnownTemplate() {
        assertNotNull(catalog.getByCode("daily-competitor-brief"));
        // 不存在的编码返回 null（实例化端点按默认数据兜底）
        assertEquals(null, catalog.getByCode("no-such-template"));
    }
}
