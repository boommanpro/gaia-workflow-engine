package cn.boommanpro.gaia.workflow.app.config;

import cn.boommanpro.gaia.workflow.infra.manage.entity.GaiaUser;
import cn.boommanpro.gaia.workflow.infra.manage.service.GaiaUserService;
import com.baomidou.mybatisplus.core.conditions.query.QueryWrapper;
import lombok.extern.slf4j.Slf4j;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.core.annotation.Order;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Component;

/**
 * 管理员引导创建（2026-12-12 安全基线提案 A2）：
 * auth.enabled=true 且库中无用户时，从 GAIA_ADMIN_USER / GAIA_ADMIN_PASSWORD 创建唯一管理员。
 * 密码只落 bcrypt hash；明文不进日志（P-06，测试断言）。
 * enabled=true 且无用户且缺 env → 启动失败（fail loud：否则除 health 外全部不可达且无法登录）。
 */
@Slf4j
@Component
@Order(10)
public class AuthBootstrap implements ApplicationRunner {

    private final GaiaAuthProperties authProperties;
    private final GaiaUserService userService;
    private final BCryptPasswordEncoder passwordEncoder = new BCryptPasswordEncoder();

    public AuthBootstrap(GaiaAuthProperties authProperties, GaiaUserService userService) {
        this.authProperties = authProperties;
        this.userService = userService;
    }

    @Override
    public void run(ApplicationArguments args) {
        if (!authProperties.isEnabled()) {
            return;
        }
        Long count = userService.count();
        if (count != null && count > 0) {
            return;
        }
        String username = env("GAIA_ADMIN_USER");
        String password = env("GAIA_ADMIN_PASSWORD");
        if (username.isBlank() || password.isBlank()) {
            throw new IllegalStateException(
                    "gaia.auth.enabled=true 但库中没有管理员且未提供 GAIA_ADMIN_USER / GAIA_ADMIN_PASSWORD，"
                            + "拒绝启动（否则管理面不可用且无法登录）。首次部署请显式提供这两个环境变量。");
        }
        GaiaUser user = new GaiaUser();
        user.setUsername(username.trim());
        user.setPasswordHash(passwordEncoder.encode(password));
        user.setCreatedAt(java.time.LocalDateTime.now().toString());
        userService.save(user);
        log.info("[auth] 已从环境变量引导创建管理员 username={}（密码不入日志）", user.getUsername());
    }

    private static String env(String key) {
        String v = System.getenv(key);
        return v == null ? "" : v.trim();
    }
}
