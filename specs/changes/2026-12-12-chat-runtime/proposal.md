# 提案：对话运行面（已发布工作流的对话入口：Web /app + 桌面对话）

- 状态：**待批准**
- 日期：2026-12-12
- 视觉稿：[prototype/chat-runtime.html](../../../prototype/chat-runtime.html)（发布开关 / Web 对话页 / 桌面入口，可交互）
- 关联路线图：PC 端与云服务共用的运行面。定位：建流是对话式的，运行也该有对话面——「和你搭好的工作流聊天」。与 2026-12-12-workflow-mcp-tools（MCP 面向 Agent）互补：MCP 是机器调用面，/app 是人的使用面。

## 问题（均经代码核实）

1. **运行没有对话面**：已发布工作流的对外面只有程序化调用——REST `POST /api/v1/wf/{code}`（X-API-Key）与（提案中的）MCP；普通使用者（不用 Agent、不写 curl）没有任何入口。建流侧 `/chat` 是对话式，运行侧却是 API——体验断裂。
2. **后端无流式执行形态**：`WorkflowExecutor` 接口只有同步 `execute(schema, inputs) → Map`（`WorkflowExecutor.java:22`），无流式/异步/SSE 形态；全部 controller 无 chat/conversation 命名的工作流对话端点——「对话式运行工作流」后端侧最大缺口。
3. **前端可复用但有耦合**：chat UI 组件族（`ChatComposer.tsx`/`ChatMessageList.tsx`/`AskCard`/Markdown/CHAT theme）与 `AgentContext`/`sessionRuntime`（agent 自治 run 语义：tool_call/plan/document/ask_request）一体（`ChatComposer.tsx:20-21`）；协议层完全可复用——`SseReader` 通用解析、`sse-client.ts` 重连 + Last-Event-ID 精确补投 + 60s 看门狗、后端 `SessionEventBus`（seq 单调 + 500 条缓冲 + 20s 心跳，`SessionEventBus.java:120-238`）。
4. **发布面现成**：`gaia_workflow_api` 已有 status 0/1（`GaiaWorkflowApi.java:44-46`）、ApiDocModal 发布/下架 UI（`ApiDocModal.tsx:99-117`）——对话应用开关挂在同一发布面上，不新建发布模型。
5. **桌面单窗口、零 IPC**：仅一个 BrowserWindow（`main.js:64,74-88`）、无 ipcMain/contextBridge、Tray mac-only——对话入口 v1 走主窗口路由，不新增窗口基建（与 HITL R6 合并决策独立小窗）。

## 拟议范围

### A. 后端：对话式执行面

1. 新端点组（与 API invoke 并列，独立 Controller）：
   - `POST /api/v1/app/{code}/chat`：body `{message, history?}` → 校验已发布（gaia_workflow_api.status=1）→ 异步执行（复用异步池，`workflow_run.trigger_channel="chat"`）→ 返回 `{executionId}`。
   - `GET /api/v1/app/{code}/chat/{executionId}/events`：SSE（seq 单调 + Last-Event-ID 重放 + 20s 心跳，复用 `SessionEventBus` 骨架新建轻量实例）；事件集：`run_started / node_started / node_finished / run_finished(finalOutput) / run_failed`。
2. **执行语义（R1）**：一条消息 = 一次工作流执行，start 入参 `message`；若 start 节点声明了 `history`（数组类型）入参，自动注入最近 N 轮对话（默认 10 轮，可配置）——未声明的工作流零改动兼容。token 级流式不做（llm 节点引擎无流式形态，另案）。
3. **鉴权（R4）**：跟随现状本地信任模式；security-baseline 登录开启后纳入登录面。不复用每工作流 X-API-Key（那是机器调用凭据）。

### B. 前端：/app/:code 对话页

