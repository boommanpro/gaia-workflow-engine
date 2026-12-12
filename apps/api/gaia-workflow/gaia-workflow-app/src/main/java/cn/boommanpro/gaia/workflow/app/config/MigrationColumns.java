package cn.boommanpro.gaia.workflow.app.config;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 存量库增量补列清单（2026-12-12-pg-persistence 提案 C：SQLite/PG 迁移器共用）。
 * 与 schema.sql 保持同型；新库由 schema 启动建表覆盖，存量库由迁移器补列。
 */
public final class MigrationColumns {

    /** 表 → (列名 → 列类型)。 */
    public static final Map<String, Map<String, String>> REQUIRED_COLUMNS = build();

    private MigrationColumns() {
    }

    private static Map<String, Map<String, String>> build() {
        Map<String, Map<String, String>> columns = new LinkedHashMap<>();
        columns.put("gaia_workflow_version", new LinkedHashMap<>() {{
            put("source_session", "VARCHAR(64)");
        }});
        // 定时任务运行记录归属（workflow_run.schedule_id → workflow_schedule.id）
        columns.put("workflow_run", new LinkedHashMap<>() {{
            put("schedule_id", "BIGINT");
        }});
        // 模板中心（2026-12-12 提案）：分类 + 来源（user/imported；内置模板不入库）
        columns.put("gaia_workflow_template", new LinkedHashMap<>() {{
            put("category", "VARCHAR(32)");
            put("source", "VARCHAR(16) DEFAULT 'user'");
        }});
        return columns;
    }
}
