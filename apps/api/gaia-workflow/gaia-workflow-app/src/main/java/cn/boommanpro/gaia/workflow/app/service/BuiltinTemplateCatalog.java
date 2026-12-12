package cn.boommanpro.gaia.workflow.app.service;

import cn.hutool.json.JSONObject;
import cn.hutool.json.JSONUtil;
import lombok.Getter;
import lombok.extern.slf4j.Slf4j;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

/**
 * 内置模板目录（2026-12-12 模板中心提案）。
 *
 * <p>唯一事实源 = classpath:template-catalog/*.json（与 node-catalog 同层的资源目录），
 * 不入库——DB 中 gaia_workflow_template 只存用户/导入模板，避免种子与用户编辑互相覆盖。</p>
 *
 * <p>目录为可选资产：解析失败的文件记 ERROR 并跳过，不阻断启动（与 NC-02 的
 * 「已登记契约缺失阻断」强度刻意区分——内置模板不是契约）。</p>
 */
@Slf4j
@Component
public class BuiltinTemplateCatalog {

    @Getter
    private final List<BuiltinTemplate> templates;

    public BuiltinTemplateCatalog() {
        this.templates = Collections.unmodifiableList(load());
        log.info("[template-catalog] 内置模板加载完成：{} 份", templates.size());
    }

    public BuiltinTemplate getByCode(String code) {
        if (code == null) {
            return null;
        }
        for (BuiltinTemplate t : templates) {
            if (code.equals(t.getTemplateCode())) {
                return t;
            }
        }
        return null;
    }

    private List<BuiltinTemplate> load() {
        List<BuiltinTemplate> result = new ArrayList<>();
        PathMatchingResourcePatternResolver resolver = new PathMatchingResourcePatternResolver();
        Resource[] resources;
        try {
            resources = resolver.getResources("classpath:template-catalog/*.json");
        } catch (IOException e) {
            log.warn("[template-catalog] 目录不存在或不可读：{}", e.getMessage());
            return result;
        }
        for (Resource resource : resources) {
            try (var in = resource.getInputStream()) {
                String json = new String(in.readAllBytes(), StandardCharsets.UTF_8);
                JSONObject obj = JSONUtil.parseObj(json);
                String code = obj.getStr("templateCode");
                if (code == null || code.isBlank() || obj.getJSONObject("templateData") == null) {
                    log.error("[template-catalog] 文件缺少 templateCode/templateData，跳过：{}",
                            resource.getFilename());
                    continue;
                }
                int nodeCount = 0;
                if (obj.getJSONObject("templateData").getJSONArray("nodes") != null) {
                    nodeCount = obj.getJSONObject("templateData").getJSONArray("nodes").size();
                }
                result.add(new BuiltinTemplate(
                        code,
                        obj.getStr("templateName", code),
                        obj.getStr("templateDesc", ""),
                        obj.getStr("category", ""),
                        nodeCount,
                        obj));
            } catch (Exception e) {
                log.error("[template-catalog] 文件解析失败，跳过：{}（{}）",
                        resource.getFilename(), e.getMessage());
            }
        }
        return result;
    }

    /** 内置模板条目；templateData 以 JSON 对象携带（列表端点可不取该字段）。 */
    @Getter
    public static final class BuiltinTemplate {
        private final String templateCode;
        private final String templateName;
        private final String templateDesc;
        private final String category;
        private final int nodeCount;
        /** 原始 JSON（含 templateData），按需取用。 */
        private final JSONObject raw;

        BuiltinTemplate(String templateCode, String templateName, String templateDesc,
                        String category, int nodeCount, JSONObject raw) {
            this.templateCode = templateCode;
            this.templateName = templateName;
            this.templateDesc = templateDesc;
            this.category = category;
            this.nodeCount = nodeCount;
            this.raw = raw;
        }

        public JSONObject getTemplateData() {
            return raw.getJSONObject("templateData");
        }
    }
}
