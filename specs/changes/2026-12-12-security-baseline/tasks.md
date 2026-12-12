# 任务：安全基线

状态：已批准（2026-12-12 用户裁决 R1=P1+P2 全量、R2=默认关闭）；A/B/D 已实施并真机验证，C 记录架构结论待下一批。

## A. 登录体系（裁决 R2：默认关闭、部署显式开启）——已实施

- [x] A1 `gaia_user` 表 + bcrypt（spring-security-crypto 单依赖，不引全家桶）+ env 引导创建（`AuthBootstrap`：缺 env 时 fail-loud 拒绝启动）
  - 验收：真机 48081（GAIA_AUTH_ENABLED=true + env）首启引导创建成功；DB 查证 `admin / $2a$10$… / 60 字符`，无明文；AuthControllerTest bootstrap 两态通过。
- [x] A2 `AuthController` 三端点（login/logout/status）+ `changeSessionId()` 会话固定防护 + 失败统一 BAD_CREDENTIALS 防枚举
  - 验收：真机矩阵 A4/A5/A8（错误密码统一文案、登录成功、登出后 401）；AuthControllerTest 5 例。
- [x] A3 `AuthInterceptor` 拦截矩阵（/api/**，白名单 health/auth/wf/mcp 四类；`/api/execute/**` 纳入登录面堵旁路）
  - 验收：真机 A1（管理面 401 UNAUTHORIZED）、A2（/api/execute 401 旁路已堵）、A6（登录后 200）；AuthInterceptorTest 4 例。
- [x] A4 前端：`/login` 独立路由（无外壳，对齐视觉稿视图①）+ 双 API client 401 UNAUTHORIZED 闸门跳转（utils/auth-gate 共享）+ UserMenu 账号区（enabled 且已登录显示账号 + 退出登录）
  - 验收：`pnpm ts-check`、lint 0 error、前端全量 56 文件 320 用例通过。
  - 浏览器真实登录流走查：**未完成**（需要 GAIA_AUTH_ENABLED=true 的前端联调会话，真机 API 层已全矩阵验证）。

## B. 凭证加密（裁决 R1 = P1+P2 全量）——已实施

- [x] B1 `CredentialCrypto`（infra 静态工具：AES-256-GCM + `enc:v1:` 前缀 + 幂等 + GAIA_SECRET_KEY→`gaia.secret.file` 属性→数据目录 `gaia_secret.key`(0600) 密钥链；解密失败抛业务可读错误不返垃圾）
  - 验收：CredentialCryptoIntegrationTest（往返/幂等/篡改可读报错/空占位不加密）。
- [x] B2 存储侧密文化（P2 落库 + P1 两表）：
  - 版本落库唯一入口 `WorkflowDslApplyService.apply`（diff 基准先解密对齐明文口径再落密文）
  - 会话草稿镜像 `SessionWorkflowStore.syncDraft`
  - `llm_model.api_key`：模型管理写入（ModelConfigController）+ 种子（AgentDataSeeder）
  - `agent_config`（llm_config / provider_config）configData.apiKey：AgentConfigController save/import 统一钩子（AgentConfigCredentialCrypto）
  - 读取出口解密：版本 list/get 端点（编辑器所见保持明文，体验不变）+ AgentModelConfigService 解析漏斗（fromEntry/llm_config）+ AgentProviderConfigService + 探活/掩码（safeDecrypt 兜底）
  - 执行侧兜底：LlmNode.parseValue（enc:v1: → 解密；无前缀原样，存量明文零迁移兼容）
- [x] B3 node-default 明文返回门禁：auth on 时经 AuthInterceptor 需管理员会话（/api/** 覆盖，零额外代码）；auth off 行为不变
  - 验收：CredentialCryptoIntegrationTest.applyServiceStoresCiphertextAndDiffsOnPlaintext（落库密文/不含明文/读取还原/执行侧解密同源四断言）；AgentDataSeederLlmModelTest 更新到密文契约；存量明文兼容由 decrypt 无前缀原样保证（无需迁移脚本）。
  - 审计日志（node-default 明文返回写一条 [audit]）：**未完成**，列为后续增量。

## C. 代码节点执行加固——待下一批（架构结论已查明）

- [ ] C1 `restricted` 模式：**架构接缝结论**——`GraalJsEngines.resolve()` 是共享静态 ScriptEngine（服务发现 + CCL fat-jar 修复），Context 选项在创建时固化，per-exec 超时中断需要改为「每次执行独立 Context」——这会触及 JsFunExecNode/DynamicCompileNode 执行路径与 CCL 修复假设，不宜与 A/B/D 同批混入。下一批按「独立 Context per 执行 + 超时看门狗 + host 关停」整体设计实施。
- [ ] C2 `subprocess` 模式（`gaia-code-runner` 模块）：随 C1 一同（JSON IPC、按值语义）。

## D. CORS 与收尾

- [x] D1 `gaia.cors.allowed-origins`：默认空 = 不注册 CORS 映射（仅同源）；白名单非空才开 allowCredentials；「* + credentials」组合不再提供（CorsConfig 重写）
  - 验收：编译 + 默认路径真机（48080/48081 全部接口在本轮 curl/浏览器走查中正常，dev 代理同源不受影响）。专项 CORS 预检矩阵单测：**未完成**，列为后续增量。
- [ ] D2 部署文档（compose 开启 auth 最小示例）
- [x] D3 status.md 登记实施证据（2026-12-12 条目）

## 真机验证记录（2026-12-12，双实例）

- 48080（默认关闭）：`/api/workflow/list` 无会话 200（本地直通与关闭前一致）；`/api/auth/status` = `{enabled:false}`。
- 48081（GAIA_AUTH_ENABLED=true + GAIA_ADMIN_*）：A1 管理面无会话 401 UNAUTHORIZED；A2 `/api/execute` 旁路 401；A4 错误密码统一 `BAD_CREDENTIALS`；A5/A6 登录成功 → 管理面 200；A8 登出 → 401；数据面 `/api/v1/wf/{code}` 凭 X-API-Key 无会话 200（Key 自治不受登录影响）；`/mcp/invoke` tools/list 本地信任放行；`gaia_user` 存 bcrypt hash（$2a$10$）；`gaia_secret.key` 0600 自动生成。

## 未完成项

- A4 浏览器真实登录流走查（auth on 前端联调）；node-default 审计日志；CORS 预检矩阵单测；C1/C2（下一批）；D2 部署文档。
