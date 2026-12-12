package cn.boommanpro.gaia.workflow.app.config;

import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * SQLite 增量列迁移 —— schema.sql 只建新表（CREATE TABLE IF NOT EXISTS），存量库
 * 加列只能靠 ALTER TABLE，而 SQLite 的 ADD COLUMN 不支持 IF NOT EXISTS，直接写进
 * schema.sql 会在第二次启动时因重复列报错。这里用 PRAGMA table_info 探测后补列，
 * 幂等可重复执行。新列同时登记进 schema.sql（新库）与这里的清单（存量库）。
 *
 * <p>2026-12-12-pg-persistence：REQUIRED_COLUMNS 提升为共享常量
 * {@link MigrationColumns}；PG 路径见 {@link PostgresColumnMigrator}
 * （ADD COLUMN IF NOT EXISTS 原生幂等）。本类仅在 gaia.db.type=sqlite（默认）装配。</p>
 */
@Slf4j
@Component
@Order(0)
@org.springframework.boot.autoconfigure.condition.ConditionalOnProperty(
    name = "gaia.datasource.type", havingValue = "sqlite", matchIfMissing = true)
public class SqliteColumnMigrator implements ApplicationRunner {

    private final DataSource dataSource;

    public SqliteColumnMigrator(DataSource dataSource) {
        this.dataSource = dataSource;
    }

    @Override
    public void run(ApplicationArguments args) throws Exception {
        try (Connection conn = dataSource.getConnection()) {
            for (Map.Entry<String, Map<String, String>> table : MigrationColumns.REQUIRED_COLUMNS.entrySet()) {
                for (Map.Entry<String, String> column : table.getValue().entrySet()) {
                    addColumnIfMissing(conn, table.getKey(), column.getKey(), column.getValue());
                }
            }
        }
    }

    private void addColumnIfMissing(Connection conn, String table, String column, String type) {
        try {
            if (columnExists(conn, table, column)) {
                return;
            }
            try (Statement stmt = conn.createStatement()) {
                stmt.execute("ALTER TABLE " + table + " ADD COLUMN " + column + " " + type);
            }
            log.info("[schema-migrate] {}.{} added", table, column);
        } catch (Exception e) {
            // 列缺失只影响新字段的读写；启动不被单个补列失败阻断，问题在日志里可见
            log.warn("[schema-migrate] add {}.{} failed: {}", table, column, e.getMessage());
        }
    }

    private boolean columnExists(Connection conn, String table, String column) throws Exception {
        try (Statement stmt = conn.createStatement();
             ResultSet rs = stmt.executeQuery("PRAGMA table_info(" + table + ")")) {
            while (rs.next()) {
                if (column.equalsIgnoreCase(rs.getString("name"))) {
                    return true;
                }
            }
        }
        return false;
    }
}
