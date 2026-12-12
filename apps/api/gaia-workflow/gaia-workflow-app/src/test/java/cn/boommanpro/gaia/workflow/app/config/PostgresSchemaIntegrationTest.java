package cn.boommanpro.gaia.workflow.app.config;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIf;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * PostgreSQL 建表与迁移器集成测试（2026-12-12-pg-persistence 提案验收 A2）。
 *
 * <p>验证：派生 schema-postgresql.sql 在真实 PG 16 上可执行（27 张表齐全）、
 * {@link PostgresColumnMigrator} 重复执行幂等（ADD COLUMN IF NOT EXISTS）。
 * 无 Docker 的环境自动跳过（CI runner 自带 Docker 会跑）。</p>
 */
@Testcontainers
// 双门禁：GAIA_PG_IT=true 显式启用（CI verify 不依赖 Docker 可用性——GH runner 上
// docker info 可通但 Testcontainers 策略链探不到 socket，实证 2026-12-12 CI）；
// 且 Docker 环境可用。验收在已确认 Docker 环境执行：
//   GAIA_PG_IT=true mvn test -Dtest=PostgresSchemaIntegrationTest
@EnabledIf("cn.boommanpro.gaia.workflow.app.config.PostgresSchemaIntegrationTest#pgItEnabled")
class PostgresSchemaIntegrationTest {

    @Container
    @SuppressWarnings("resource")
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine")
        .withDatabaseName("gaia").withUsername("gaia").withPassword("gaia");

    static boolean dockerAvailable() {
        try {
            return new ProcessBuilder("docker", "info").start().waitFor() == 0;
        } catch (Exception e) {
            return false;
        }
    }

    static boolean pgItEnabled() {
        return "true".equals(System.getenv("GAIA_PG_IT")) && dockerAvailable();
    }

    @Test
    void schemaAppliesAndMigratorIsIdempotent() throws Exception {
        try (Connection conn = DriverManager.getConnection(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            // 1. 派生 schema 全量执行
            String schema = readResource("/sql/schema-postgresql.sql");
            for (String statement : splitStatements(schema)) {
                try (Statement stmt = conn.createStatement()) {
                    stmt.execute(statement);
                }
            }
            int tables = countTables(conn);
            assertTrue(tables >= 27, "应建 27+ 张表，实际 " + tables);
            assertTrue(tableExists(conn, "workflow_approval"), "workflow_approval（HITL 审批表）应存在");

            // 2. 迁移器两轮执行：第二轮幂等（不报错、列数不变）
            int versionColumnsBefore = columnCount(conn, "gaia_workflow_version");
            PostgresColumnMigrator migrator = new PostgresColumnMigrator(newDb(conn));
            migrator.run(null);
            migrator.run(null);
            assertEquals(versionColumnsBefore, columnCount(conn, "gaia_workflow_version"),
                "迁移器重复执行不应重复加列");

            // 3. REQUIRED_COLUMNS 共享清单与 SQLite 迁移器同源（提案 C）
            assertEquals(3, MigrationColumns.REQUIRED_COLUMNS.size());
        }
    }

    private static javax.sql.DataSource newDb(Connection conn) {
        return new javax.sql.DataSource() {
            @Override
            public Connection getConnection() {
                try {
                    return DriverManager.getConnection(
                        POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
                } catch (Exception e) {
                    throw new IllegalStateException(e);
                }
            }

            @Override
            public Connection getConnection(String username, String password) {
                return getConnection();
            }

            @Override
            public <T> T unwrap(Class<T> iface) {
                return null;
            }

            @Override
            public boolean isWrapperFor(Class<?> iface) {
                return false;
            }

            @Override
            public java.io.PrintWriter getLogWriter() {
                return null;
            }

            @Override
            public void setLogWriter(java.io.PrintWriter out) {
                // unused
            }

            @Override
            public void setLoginTimeout(int seconds) {
                // unused
            }

            @Override
            public int getLoginTimeout() {
                return 0;
            }

            @Override
            public java.util.logging.Logger getParentLogger() {
                return java.util.logging.Logger.getGlobal();
            }
        };
    }

    private static String readResource(String path) throws Exception {
        try (InputStream in = PostgresSchemaIntegrationTest.class.getResourceAsStream(path)) {
            assertTrue(in != null, path + " 必须存在（派生物缺失 = 生成脚本未跑）");
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    /** schema 无函数体/触发器，按分号切块安全（逐行剥注释防语句内 '--' 干扰） */
    private static List<String> splitStatements(String schema) {
        StringBuilder cleaned = new StringBuilder();
        for (String line : schema.split("\n")) {
            if (!line.trim().startsWith("--")) {
                cleaned.append(line).append('\n');
            }
        }
        List<String> statements = new ArrayList<>();
        for (String chunk : cleaned.toString().split(";")) {
            if (!chunk.trim().isEmpty()) {
                statements.add(chunk.trim());
            }
        }
        return statements;
    }

    private static int countTables(Connection conn) throws Exception {
        try (Statement stmt = conn.createStatement();
             ResultSet rs = stmt.executeQuery(
                 "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE'")) {
            rs.next();
            return rs.getInt(1);
        }
    }

    private static boolean tableExists(Connection conn, String table) throws Exception {
        try (Statement stmt = conn.createStatement();
             ResultSet rs = stmt.executeQuery(
                 "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='" + table + "'")) {
            rs.next();
            return rs.getInt(1) > 0;
        }
    }

    private static int columnCount(Connection conn, String table) throws Exception {
        try (Statement stmt = conn.createStatement();
             ResultSet rs = stmt.executeQuery(
                 "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='" + table + "'")) {
            rs.next();
            return rs.getInt(1);
        }
    }
}
