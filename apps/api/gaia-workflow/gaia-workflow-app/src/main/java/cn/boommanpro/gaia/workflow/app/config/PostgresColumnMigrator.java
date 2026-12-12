package cn.boommanpro.gaia.workflow.app.config;

import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import javax.sql.DataSource;
import java.sql.Connection;
import java.sql.Statement;
import java.util.Map;

/**
 * PostgreSQL 增量列迁移（2026-12-12-pg-persistence 提案 C）：
 * PG 9.6+ 的 ADD COLUMN IF NOT EXISTS 原生幂等，无需探测——清单与 SQLite 迁移器
 * 共用 {@link MigrationColumns}，补列语义一致。仅在 gaia.db.type=postgresql 装配。
 */
@Slf4j
@Component
@Order(0)
@ConditionalOnProperty(name = "gaia.datasource.type", havingValue = "postgresql")
public class PostgresColumnMigrator implements ApplicationRunner {

    private final DataSource dataSource;

    public PostgresColumnMigrator(DataSource dataSource) {
        this.dataSource = dataSource;
    }

    @Override
    public void run(ApplicationArguments args) throws Exception {
        try (Connection conn = dataSource.getConnection()) {
            for (Map.Entry<String, Map<String, String>> table : MigrationColumns.REQUIRED_COLUMNS.entrySet()) {
                for (Map.Entry<String, String> column : table.getValue().entrySet()) {
                    try (Statement stmt = conn.createStatement()) {
                        stmt.execute("ALTER TABLE " + table.getKey()
                            + " ADD COLUMN IF NOT EXISTS " + column.getKey() + " " + column.getValue());
                        log.info("[schema-migrate-pg] {}.{} ensured", table.getKey(), column.getKey());
                    } catch (Exception e) {
                        log.warn("[schema-migrate-pg] add {}.{} failed: {}",
                            table.getKey(), column.getKey(), e.getMessage());
                    }
                }
            }
        }
    }
}
