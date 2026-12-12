# 提案：安全基线（管理面登录 + 凭证加密 + 代码节点执行加固 + CORS 收紧）

- 状态：**已批准（2026-12-12 用户裁决：R1 = P1+P2 全量加密；R2 = 默认关闭）**，实施排期在第二步，不在 2026-12-12 首批三件内
- 日期：2026-12-12
- 视觉稿：[prototype/security-baseline.html](../../../prototype/security-baseline.html)（登录页 / 安全设置页签 / 凭证脱敏三视图，可交互）
- 关联路线图：第二步「解锁公网」。前置依赖：无（与其他提案解耦；MCP/模板导入端点在其落地后需复评鉴权面）。

## 问题（经代码核实）

1. **管理面全裸奔**：`ApiKeyWebConfig.java:19-22` 只拦截 `/api/v1/wf/**` 与 `/mcp/gaia/**`；全部管理端（`/api/workflow`、`/api/workflow-version`、`/api/agent/models`、`/api/admin/agent-config`、模板 CRUD、测试用例…）与数据面 `POST /api/execute/{workflowCode}`（**无 key 即可执行任意已发布工作流**，`GaiaWorkflowExecuteController.java`）零鉴权、无 Spring Security、无 Filter。CORS `allowedOriginPatterns("*") + allowCredentials(true)` 全开（`CorsConfig.java:15-27`）。**公网暴露不可用**是比竞品更靠前的硬边界。
2. **凭证明文三处**：`llm_model.api_key` 列明文（`schema.sql:180-196`）；`agent_config.llm_config` JSON 明文；llm 节点 `inputsValues` 明文随版本落库（`LlmNode.java:177-186`）。`GET /api/agent/models/node-default` 无鉴权返回明文 key（`ModelConfigController.java:89-99`）。
3. **代码节点无隔离**：GraalJS `allowHostAccess(ALL) + allowHostClassLookup(->true)`（`GraalJsEngines.java:60-71`）等价任意 Java 类可达，无超时、无资源限制；javac 进程内编译。与「多人使用/公网」不兼容。

## 需裁决项（与既有决策的冲突，批准本提案即裁决）

| # | 冲突 | 选项 |
|---|---|---|
| R1 | 2026-10-25 凭证策略：AI 生成时填入、无运行时注入（status.md 记录）。加密**存储层**不等于运行时注入，但节点 `inputsValues` 内嵌凭证加密会改变编辑器/校验/AI 读取多个接缝 | **4B-P1（推荐）**：先加密 `llm_model`/`llm_config` 两张存储表 + 端点治理，节点内嵌凭证保持明文但纳入登录保护；**4B-P2**：`inputsValues` 凭证字段一并密文化（落库/读取双向转换，改动面更大） |
| R2 | 登录默认态：桌面/本机场景强登录是体验倒退 | 推荐 **默认关闭（本地信任），部署显式开启**（compose env 一行）；桌面版未来可选开启 |

## 拟议范围

### A. 管理面登录（单管理员）

1. 新表 `gaia_user`（v1 单行管理员：username、bcrypt password_hash）；首次以 `GAIA_AUTH_ENABLED=true` 启动且无用户时，从 `GAIA_ADMIN_USER`/`GAIA_ADMIN_PASSWORD` 引导创建（P-06：密码不落日志/不进样例）。
2. 端点：`POST /api/auth/login`、`POST /api/auth/logout`、`GET /api/auth/status`；会话用 Servlet Session（内存态，重启失效——v1 边界明示）。
3. 新 `AuthInterceptor`：`gaia.auth.enabled=true` 时拦 `/api/**`，白名单 = `/api/health`、`/api/auth/**`、`/api/v1/wf/**`（工作流级 key 自治）、`/mcp/**`（实例 key 自治）；**`/api/execute/**` 纳入登录面**（堵「无 key 执行」旁路）。`enabled=false` 时拦截器直通，行为与现状完全一致。
4. 前端：`request()` 收到 401 → 跳 `/login`（带 returnTo）；登录页 + UserMenu 显示账号与「退出登录」；auth 关闭时不出现任何登录 UI。

### B. 凭证加密存储（P1 范围 = 两张存储表）

