package cn.boommanpro.gaia.workflow.app.config;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.mock.web.MockHttpSession;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 管理面登录拦截器矩阵（2026-12-12 安全基线提案验收 A1）：
 * enabled 双态 × 会话有无 × OPTIONS 预检。
 */
class AuthInterceptorTest {

    private AuthInterceptor interceptor;
    private GaiaAuthProperties properties;

    @BeforeEach
    void setUp() {
        properties = new GaiaAuthProperties();
        interceptor = new AuthInterceptor(properties);
    }

    private MockHttpServletRequest get(String uri) {
        return new MockHttpServletRequest("GET", uri);
    }

    @Test
    @DisplayName("enabled=false（默认）：任意 /api 路径直通（本地行为与关闭前一致）")
    void disabledPassesAll() throws Exception {
        properties.setEnabled(false);
        assertTrue(interceptor.preHandle(get("/api/workflow/list"), new MockHttpServletResponse(), null));
        assertTrue(interceptor.preHandle(get("/api/execute/wf_x"), new MockHttpServletResponse(), null));
    }

    @Test
    @DisplayName("enabled=true：无会话 → 401 UNAUTHORIZED（含 /api/execute 旁路）")
    void enabledWithoutSessionRejected() throws Exception {
        properties.setEnabled(true);
        MockHttpServletResponse resp = new MockHttpServletResponse();
        assertFalse(interceptor.preHandle(get("/api/workflow/list"), resp, null));
        assertEquals(401, resp.getStatus());
        assertTrue(resp.getContentAsString(java.nio.charset.StandardCharsets.UTF_8).contains("UNAUTHORIZED"));

        MockHttpServletResponse resp2 = new MockHttpServletResponse();
        assertFalse(interceptor.preHandle(get("/api/execute/wf_x"), resp2, null));
        assertEquals(401, resp2.getStatus());
    }

    @Test
    @DisplayName("enabled=true：有效会话放行")
    void enabledWithSessionPasses() throws Exception {
        properties.setEnabled(true);
        MockHttpServletRequest request = get("/api/workflow/list");
        MockHttpSession session = new MockHttpSession();
        session.setAttribute(AuthInterceptor.SESSION_ATTR_USER, "admin");
        request.setSession(session);
        assertTrue(interceptor.preHandle(request, new MockHttpServletResponse(), null));
    }

    @Test
    @DisplayName("OPTIONS 预检恒放行")
    void optionsAlwaysPasses() throws Exception {
        properties.setEnabled(true);
        assertTrue(interceptor.preHandle(
                new MockHttpServletRequest("OPTIONS", "/api/workflow/list"),
                new MockHttpServletResponse(), null));
    }
}
