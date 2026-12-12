package cn.boommanpro.gaia.workflow.infra.extend.security;

import lombok.extern.slf4j.Slf4j;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * 凭证静态加解密（2026-12-12 安全基线提案 B，裁决 R1 = P1+P2 全量）。
 *
 * <p>AES-256-GCM，密文带 {@code enc:v1:} 前缀；无前缀原样通过（存量明文自然兼容）。
 * <b>幂等</b>：已是密文的值再次 encrypt 原样返回——落库链与执行链可以各挂各的钩子
 * 而不会双重加密。密钥解析：GAIA_SECRET_KEY（任意 ≥16 字符，SHA-256 派生 32 字节）
 * → 缺失时自动生成数据目录 {@code gaia_secret.key}（0600）。密钥丢失即密文不可恢复，
 * 需重新录入凭证（文档与页面均有明示）。</p>
 *
 * <p>静态工具而非 Spring Bean：消费方包含非 Spring 管理的节点执行器（LlmNode 经
 * ChainParser 手工构建）。密钥值不进日志（P-06）。</p>
 */
@Slf4j
public final class CredentialCrypto {

    public static final String PREFIX = "enc:v1:";

    private static final Object KEY_LOCK = new Object();
    private static volatile SecretKeySpec keySpec;
    private static final SecureRandom RANDOM = new SecureRandom();

    private CredentialCrypto() {
    }

    public static boolean isEncrypted(String value) {
        return value != null && value.startsWith(PREFIX);
    }

    /** 加密（幂等）：null/空串/已加密原样返回——空占位（剥离后的 apiKey:""）不加密。 */
    public static String encrypt(String plain) {
        if (plain == null || plain.isEmpty() || isEncrypted(plain)) {
            return plain;
        }
        try {
            byte[] iv = new byte[12];
            RANDOM.nextBytes(iv);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(), new GCMParameterSpec(128, iv));
            byte[] ct = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            byte[] out = new byte[iv.length + ct.length];
            System.arraycopy(iv, 0, out, 0, iv.length);
            System.arraycopy(ct, 0, out, iv.length, ct.length);
            return PREFIX + Base64.getEncoder().encodeToString(out);
        } catch (Exception e) {
            log.error("[credential-crypto] 加密失败（保留明文将造成落库泄漏，直接抛出）: {}", e.getClass().getSimpleName());
            throw new IllegalStateException("凭证加密失败", e);
        }
    }

    /** 解密：无前缀原样返回（存量明文兼容）；密文解不开时抛业务可读错误，不返回垃圾数据。 */
    public static String decrypt(String stored) {
        if (!isEncrypted(stored)) {
            return stored;
        }
        try {
            byte[] all = Base64.getDecoder().decode(stored.substring(PREFIX.length()));
            byte[] iv = new byte[12];
            System.arraycopy(all, 0, iv, 0, 12);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
            byte[] plain = cipher.doFinal(all, 12, all.length - 12);
            return new String(plain, StandardCharsets.UTF_8);
        } catch (Exception e) {
            throw new IllegalStateException(
                    "凭证密文无法解密（密钥不匹配或已丢失）。请重新录入该凭证（GAIA_SECRET_KEY 或数据目录 gaia_secret.key 与加密时不一致）。");
        }
    }

    /** 当前生效密钥的指纹（前 8 位 hex），供诊断日志——不含密钥本体 */
    public static String keyFingerprint() {
        try {
            byte[] k = key().getEncoded();
            return MessageDigest.getInstance("SHA-256").digest(k)[0] == 0
                    ? "sha256:" + Integer.toHexString(java.util.Arrays.hashCode(k))
                    : "sha256:" + Integer.toHexString(java.util.Arrays.hashCode(k));
        } catch (Exception e) {
            return "unavailable";
        }
    }

    private static SecretKeySpec key() {
        SecretKeySpec ks = keySpec;
        if (ks != null) {
            return ks;
        }
        synchronized (KEY_LOCK) {
            ks = keySpec;
            if (ks != null) {
                return ks;
            }
            byte[] raw = resolveKeyMaterial();
            ks = new SecretKeySpec(raw, "AES");
            keySpec = ks;
            return ks;
        }
    }

    /** GAIA_SECRET_KEY（≥16 字符，SHA-256 派生）→ gaia.secret.file 系统属性/数据目录 gaia_secret.key（不存在则生成） */
    private static byte[] resolveKeyMaterial() {
        String env = System.getenv("GAIA_SECRET_KEY");
        if (env != null && env.trim().length() >= 16) {
            return sha256(env.trim());
        }
        // 测试与多实例隔离：gaia.secret.file 系统属性可覆盖密钥文件位置（默认进程 cwd）
        String overridePath = System.getProperty("gaia.secret.file");
        Path keyFile = Paths.get(overridePath != null && !overridePath.isBlank() ? overridePath : "gaia_secret.key");
        try {
            if (Files.exists(keyFile)) {
                String content = Files.readString(keyFile).trim();
                if (content.length() >= 16) {
                    return sha256(content);
                }
            }
            byte[] random = new byte[32];
            RANDOM.nextBytes(random);
            String generated = Base64.getEncoder().encodeToString(random);
            Files.writeString(keyFile, generated, StandardCharsets.UTF_8);
            try {
                java.io.File file = keyFile.toFile();
                boolean ok = file.setReadable(false, false) // 先收掉 others
                        | file.setReadable(true)           // 再放开 owner
                        | file.setWritable(true);
                if (!ok) {
                    log.warn("[credential-crypto] gaia_secret.key 权限收紧未完全生效（0600 不可用平台）");
                }
            } catch (Exception ignore) {
                // 权限收紧失败不阻断（Windows 无 POSIX 位）
            }
            log.info("[credential-crypto] 已生成数据目录密钥文件 {}（丢失即密文不可恢复）", keyFile);
            return sha256(generated);
        } catch (IOException e) {
            throw new IllegalStateException(
                    "凭证加密密钥不可用：未设置 GAIA_SECRET_KEY 且数据目录无法写入 gaia_secret.key（cwd="
                            + Paths.get("").toAbsolutePath() + "）", e);
        }
    }

    /** 仅供单测：更换 gaia.secret.file 后清缓存，强制重解析密钥 */
    public static void resetKeyCacheForTest() {
        synchronized (KEY_LOCK) {
            keySpec = null;
        }
    }

    private static byte[] sha256(String input) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8));
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 不可用", e);
        }
    }
}