1. 密钥：`GAIA_SECRET_KEY`（hex/base64 32B）优先；未配置时自动生成 `<数据目录>/secret.key`（0600）。文档明示：**丢失即密文不可恢复，需重录 key**。
2. 算法 AES-256-GCM，密文带 `enc:v1:` 前缀标记；加解密收敛在 LLM 配置服务层（写入加密、读取解密），调用方无感知。
3. 明文 key 返回治理：`GET /api/agent/models/node-default` 在 auth 开启时要求管理员会话（并写审计日志一条）；auth 关闭（本地）行为不变——因为节点 `inputsValues` 预填依赖它（见 R1；P2 若批准，预填改从加密层解密提供，该端点可改脱敏）。
4. 兼容迁移：启动时对存量明文值**懒加密**（读到明文→加密回写）；回滚 = 配置关闭加密读（前缀判定自动兼容明文）。

### C. 代码节点执行加固（三档可配，默认不变）

`code.execution.mode = inprocess（默认，现状） | restricted | subprocess`：

1. `restricted`：GraalJS 收紧——默认禁 `allowHostClassLookup`（纯 JS 语义）、`HostAccess` 降为显式白名单、新增执行超时（Context 中断看门狗）与循环预算。**保留 Map 引用语义**（入参直传现状），既有依赖 host 访问的存量工作流需手动切回 `inprocess`——切换提示由校验链 warning 给出。
2. `subprocess`：独立 runner（新模块 `gaia-code-runner`，GraalJS 同样收紧）按节点执行：stdin/stdout 全 JSON、墙钟超时 kill、无宿主类路径。**语义变化明示：入参/返回按值深拷贝，节点内修改入参不再外溢**（现状 `DynamicCompileNode.java:60-67` 的引用语义仅在 inprocess/restricted 保留）。
3. 沙箱不是默认：本提案只提供**选项与文档**，默认行为零变化（P-04 不静默改既有行为）。

### D. CORS 收紧

`gaia.cors.allowed-origins`（逗号分隔；默认空 = 仅同源）；桌面版与本地 dev 走既有通道不受影响；`allowCredentials` 仅在显式配置白名单时开启。

## 非目标

- 多用户/RBAC/SSO/审计报表（企业能力后置；v1 单管理员 + 单条审计日志）。
- HTTPS 终止（属部署层，nginx/compose 文档说明）。
- 密钥轮换（KMS/双密钥过渡）。
- Node/前端依赖安全扫描流水线。

## 影响的规则编号

- P-06（本提案主原则）：凭证不落日志/样例；各检查项如实分级报告。
- 修订 2026-10-25 凭证策略的**存储层**（运行时注入依旧不做）——即「需裁决项 R1」。
- NC-05：`/api/execute` 纳入登录面属「资源与权限」层的落地，不改校验链文本。
- 不改变 NC-01~NC-04、NC-06~NC-10。

## 设计

详见 [design.md](design.md)。

## 验收方案

| # | 验收项 | 命令/方法 |
|---|---|---|
| A1 | 拦截矩阵 | 后端单测：enabled=true 时 `/api/workflow/list` 401 → 登录后 200；白名单四类路径不受影响；enabled=false 全放行（现状回归） |
| A2 | 引导创建 | 单测：首启 + env 注入 → gaia_user 一行、密码为 bcrypt；密码不出现于日志（断言输出） |
| A3 | 前端 401 流 | vitest：401 → 跳 /login 带 returnTo；登录成功回跳 |
| B1 | 加解密闭环 | 单测：写入→密文前缀落库；读取→明文；错 key 读取→明确报错不返回垃圾数据 |
| B2 | 懒迁移 | 单测：存量明文行首次读取后回写密文 |
| B3 | node-default 门禁 | 单测：auth on 无会话 401、有会话明文 + 审计一行；auth off 行为不变 |
| C1 | restricted 模式 | 单测：host 访问被拒（样例代码）、超时中断（看门狗触发）、引用语义保留 |
| C2 | subprocess 模式 | 单测：入参/返回值序列化闭环、超时 kill 进程组、按值语义断言；集成冒烟：真实代码节点跑通 |
| D1 | CORS | 单测：默认无白名单时跨源预检不放行；配置后放行 |
| E1 | 浏览器端到端 | 登录→建流→发布→调用 全链人工走查（auth on 与 off 双模式），未验证项如实列出 |

## 批准依据

用户 2026-12-12 指示「其余部分先做方案与验收方案，确认后执行」；本提案为该指示下产出，待用户确认后进入 tasks.md 实施。
