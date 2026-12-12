package cn.boommanpro.gaia.workflow.infra.manage.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

/**
 * 管理面登录用户（2026-12-12 安全基线提案）。v1 单管理员：
 * 密码只存 bcrypt hash（spring-security-crypto），明文不落任何表/日志（P-06）。
 */
@Data
@TableName("gaia_user")
public class GaiaUser {

    @TableId(value = "id", type = IdType.AUTO)
    private Long id;

    @TableField("username")
    private String username;

    /** bcrypt hash（{bcrypt} 前缀由 DelegatingPasswordEncoder 生成） */
    @TableField("password_hash")
    private String passwordHash;

    @TableField("created_at")
    private String createdAt;
}
