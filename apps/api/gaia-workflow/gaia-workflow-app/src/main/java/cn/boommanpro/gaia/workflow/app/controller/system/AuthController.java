package cn.boommanpro.gaia.workflow.app.controller.system;

import cn.boommanpro.gaia.workflow.app.config.AuthInterceptor;
import cn.boommanpro.gaia.workflow.app.config.GaiaAuthProperties;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaUser;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaUserService;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpSession;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * 管理面登录（2026-12-12 安全基线提案 A）：单管理员 + Servlet 会话。
 *
 * <p>登录失败统一 401（不区分「无此用户 / 密码错」，防枚举）；成功后
 * {@code changeSessionId()} 防会话固定。会话为内存态：重启后需重新登录（v1 边界明示）。</p>
 */
@Slf4j
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final GaiaAuthProperties authProperties;
    private final GaiaUserService userService;
    private final BCryptPasswordEncoder passwordEncoder = new BCryptPasswordEncoder();

    public AuthController(GaiaAuthProperties authProperties, GaiaUserService userService) {
        this.authProperties = authProperties;
        this.userService = userService;
    }

    @PostMapping("/login")
    public Map<String, Object> login(@RequestBody Map<String, String> body, HttpServletRequest request) {
        String username = body.getOrDefault("username", "").trim();
        String password = body.getOrDefault("password", "");
        if (!authProperties.isEnabled()) {
            return Map.of("success", false, "error", "AUTH_DISABLED", "message", "登录未开启（gaia.auth.enabled=false）");
        }
        GaiaUser user = userService.getOne(
                new QueryWrapper<GaiaUser>().eq("username", username).last("LIMIT 1"));
        boolean ok = user != null && passwordEncoder.matches(password, user.getPasswordHash());
        if (!ok) {
            log.info("[auth] 登录失败 username={} ip={}", username, request.getRemoteAddr());
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("success", false);
            r.put("error", "BAD_CREDENTIALS");
            r.put("message", "用户名或密码错误");
            return r;
        }
        HttpSession session = request.getSession(true);
        session.setAttribute(AuthInterceptor.SESSION_ATTR_USER, user.getUsername());
        request.changeSessionId(); // 会话固定防护：登录成功后换 id
        log.info("[auth] 登录成功 username={}", user.getUsername());
        return Map.of("success", true, "username", user.getUsername());
    }

    @PostMapping("/logout")
    public Map<String, Object> logout(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        if (session != null) {
            session.invalidate();
        }
        return Map.of("success", true);
    }

    /** 前端据此决定是否呈现登录 UI（enabled=false 时一切登录 UI 不出现） */
    @GetMapping("/status")
    public Map<String, Object> status(HttpServletRequest request) {
        HttpSession session = request.getSession(false);
        Object user = session != null ? session.getAttribute(AuthInterceptor.SESSION_ATTR_USER) : null;
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("enabled", authProperties.isEnabled());
        r.put("authenticated", user != null);
        r.put("username", user != null ? String.valueOf(user) : null);
        return r;
    }
}
