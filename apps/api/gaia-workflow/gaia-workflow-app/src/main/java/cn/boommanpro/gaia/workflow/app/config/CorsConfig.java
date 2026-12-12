package cn.boommanpro.gaia.workflow.app.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

import java.util.ArrayList;
import java.util.List;

/**
 * CORS 配置（2026-12-12 安全基线提案 D：默认收紧为同源）。
 *
 * <p>默认 allowed-origins 为空 = 不放行任何跨源（浏览器同源调用不受影响：dev 走
 * rsbuild 代理、桌面 app:// 同源、console 由 nginx 同域托管）。需要被其他源页面
 * 调用时显式配置 {@code gaia.cors.allowed-origins}（逗号分隔）；仅当白名单非空时
 * 才开启 allowCredentials——不再提供「* + credentials」全开组合。</p>
 */
@Data
@Configuration
@ConfigurationProperties(prefix = "gaia.cors")
public class CorsConfig implements WebMvcConfigurer {

    /** 跨源白名单（逗号分隔或 YAML 列表）；空 = 仅同源 */
    private List<String> allowedOrigins = new ArrayList<>();

    @Override
    public void addCorsMappings(CorsRegistry registry) {
        if (allowedOrigins == null || allowedOrigins.isEmpty()) {
            return; // 不注册映射 = 不放行跨源（Spring 默认无 CORS 头）
        }
        registry.addMapping("/**")
                .allowedOrigins(allowedOrigins.toArray(new String[0]))
                .allowedMethods("GET", "POST", "PUT", "DELETE", "OPTIONS", "HEAD", "PATCH")
                .allowedHeaders("*")
                .allowCredentials(true)
                .maxAge(3600);
    }
}
