package cn.boommanpro.gaia.workflow.app.config;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

/**
 * 拦截器注册：
 * · ApiKeyAuthInterceptor —— 对外数据面 /api/v1/wf/**（工作流级 key）、
 *   对外控制面 /mcp/gaia/**（建流，实例级 key）、/mcp/invoke（服务面，实例级 key），
 *   后两者未配置则放行（本地单机信任模式）。
 * · AuthInterceptor —— 管理面登录（2026-12-12 安全基线提案）：gaia.auth.enabled=true 时
 *   拦 /api/**，白名单让出 health / auth / wf / mcp 四类（数据面 Key 自治不受影响）；
 *   /api/execute/** 纳入登录面（堵「无 Key 执行」旁路）。enabled=false 直通。
 */
@Configuration
public class ApiKeyWebConfig implements WebMvcConfigurer {

    @Autowired
    private ApiKeyAuthInterceptor apiKeyAuthInterceptor;

    @Autowired
    private AuthInterceptor authInterceptor;

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(apiKeyAuthInterceptor)
                .addPathPatterns("/api/v1/wf/**", "/mcp/gaia/**", "/mcp/invoke");
        registry.addInterceptor(authInterceptor)
                .addPathPatterns("/api/**")
                .excludePathPatterns("/api/health", "/api/auth/**", "/api/v1/wf/**", "/mcp/**");
    }
}