1. 独立顶层路由 `/app/:workflowCode`（AppShellLayout 之外的极简布局——面向使用者，无 AppRail/编辑器导航）。
2. UI 复用方式（R2）：ChatComposer/ChatMessageList 展示型抽离（数据获取经 props 注入），新建轻量 `AppChatContext`（SSE 订阅 + 会话本地状态），不复制组件、不接 AgentContext。
3. 会话存储（R3）：v1 前端本地（localStorage 按 code 分组）；运行记录本身落 `workflow_run`（trigger_channel=chat），运行历史可查可回放。已知限制：跨设备不共享会话。
4. 欢迎页展示工作流名称/描述 + start 入参提示（取自发布面 api_name/api_desc）。

### C. 发布面：对话应用开关

`ApiDocModal` 增「对话应用」区块：开关（复用 status，不新增状态字段——「已发布即含对话入口」）+ 分享链接展示（`{origin}/app/{code}`，一键复制）+ 二维码（局域网分享场景）。ExternalServicesTab 同步展示对话入口（与 MCP 端点并列：机器面 / 人的面）。

### D. 桌面入口（R5）

Tray 菜单加「对话」项 → 主窗口路由 `/app`（无 code 时显示已发布工作流选择列表）；Dock 菜单同步。不新增 BrowserWindow（第二窗口基建与 HITL 审批小窗合并为后续批次统一决策）。

## 需裁决项

| # | 裁决 | 选项 |
|---|---|---|
| R1 | 执行语义 | **推荐**：消息=一次执行（事件级流式）+ history 声明式注入 / token 级流式（需 llm 节点流式改造，后置另案） |
| R2 | UI 复用 | **推荐**：展示型组件 props 化抽离 / 复制独立组件（漂移风险，违反 P-01 精神） |
| R3 | 会话存储 | **推荐**：v1 前端本地（运行记录照常落库） / v1 即建后端会话表（范围 +30%） |
| R4 | 鉴权 | **推荐**：跟随本地信任 + 登录面 / 一律要求 X-API-Key（对人是坏体验） |
| R5 | 桌面入口 | **推荐**：主窗口路由 /app / 独立 Tray 小窗（需第二 BrowserWindow + IPC 基建，与 HITL R6 后续批次合并） |

## 非目标

- token 级流式（llm 节点流式改造另案）。
- 后端会话表 / 跨设备会话同步。
- 访客权限体系、匿名限流（登录面由 security-baseline 统一解决）。
- IM 渠道对话（飞书/企微 bot，webhook 落地后另案）。
- 多模态输入（图片/文件上传；attachments 基建存在但 v1 不接）。

## 影响的规则编号

- 不新增节点类型，NC-01~NC-10 不变；`trigger_channel="chat"` 沿用既有触发通道模式（schedule 同款）。
- P-01：chat 事件协议单一实现（后端 bus + 前端 sse-reader 共用帧语义），不另写第二套解析。
- NC-05 相关：对话入口执行走与 `/api/execute` 相同的校验链（结构→字段→节点语义），无旁路。

## 设计

见 [design.md](design.md)。

## 验收方案

| # | 验收项 | 命令/方法 |
|---|---|---|
| A1 | 对话执行闭环 | 集成测试：chat → 执行 → events 终态 → 最终输出正确；未发布工作流 404/错误码区分 |
| A2 | history 注入 | start 声明 history 的工作流收到最近 N 轮；未声明的工作流不受影响 |
| A3 | SSE 协议 | Last-Event-ID 断线重放断言（复用 sse-client 测试模式）；心跳不误判 |
| A4 | /app 页面 | 手动/Playwright：发布开关 → /app 对话 → 消息 → 执行事件 → 结果渲染；未发布提示 |
| A5 | 桌面入口 | Tray「对话」→ /app 列表 → 选择 → 对话（mac 人工记录） |
| A6 | 回放一致 | chat 触发的运行在运行历史/画布回放可见（trigger_channel=chat 标记） |

## 批准依据

用户 2026-12-12 对「AI 时代云服务与 PC 端基础设施」方向认可并指示出技术方案拍板后执行；R1–R5 拍板后进入 tasks.md 实施。
