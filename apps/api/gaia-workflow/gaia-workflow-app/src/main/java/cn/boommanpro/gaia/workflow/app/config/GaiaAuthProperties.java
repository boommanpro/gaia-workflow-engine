package cn.boommanpro.gaia.workflow.app.config;

import lombok.Data;
import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.stereotype.Component;

/**
 * 管理面登录配置（2026-12-12 安全基线提案，裁决 R2）：
 * 默认关闭 = 本地/桌面零感知；部署经 GAIA_AUTH_ENABLED=true 显式开启。
 * 开启后 /api/**（白名单外）要求管理员会话；API/MCP/Webhook 数据面各自凭 Key 自治不受影响。
 */
@Data
@Component
@ConfigurationProperties(prefix = "gaia.auth")
public class GaiaAuthProperties {

    /** 默认 false：本地信任模式，拦截器直通（行为与关闭前逐字节一致） */
    private boolean enabled = false;
}
