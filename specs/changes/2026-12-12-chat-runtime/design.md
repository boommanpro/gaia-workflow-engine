# 设计：对话运行面

## 接口

### 新增端点（`GaiaWorkflowChatController`，base `/api/v1/app`）

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/v1/app/{code}/chat` | body `{message, sessionId?}`；校验 status=1 → 异步执行（trigger_channel=chat）→ `{executionId}` |
| GET | `/api/v1/app/{code}/chat/{executionId}/events` | SSE：`id`=seq 单调、`Last-Event-ID` 重放、20s comment 心跳 |
| GET | `/api/v1/app/{code}/chat/list` | 该工作流的本地会话元信息（v1 由前端 localStorage 自持，此端点仅返回运行历史摘要，可选） |

- 执行复用 `WorkflowTaskService.runWorkflow` 通道（trigger_channel="chat"，与 schedule 同模式）；执行前走完整校验链（NC-05 同款，无旁路）。
- SSE bus：新建 `WorkflowChatEventBus`，帧语义/seq 分配/缓冲/重放复用 `SessionEventBus` 的实现模式（提取共用基类或同构新类，实施时按最小侵入选择并在 status.md 记录）。

### 事件集（v1，事件级非 token 级）

```text
run_started   {executionId, workflowCode}
node_started  {nodeId, nodeType, title}
node_finished {nodeId, status, timeCostMs}
run_finished  {outputs: {...最终 end 节点结果}, answer: string}   // answer = 对话态展示的最终文本（end 输出的首选文本字段）
run_failed    {error}
```

- `answer` 的选取规则单一实现：end 输出中第一个 string 类型字段 > 显式配置 `answerField`（发布设置可选）——避免前端各猜各的（P-01）。

## 数据流

```text
发送消息（/app 页）
  → POST /chat：history 自动注入（start 声明 history 数组型入参时，前端携带最近 N 轮 [{role, content}]，默认 10，可配）
  → 异步池执行 workflow_run(trigger_channel=chat)
  → 节点事件 → WorkflowChatEventBus（seq 单调，500 条缓冲）
  → GET /events（sse-client 重连 + Last-Event-ID 精确补投 + 60s 看门狗，协议层复用）
  → run_finished.answer 渲染为助手消息
```

- history 注入位置：后端组装 start 入参时检查该版本 start 节点 outputs 声明（与 `/mcp/invoke` 的 inputSchema 派生同源逻辑）——声明了才注入，前端也携带；后端以前端携带为准做合并（防重复注入）。

## 前端结构

```text
/app/:workflowCode                    （App.tsx 新增顶层 Route，AppShellLayout 之外）
  AppChatPage
    ├─ AppChatContext（新，轻量：SSE 订阅 + 消息列表 + 发送；不接 AgentContext/sessionRuntime）
    ├─ ChatComposer（props 化：onSend / disabled / placeholder 注入）
    ├─ ChatMessageList（props 化：messages / 渲染 slot 注入；Markdown/theme 直接复用）
    └─ RunSteps（新，轻量：node_started/finished 折叠显示，样式借 ToolSteps）
```

- props 化抽离 = 把组件内 `useAgent/useRuntime` 调用改为 props 注入（展示逻辑不动），`/chat` 主入口以现有 hooks 包装传入——行为零变化由前端既有测试兜底（回归项）。
- 本地会话：`localStorage.gaia_app_chat_{code}`（cap 50 条/会话，超限折叠）；`sessionId` 仅前端概念，运行记录仍每次独立 executionId 落库。

## 发布面

- `ApiDocModal` 增「对话应用」卡：状态（跟随已发布/下架）、分享链接（`{origin}/app/{code}`）、复制/二维码按钮、`answerField` 可选配置（写入 gaia_workflow_api 现有 JSON 列，如 request_schema 平级的 chat_config，免新增列）。
- `ExternalServicesTab` 顶部并列两个入口卡：MCP 端点（机器）｜ 对话链接（人）。

## 桌面

- `tray.js` 菜单项「对话」→ `openMainWindow('/app')`（openMainWindow 已支持带路由参数扩展，`main.js:137-153` 现成入口）；Dock 菜单同步。
- 不新增窗口与 IPC（R5）；apiBaseUrl 决策链（prepare→argv→localStorage→apiConfig）对新路由天然生效。

## 兼容与迁移

- 无 DB schema 变更（chat_config 走既有 JSON 列；trigger_channel 为既有列新枚举值）。
- 未发布工作流访问 /app → 404 + 「未发布」提示页；publish/unpublish 即时生效（同 MCP 工具面）。
- `/chat` 建流入口零改动。

## 安全

- 鉴权跟随本地信任模式（现状与 `/api/execute` 同暴露面）；security-baseline 登录开启后 /app 端点纳入登录面（该提案已声明「MCP/模板导入端点落地后复评鉴权面」，/app 一并复评）。
- message 长度上限（如 20k 字符）+ 执行并发上限沿用异步池既有约束；不新增输入白名单逻辑（与 execute 同校验链）。

## 失败处理与回滚

- 执行失败：SSE `run_failed` + 运行历史 FAILED 可查；前端消息卡片显示错误摘要（复用 run-failure 工具）。
- SSE 断连：sse-client 重连补投（协议层现成）；事件缓冲溢出（>500 条）走快照兜底（SessionEventBus 同模式）。
- 回滚：移除 Controller/路由/发布卡；workflow_run 中 trigger_channel=chat 的历史记录保留无害。
