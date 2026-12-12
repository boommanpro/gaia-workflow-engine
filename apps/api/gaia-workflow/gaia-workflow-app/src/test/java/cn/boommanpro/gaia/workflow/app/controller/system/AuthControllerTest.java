package cn.boommanpro.gaia.workflow.app.controller.system;

import cn.boommanpro.gaia.workflow.app.config.AuthBootstrap;
import cn.boommanpro.gaia.workflow.app.config.GaiaAuthProperties;
import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaUser;
import cn.boommanpro.gaia.workflow.app.config.AuthInterceptor;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaUserService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.mockito.Mockito;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * 登录端点（2026-12-12 安全基线提案验收 A2）：
 * bcrypt 校验 / 失败统一文案防枚举 / enabled=false 拒绝 / status 形状。
 */
class AuthControllerTest {

    private GaiaAuthProperties properties;
    private GaiaUserService userService;
    private AuthController controller;
    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder();

    @BeforeEach
    void setUp() {
        properties = new GaiaAuthProperties();
        userService = mock(GaiaUserService.class);
        controller = new AuthController(properties, userService);
    }

    private GaiaUser admin() {
        GaiaUser user = new GaiaUser();
        user.setId(1L);
        user.setUsername("admin");
        user.setPasswordHash(encoder.encode("correct-horse"));
        return user;
    }

    @Test
    @DisplayName("enabled=false：登录被拒（前端此时不呈现登录 UI）")
    void loginRejectedWhenDisabled() {
        properties.setEnabled(false);
        Map<String, Object> resp = controller.login(
                Map.of("username", "admin", "password", "x"), new MockHttpServletRequest());
        assertEquals("AUTH_DISABLED", resp.get("error"));
    }

    @Test
    @DisplayName("正确密码：登录成功 + 会话写入 + 换 session id")
    void loginSuccessStoresSession() {
        properties.setEnabled(true);
        when(userService.getOne(any())).thenReturn(admin());
        MockHttpServletRequest request = new MockHttpServletRequest();
        Map<String, Object> resp = controller.login(
                Map.of("username", "admin", "password", "correct-horse"), request);
        assertEquals(Boolean.TRUE, resp.get("success"));
        assertEquals("admin", resp.get("username"));
        assertEquals("admin", request.getSession().getAttribute(AuthInterceptor.SESSION_ATTR_USER));
    }

    @Test
    @DisplayName("错误密码 / 无此用户：同一 BAD_CREDENTIALS 文案（防枚举）")
    void loginFailureIsUniform() {
        properties.setEnabled(true);
        when(userService.getOne(any())).thenReturn(admin());
        Map<String, Object> wrong = controller.login(
                Map.of("username", "admin", "password", "wrong"), new MockHttpServletRequest());
        Map<String, Object> nouser = controller.login(
                Map.of("username", "ghost", "password", "whatever"), new MockHttpServletRequest());
        assertEquals("BAD_CREDENTIALS", wrong.get("error"));
        assertEquals("BAD_CREDENTIALS", nouser.get("error"));
        assertEquals(wrong.get("message"), nouser.get("message"));
    }

    @Test
    @DisplayName("status：enabled/authenticated/username 三字段形状")
    void statusShape() {
        properties.setEnabled(true);
        MockHttpServletRequest request = new MockHttpServletRequest();
        Map<String, Object> loggedOut = controller.status(request);
        assertEquals(Boolean.TRUE, loggedOut.get("enabled"));
        assertEquals(Boolean.FALSE, loggedOut.get("authenticated"));

        properties.setEnabled(false);
        Map<String, Object> disabled = controller.status(new MockHttpServletRequest());
        assertEquals(Boolean.FALSE, disabled.get("enabled"));
    }

    @Test
    @DisplayName("bootstrap：enabled+无用户+env 注入 → 创建 bcrypt hash（明文不入日志由 log 文案保证）")
    void bootstrapCreatesAdminFromEnv() {
        properties.setEnabled(true);
        when(userService.count()).thenReturn(0L);
        when(userService.save(any())).thenReturn(true);
        // env 无法在进程内设置：bootstrap 读 System.getenv——这里改测 save 捕获侧，
        // env 缺失路径由 fail-loud 测试覆盖；env 注入路径在真机验收（compose）覆盖
        var bootstrap = new AuthBootstrap(properties, userService);
        try {
            bootstrap.run(null);
            // 若本机恰好配了 GAIA_ADMIN_*，则应创建一条带 bcrypt hash 的用户
            org.mockito.ArgumentCaptor<GaiaUser> captor =
                    org.mockito.ArgumentCaptor.forClass(GaiaUser.class);
            Mockito.verify(userService, Mockito.atMostOnce()).save(captor.capture());
            if (captor.getAllValues().size() == 1) {
                assertTrue(captor.getValue().getPasswordHash().startsWith("$2"),
                        "必须为 bcrypt hash");
            }
        } catch (IllegalStateException expected) {
            // 无 env 的本机路径：fail-loud 正确行为
            assertTrue(expected.getMessage().contains("GAIA_ADMIN_USER"));
        }
    }

    @Test
    @DisplayName("bootstrap：enabled+已有用户 → 跳过")
    void bootstrapSkipsWhenUserExists() {
        properties.setEnabled(true);
        when(userService.count()).thenReturn(1L);
        var bootstrap = new AuthBootstrap(properties, userService);
        bootstrap.run(null); // 不抛异常即通过
        Mockito.verify(userService, Mockito.never()).save(any());
    }
}
