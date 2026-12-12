# 设计：安全基线

## 接口

### 认证端点（新增 `AuthController`）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/login` | body `{username, password}`；成功置会话 + `{username}`；失败统一 401（不区分「无此用户/密码错」，防枚举） |
| POST | `/api/auth/logout` | 失效会话 |
| GET | `/api/auth/status` | `{enabled, authenticated, username}`——前端据此决定是否呈现登录 UI |

### 拦截器矩阵（`AuthInterceptor`，注册于 `ApiKeyWebConfig`）

```
enabled=true：
  /api/**            → 需会话
  白名单：/api/health、/api/auth/**、/api/v1/wf/**（ApiKeyAuthInterceptor 自治）、/mcp/**（同左）
enabled=false：
  直通（行为与现状逐字节一致，桌面/本地零感知）
```

- 两拦截器职责不重叠：`ApiKeyAuthInterceptor` 保持只管 wf/mcp 两朵；`AuthInterceptor` 的白名单把这两朵让出去。
- 401 响应体 `{code:"UNAUTHORIZED"}`，前端 `request()` 据此跳 `/login?returnTo=<path>`。

### 表

```sql
CREATE TABLE IF NOT EXISTS gaia_user (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username VARCHAR(64) NOT NULL UNIQUE,
  password_hash VARCHAR(128) NOT NULL,   -- bcrypt（spring-security-crypto 单依赖，不引全家桶）
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

### 凭证加密（P1 + P2 全量，2026-12-12 用户裁决）

> 裁决记录：R1 = **P1+P2 全量**。即除两张存储表外，节点 `inputsValues` 内嵌凭证字段一并密文化；运行时注入依旧不做（2026-10-25 决策的其余部分保持不变）。

### P2：节点 inputsValues 凭证密文化

- 范围：llm 等节点 `inputsValues` 中凭证类字段（apiKey/apiHost 不含、token/secret/password 类）。
- 机制：复用凭证扫描器的字段定位（proposal 1 的共享扫描器），在**持久化边界**对命中值做 `enc:v1:` 加密；在**读取边界**统一解密。落点（实施时以最小侵入为准并记录到 status.md）：草稿/版本的保存与加载服务层（`WorkflowDslApplyService`、草稿 store 读写、执行链取参前的解密钩子）。
- 编辑器/校验/AI 读取路径全部经由读取边界解密，用户看到明文（脱敏展示是前端层策略，视图见 security-baseline 视觉稿视图 ③）。
- 兼容：`enc:v1:` 前缀判定 + 无前缀原样通过（存量明文自然兼容，读到密文才解密）；懒迁移与 P1 同策略。

### P1：两张存储表加密

- `CryptoService`：`encrypt(String) -> "enc:v1:<b64(iv|ciphertext|tag)>"`；`decrypt` 遇无前缀原样返回（兼容明文存量）；密钥解析顺序 `GAIA_SECRET_KEY` → `<数据目录>/secret.key`（不存在则生成，POSIX 0600）。
- 接入点（仅两处，收敛在服务层）：`LlmModel` 写入/读取（`api_key` 字段）；`agent_config` 读写 `llm_config` JSON 时对其中 apiKey 键值。其余代码不得自行处理密文（P-01：加解密单源）。
- 审计：`node-default` 在 auth on 下的每次明文返回写一条 `[audit]` 日志（slf4j，不含值）。

### 代码节点执行模式

| 模式 | 实现 | 语义 |
|---|---|---|
| inprocess（默认） | 现状零改动 | 引用语义、host 全开 |
| restricted | `GraalJsEngines` 增受限构建路径（默认禁 host lookup；`Context` 超时看门狗 = 调度线程 `interrupt`；循环预算用 GraalJS 内建 option） | 引用语义保留；依赖 host 的存量流需切回 inprocess（校验链给 warning） |
| subprocess | 新模块 `gaia-code-runner`：GraalJS 收紧 + stdin/stdout JSON 协议；`CodeNode.execute` 分派到 `ProcessRunner`（每节点一进程，墙钟超时 kill 进程组，进程输出上限截断） | **按值语义**（入参深拷贝、返回 JSON）；javac/Java 语言节点 v1 不支持 subprocess（GraalJS JS 节点先行），文档明示 |

- 配置：`code.execution.mode`（yml/env `GAIA_CODE_EXECUTION_MODE`）。

## 数据流

```text
登录：POST /api/auth/login → 验 bcrypt → session → Cookie(JSESSIONID)
调用：/api/** → AuthInterceptor（enabled 且非白名单）→ 401 或放行
凭证：写 LlmModel → CryptoService.encrypt → 落库密文；读 → decrypt → 调用方拿明文
沙箱：CodeNode.execute → mode 分派 → inprocess | restricted(Context) | subprocess(JSON IPC)
```

## 兼容与迁移

- DB：`gaia_user` 新表（schema.sql IF NOT EXISTS）；凭证懒加密无 schema 变更。
- 前端：`/login` 独立路由（无 AppShell）；auth off 时 `/login` 不可达、一切 UI 不出现。
- 桌面版：默认 `enabled=false` 打包配置；未来桌面设置里加开关（不在本提案）。

## 安全

- bcrypt 强度默认 10；登录失败不锁定（v1 边界，公网建议配合反代限流）——如实记录。
- 会话固定：登录成功后 `changeSessionId()`。
- `secret.key`/`GAIA_SECRET_KEY` 不进日志与错误信息（P-06，测试断言）。

## 失败处理与回滚

- 密钥丢失读取：`decrypt` 失败抛业务错误「凭证密文无法解密（密钥不匹配），请重新录入」——不返回垃圾、不崩溃启动。
- subprocess runner 启动失败：节点失败并明示「subprocess 模式不可用，检查 gaia-code-runner」，不静默降级到 inprocess（诚实失败）。
- 回滚：`enabled=false` + `mode=inprocess` + 不设 `GAIA_SECRET_KEY` = 逐项回到现状；加密数据靠前缀兼容自动退化为明文读取（无需清库）。
