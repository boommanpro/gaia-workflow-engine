# 设计：触发器体系扩展（Webhook + 桌面快捷运行）

## 接口

### 表

```sql
CREATE TABLE IF NOT EXISTS workflow_webhook (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workflow_code VARCHAR(64) NOT NULL,
  name VARCHAR(128) NOT NULL,
  token VARCHAR(80) NOT NULL UNIQUE,          -- "wh-" + UUID
  mode VARCHAR(16) DEFAULT 'async',           -- async | sync
  secret VARCHAR(128),                        -- 可空；非空则要求 HMAC 头
  inputs_json TEXT,                           -- 默认入参（深合并基底）
  status VARCHAR(16) DEFAULT 'enabled',
  last_run_task_id VARCHAR(64),
  last_run_status VARCHAR(32),
  last_error TEXT,
  created_at / updated_at ...
);
CREATE INDEX IF NOT EXISTS idx_webhook_token ON workflow_webhook(token, status);
```

- 实体/Mapper/Service 落 gaia-workflow-infra（对齐 `WorkflowSchedule` 组织）。

### 端点

| 方法 | 路径 | 鉴权 | 说明 |
|---|---|---|---|
| POST | `/api/v1/hook/{token}` | token 本身 | 触发入口；可选 `X-Gaia-Signature` |
| GET/POST/PUT/DELETE | `/api/webhook/list\|create\|update\|delete\|toggle\|regenerate-token` | 登录面（auth on 时）| 管理面，风格对齐 `/api/schedule` |
| POST | `/api/desktop/quick-run` | 登录面 | body `{workflowCode}`；channel=desktop |

- **webhook 配置管理端点归属登录面**（`AuthInterceptor` 的 `/api/**` 覆盖，无需白名单）；`/api/v1/hook/**` 加入 `AuthInterceptor` 白名单（token 自治，同 `/api/v1/wf/**` 待遇）。

### 签名校验

```
X-Gaia-Signature: sha256=<hex(HMAC_SHA256(secret, rawBody)))
```

- rawBody 用 `ContentCachingRequestWrapper` 或读一次缓存（实现取最小侵入方案），校验失败 401；无 secret 配置时忽略该头。

### 执行链路（复用既有范式）

```text
hook → token 查配置 → 入参 = deepMerge(inputs_json, body) 
     → async: 异步池投递（WorkflowTaskService.runWorkflow, triggerChannel="webhook"）→ 202 {executionId}
     → sync : 同步 execute → 200 {success, data}
     → 落 workflow_run(trigger_channel, webhook_id) → 回写 last_run_*
quick-run → current version 默认入参（mergeDefaultInputs 同源抽取共享）→ async → {executionId}
```

- `mergeDefaultInputs` 从 `WorkflowSchedulerService` 抽为共享静态（schedule/webhook/quick-run 三方复用，P-01/P-07）。
- `workflow_run.trigger_channel` 新枚举值 `webhook`、`desktop`（列已存在，无迁移）。

## 数据流

无外部服务依赖；唯一新外部交互是入站 HTTP hook。

## 兼容与迁移

- 新表 + migrator 无涉（全为新表）；`gaia_workflow.quick_run` 若采纳（实施时定）走 `SqliteColumnMigrator` 补列。
- 既有定时任务页/端点零改动；自动化中心为页面层 Tab 重组。

## 安全

- token 强度 `wh-` + UUIDv4；URL 即凭据的固有风险（日志泄漏 URL）如实记录，文档建议反代隐藏。
- HMAC 校验失败计数进入 last_error；签名比较用常量时间比较。
- 日志：只记 `token` 前 8 位（`wh_xxxxx…`），不记 body 全量（body 可能含业务敏感——`workflow_run` 入参照常落库，与现有执行记录同口径）。

## 失败处理与回滚

- webhook 投递时工作流无生效版本：409 明示（对齐 schedule fire 的解析失败处理）。
- 异步池满：任务排队（现有池行为），响应仍 202——文档记录该过载语义。
- 回滚：删端点与表即可；quick-run 列无害保留。
