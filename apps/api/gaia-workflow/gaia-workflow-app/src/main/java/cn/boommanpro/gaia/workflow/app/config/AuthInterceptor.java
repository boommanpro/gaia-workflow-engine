package cn.boommanpro.gaia.workflow.app.config;

import cn.hutool.json.JSONUtil;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;

import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;
import javax.servlet.http.HttpSession;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 管理面登录拦截器（2026-12-12 安全基线提案 A）。
 *
 * <p>{@code gaia.auth.enabled=true} 时拦截 {@code /api/**}：无有效管理员会话 → 401
 * {@code {code:"UNAUTHORIZED"}}（前端据此跳 /login）。白名单四类：</p>
 * <ul>
 *   <li>/api/health —— 探活</li>
 *   <li>/api/auth/** —— 登录/登出/状态本身</li>
 *   <li>/api/v1/wf/** —— 工作流级 X-API-Key 自治（ApiKeyAuthInterceptor 管）</li>
 *   <li>/mcp/** —— 实例级 X-API-Key 自治（建流面 + 服务面）</li>
 * </ul>
 *
 * <p>{@code enabled=false}（默认）：直通——本地/桌面行为与关闭前逐字节一致。
 * 两拦截器职责不重叠：本类白名单把 wf/mcp 两朵让给 {@link ApiKeyAuthInterceptor}。</p>
 */
@Slf4j
@Component
public class AuthInterceptor implements HandlerInterceptor {

    public static final String SESSION_ATTR_USER = "gaia.admin.username";

    private final GaiaAuthProperties authProperties;

    public AuthInterceptor(GaiaAuthProperties authProperties) {
        this.authProperties = authProperties;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler)
            throws Exception {
        if (!authProperties.isEnabled()) {
            return true;
        }
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
            return true;
        }
        HttpSession session = request.getSession(false);
        Object user = session != null ? session.getAttribute(SESSION_ATTR_USER) : null;
        if (user != null) {
            return true;
        }
        log.info("[auth] 未授权请求 uri={} ip={}", request.getRequestURI(), request.getRemoteAddr());
        response.setStatus(401);
        response.setContentType("application/json;charset=UTF-8");
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("success", false);
        body.put("code", "UNAUTHORIZED");
        body.put("message", "需要管理员登录");
        response.getWriter().write(JSONUtil.toJsonStr(body));
        return false;
    }
}
