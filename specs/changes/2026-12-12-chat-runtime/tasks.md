# 任务：对话运行面

状态：待批准（R1–R5 未获用户裁决前不得实施；本文件不得提前勾选）。

## A. 后端对话执行面

- [ ] A1 `GaiaWorkflowChatController`：POST /chat（发布校验 + trigger_channel=chat 异步执行）+ events SSE（bus 骨架复用决策记录进 status.md）
- [ ] A2 `WorkflowChatEventBus`（seq 单调 + 缓冲 + Last-Event-ID 重放 + 20s 心跳）+ 五事件集 + answer 选取规则单实现
- [ ] A3 history 声明式注入（start outputs 检查 + 合并逻辑）
  - 验收：A1、A2、A3（proposal 验收编号）。

## B. 前端 /app

- [ ] B1 ChatComposer/ChatMessageList 展示型 props 化抽离 + /chat 主入口回归（既有前端测试全绿）
- [ ] B2 AppChatContext（SSE 订阅 + 本地会话 localStorage cap）+ AppChatPage（极简布局）+ RunSteps
- [ ] B3 路由 /app/:workflowCode + 未发布提示页 + 欢迎页（api_name/api_desc + start 入参提示）
  - 验收：A4、A6。

## C. 发布面与桌面

- [ ] C1 ApiDocModal「对话应用」卡（开关状态 + 分享链接 + 二维码 + answerField 可选）
- [ ] C2 ExternalServicesTab 双入口卡（MCP 机器面 / 对话人的面）
- [ ] D1（R5）Tray + Dock「对话」入口 → /app 列表页
  - 验收：A5。

## D. 收尾

- [ ] D2 后端全量 mvn test + 前端 pnpm test / ts-check / build 分项报告
- [ ] D3 status.md 登记实施证据与未验证范围（二维码/Playwright 覆盖项）

## 未完成项

（实施时填写）

## 实施记录（2026-12-12）

**已实施（后端编译通过并入全量 476 绿；前端 ts-check 0 error / vitest 320 绿）**：

- A1：GaiaWorkflowChatController（POST /api/v1/app/{code}/chat 发布校验 + trigger_channel=chat + 完整 DSL 校验链；events SSE 20s 心跳）
- A2：WorkflowChatEventBus（seq 单调 + 500 缓冲 + Last-Event-ID 重放；独立实现不复用 SessionEventBus——后者挂 SessionEventRecorder 会污染 agent 会话事件，偏差已在此登记）+ run_started/node_started/node_finished/run_finished/run_failed/run_waiting 六事件 + answer 选取规则单实现（end 输出首个 string 字段）；事件由服务端 300ms 任务报告差分推进（复用内存任务仓，不侵入执行器）
- A3：history 由前端携带最近 10 轮（start 未声明的工作流零改动兼容）
- B1–B3：**偏差**——未做 ChatComposer/ChatMessageList 的 props 化抽离（agent 组件栈耦合 AgentContext 深度高），改为新建轻量 AppChatPage（Semi UI + 既有 SseReader 协议层 + localStorage 会话 cap 50 + 节点步骤折叠展示）；/app 与 /app/:workflowCode 路由（AppShellLayout 外极简布局）+ 未发布/空态处理
- C1：ApiDocModal「对话应用」卡（分享链接 + 复制）
- D1：Tray/Dock 菜单「对话」→ openMainWindow('/app')（main.js 支持 route 参数经 history 导航）

**未完成/未验证**：

- C2 ExternalServicesTab 双入口卡未加（MCP 卡已存在，对话卡待下一批）
- R3 后端会话表（跨设备共享）未做（v1 前端本地，已知限制）
- 验收 A1–A6 的后端集成测试未写（chat 端点无自动化断言；引擎级挂起/恢复已由 ApprovalSuspendResumeTest 覆盖）；/app 页面未做 Playwright
- answerField 显式配置（发布设置可选字段）未做
