package cn.boommanpro.gaia.workflow.app.config;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.env.EnvironmentPostProcessor;
import org.springframework.core.Ordered;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;

import java.util.HashMap;
import java.util.Map;

/**
 * 数据源属性归一（2026-12-12-pg-persistence 提案 A）。
 *
 * <p>GAIA_DB_TYPE=postgresql 时把 GAIA_DB_URL/USER/PASSWORD 解析为最终数据源属性；
 * 其余情况（含 GAIA_DB_TYPE 为空串——用户 shell 常有 `GAIA_DB_TYPE=` 残留）一律按 SQLite，
 * 且清掉 GAIA_DB_* 空串对占位符默认值的覆盖。application.yml 只消费归一后的
 * gaia.datasource.* 属性，SQLite 默认路径零配置不变。</p>
 *
 * <p>用 EnvironmentPostProcessor 而非 yml 多文档 on-property 激活的原因：
 * 空串环境变量在宽松绑定下也算「属性存在」，激活文档会被误触发（实证）；
 * 代码里可显式判空。registered via META-INF/spring.factories。</p>
 */
public class GaiaDataSourceEnvironmentPostProcessor implements EnvironmentPostProcessor, Ordered {

    @Override
    public void postProcessEnvironment(ConfigurableEnvironment environment, SpringApplication application) {
        String rawType = environment.getProperty("GAIA_DB_TYPE", environment.getProperty("gaia.db.type", ""));
        boolean postgres = "postgresql".equalsIgnoreCase(trimToNull(rawType) == null ? "" : rawType.trim());

        Map<String, Object> resolved = new HashMap<>();
        resolved.put("gaia.datasource.type", postgres ? "postgresql" : "sqlite");
        if (postgres) {
            String url = firstNonBlank(environment.getProperty("GAIA_DB_URL"), "jdbc:postgresql://127.0.0.1:5432/gaia");
            resolved.put("gaia.datasource.url", url);
            resolved.put("gaia.datasource.driver", "org.postgresql.Driver");
            resolved.put("gaia.datasource.username", environment.getProperty("GAIA_DB_USER", "gaia"));
            resolved.put("gaia.datasource.password", environment.getProperty("GAIA_DB_PASSWORD", ""));
            resolved.put("gaia.datasource.schema-locations", "classpath:sql/schema-postgresql.sql");
        } else {
            String url = firstNonBlank(environment.getProperty("GAIA_DB_URL"), "jdbc:sqlite:gaia_workflow.db");
            resolved.put("gaia.datasource.url", url);
            resolved.put("gaia.datasource.driver", "org.sqlite.JDBC");
            resolved.put("gaia.datasource.username", "");
            resolved.put("gaia.datasource.password", "");
            resolved.put("gaia.datasource.schema-locations", "classpath:sql/schema.sql");
        }
        environment.getPropertySources().addFirst(new MapPropertySource("gaiaDataSource", resolved));
    }

    @Override
    public int getOrder() {
        return Ordered.HIGHEST_PRECEDENCE + 10;
    }

    private static String trimToNull(String value) {
        if (value == null || value.trim().isEmpty()) {
            return null;
        }
        return value.trim();
    }

    private static String firstNonBlank(String value, String fallback) {
        return trimToNull(value) != null ? value.trim() : fallback;
    }
}
