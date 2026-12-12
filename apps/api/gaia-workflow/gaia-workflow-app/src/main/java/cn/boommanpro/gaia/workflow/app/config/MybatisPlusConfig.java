package cn.boommanpro.gaia.workflow.app.config;

import com.baomidou.mybatisplus.annotation.DbType;
import com.baomidou.mybatisplus.extension.plugins.MybatisPlusInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.PaginationInnerInterceptor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class MybatisPlusConfig {

    /** 分页方言随数据源切换（2026-12-12-pg-persistence 提案 A）：默认 SQLITE，PG 部署经 GAIA_DB_TYPE 切换 */
    @Value("${gaia.datasource.type:sqlite}")
    private String dbType;

    /**
     * 添加分页插件
     */
    @Bean
    public MybatisPlusInterceptor mybatisPlusInterceptor() {
        MybatisPlusInterceptor interceptor = new MybatisPlusInterceptor();
        interceptor.addInnerInterceptor(new PaginationInnerInterceptor(resolveDbType()));
        return interceptor;
    }

    private DbType resolveDbType() {
        return "postgresql".equalsIgnoreCase(dbType) ? DbType.POSTGRE_SQL : DbType.SQLITE;
    }
}
