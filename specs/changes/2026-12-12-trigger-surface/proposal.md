# 提案：触发器体系扩展（Webhook 触发 + 桌面快捷运行）

- 状态：**待批准**
- 日期：2026-12-12
- 视觉稿：[prototype/trigger-webhook.html](../../../prototype/trigger-webhook.html)（自动化中心 · Webhook 页签，可交互）、[prototype/desktop-quick-actions.html](../../../prototype/desktop-quick-actions.html)（桌面快捷运行面板 + Tray，可交互）
- 关联路线图：第三步「触发面」+ 第四步「PC 本地触发面」的前半部分。

## 问题（经代码核实）

- 触发面现状 = 定时（`workflow_schedule` 表 + 15s 扫描循环 + `trigger_channel="schedule"`）+ 手动（编辑器试跑 / `/api/v1/wf` API）。**「任何事件点燃一条流」缺事件入口**：外部系统（监控告警、表单提交、IM bot、CI）无法回调 Gaia。
- 桌面版已有常驻形态（Tray + 开机自启 + 后端常驻），但**没有任何本地触发能力**——常驻价值未被利用。

架构参照（后端调研结论）：触发器扩展的既定范式 = 「配置表 + 入口/扫描 + `workflow_run.trigger_channel` 标记 + 复用 `WorkflowTaskService.runWorkflow`」——webhook 1:1 套用（去 cron/next_fire_time/CAS，加 token 鉴别与可选签名校验）。

## 拟议范围

### A. Webhook 触发（服务端）

1. 新表 `workflow_webhook`：id、workflow_code、name、token（`wh-` + UUID，URL 鉴别凭据）、mode（`async` 默认 / `sync`）、secret（可选，HMAC-SHA256 签名校验）、inputs_json（默认入参）、status、last_run_*（沿用 schedule 表的运行回执列风格）。
2. 端点 `POST /api/v1/hook/{token}`：
   - token 查配置（status=1）；未命中 404（不区分「不存在/停用」防枚举）；
   - body JSON 与 `inputs_json` 深合并（body 优先）→ start 入参；
   - `async`：投递后立即 `202 {executionId}`（复用工作流异步执行池）；`sync`：与 `/api/v1/wf` 同语义阻塞返回结果；
   - 可选 HMAC：配置了 secret 则要求 `X-Gaia-Signature: sha256=<hex(hmac(secret, body))>`，不符 401；
   - 落 `workflow_run`（`trigger_channel="webhook"`）+ 失败也落运行记录（与 schedule 对账风格一致）。
3. 防滥用边界（如实记录）：token 即凭据，无内置限流；公网场景建议反代限流；签名校验防伪造但不防重放（v1 不做 nonce，Future 记录）。
4. 管理 API：list/create/update/delete/toggle + 重新生成 token（风格对齐 `/api/schedule` 控制器）。

### B. 自动化中心页（升级既有定时任务页，不建平行页）

1. 导航「定时任务」升级为「自动化」；页面加一级 Tab：**定时任务｜Webhook**（Semi Tabs，`AutomationsManagement` 现有表格/弹窗/抽屉全部保留为定时任务 Tab 内容）。
2. Webhook Tab：表格列 = 名称｜目标工作流｜URL（掩码 token，点击复制完整）｜模式｜最近结果｜开关｜操作；新建/编辑弹窗含 secret 可选框与默认入参表单（从 start outputs 派生，与定时任务弹窗同源逻辑）。
3. URL 复制注意基址：展示用 `getAbsoluteApiUrl`（前端既有工具）拼完整回调地址。

### C. 桌面快捷运行（本地触发第一档）

1. 全局快捷键（默认 `⌥⌘G`，可在桌面设置改）唤起**快捷运行面板**：无边框小窗，列出被标记「快捷」的工作流（新列 `quick_run INTEGER DEFAULT 0` 于 `gaia_workflow`，或改用现有偏好机制——实施时按最小侵入定，倾向加列+ migrator），回车即以**默认入参**运行。
2. 新端点 `POST /api/desktop/quick-run {workflowCode}`：current version 默认入参合并（复用 `WorkflowSchedulerService.mergeDefaultInputs` 同源逻辑）→ 异步执行（channel=`desktop`）→ 返回 executionId；桌面壳内跳转编辑器/产物页可看进度。
3. Tray 菜单加「快捷运行…」入口；运行完成走系统通知（Electron Notification）。
4. 文件监视、剪贴板、选中文字触发 → **Future 记录不做**（一次只引入一种本地触发，验证使用率后再扩）。

## 非目标

- IM 渠道触发（飞书/企微/Slack/Telegram）——依赖各平台机器人配置，另案。
- 事件订阅总线/内部事件触发（如「工作流 A 完成触发 B」）——另案。
- 队列化 webhook（洪峰缓冲）——执行规模化已按用户决策剔除，webhook 走现有异步池，过载行为 = 池满排队，如实记录。
- webhook 重放保护 nonce、限流。

## 影响的规则编号

- P-01：默认入参派生与调度器同源（start outputs 单一事实）。
- P-03：webhook 入参与手动/定时/API 调用走同一执行校验链（`WorkflowTaskService.runWorkflow`）。
- P-06：secret/token 不落日志；日志只记 token 前 8 位（对齐 `api_key_prefix` 惯例）。
- 不改变 NC-01~NC-10（无新节点类型——触发是工作流级配置，与定时任务同层）。

## 设计

详见 [design.md](design.md)。

## 验收方案

| # | 验收项 | 命令/方法 |
|---|---|---|
| A1 | 生命周期 | 单测：create→token 生成→toggle→delete；重生成 token 后旧 token 404 |
| A2 | 执行链路 | 单测：async 202 + workflow_run 落 channel=webhook；sync 阻塞返回；入参合并顺序（默认 < body） |
| A3 | 签名 | 单测：无 secret 直通；有 secret 缺头/错签 401、对签通过 |
| A4 | 防枚举 | 单测：不存在与停用 token 均 404 |
| B1 | 自动化中心 Tab | vitest：双 Tab 渲染、webhook 表格条目数 = API 返回数、复制按钮内容含完整 URL；`pnpm ts-check`/`lint` |
| B2 | 定时任务无回归 | 既有定时任务交互 vitest 全量通过 |
| C1 | quick-run 端点 | 单测：默认入参合并、channel=desktop、无该工作流报错 |
| C2 | 快捷面板 | 桌面 e2e 新场景：快捷键唤起→列表渲染→回车触发后端调用断言（CI mac 跑） |
| C3 | 浏览器端到端 | webhook 全链人工走查：建 hook → curl 带/不带签名 → 运行历史可见（未验证项如实列出） |

## 批准依据

用户 2026-12-12 指示「其余部分先做方案与验收方案，确认后执行」；本提案为该指示下产出，待用户确认后进入 tasks.md 实施。
