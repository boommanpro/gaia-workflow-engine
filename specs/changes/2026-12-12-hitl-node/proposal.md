# 提案：HITL 审批节点（approval —— AI 干活、人拍板）

- 状态：**待批准**
- 日期：2026-12-12
- 视觉稿：[prototype/approval-node.html](../../../prototype/approval-node.html)（画布节点配置 / 运行等待态 / 审批中心与 Tray 通知，可交互）
- 关联路线图：PC 端与云服务共用的人机协同原语。与 2026-12-12-trigger-surface（桌面弹窗基建）、2026-12-12-security-baseline（决策端点纳入鉴权面）衔接。

## 问题（均经代码核实）

1. **AI 时代工作流的核心形态是「AI 干活、人拍板」，而 Gaia 没有等待外部输入的节点**：16 类节点（`node-catalog/index.json`）无任何审批/等待/输入类型；对标 Dify 有 HITL 节点，Gaia 缺位。桌面常驻形态（Tray + 常驻后端）叠加本地审批弹窗，是 OpenClaw/影刀都没有的组合差异点。
2. **引擎级暂停/恢复原语已存在但为零调用（死代码）**：`Chain.suspend(node)` 置 `ChainStatus.SUSPEND` 并记录 `suspendNodes`（`Chain.java:726-732`）；`resume(variables)` 以 suspendNodes 为起点续跑（:734-738）；`ChainSuspendListener` 通知含向父链传播（:172-178,215-224）。语义与「停在人审节点、批复后从该节点继续」完全对齐——接入面是「谁调 suspend + 恢复入口」，不需要新造引擎原语。
3. **恢复侧三缺口**：无任何「带输入恢复某 task」端点（cancel 有、resume 无）；运行中状态只在内存 `InMemoryTaskRepository`，落库仅发生在 run 结束（`WorkflowRunHistoryService.recordEditorRun`）——暂停跨重启不可恢复；`ExecutionStatus.isTerminal` 无 paused/waiting 态（`ExecutionStatus.java:70-75`）。
4. **通知通道**：工作流 task 无 SSE，前端 500ms 轮询 `api/task/report`（`runtime-service/index.ts:44,295-297`）——审批到达/决策事件 v1 走轮询扩展，SSE 移植另案。
5. **进程内等待先例不可直接照搬**：Agent 侧 `ask_user` 用 `CompletableFuture` 阻塞执行线程等待（`AskUserToolExecutor.java:110`，超时 60s 钳制 5–300s）——审批等待是小时/天级，而工作流异步池固定 10 线程（`ThreadPoolAsyncWorkflowExecutor.java:44`），阻塞等待会耗尽池。审批必须「挂起即释放线程」。

## 拟议范围

### A. approval 节点（新增可生成节点，全链路按 NC-01/NC-02/NC-03）

1. 配置：`prompt`（审批说明）、`contentRef`（待审内容，引用表达式，string）、`timeoutSeconds`（0=不限）、`timeoutPolicy`（`auto_pass` | `auto_reject`，timeoutSeconds>0 时生效）、`allowEditInput`（是否允许审批人修改回填输入）。
2. 固定输出与端口：`approved`(boolean)、`comment`(string)、`editedInput`(string|null)；双出边 true/false（汇合到同一 end，遵循 NC-06）。
3. 全链路登记：`NodeTypeEnum` + 解析器 + `ChainParserManager` 注册 + `node-catalog/index.json`/`defaults.json` + `node-schemas/approval.schema.json` + 前端 `WorkflowNodeType`/registry 目录/添加面板/i18n/图标 + `NodeCatalogTest` 16→17。AI 建流能力随目录 `aiCreatable` 自动开放（NC-04 知识口径走 schema）。

### B. 挂起/恢复执行语义（核心，复用既有原语补缺口）

1. **挂起**：ApprovalNode 执行体 → 写 `workflow_approval` 表（pending）→ 把已完成节点输出序列化为暂停快照（`workflow_run.paused_context_json` 新列，幂等补列）→ 调 `chain.suspend(node)`；`runInLifeCycle` 收敛逻辑增加 SUSPEND 分支（收敛前定住状态，不置 FINISHED）；`ThreadPoolAsyncWorkflowExecutor` 增 onSuspend 回调：`workflow_run.status=WAITING_APPROVAL` + 释放任务（不进完成回调、不占线程）。
2. **恢复**：新端点 `POST /api/approval/{approvalId}/decision`（decision: `approve|reject`，可选 `comment`/`editedInput`）→ 校验 pending → 从快照 + 版本锁定（run 时 `version_id`，遵循 NC-08）重建 Chain → `resume` 自审批节点续跑（decision 已知走对应出边）→ 状态回 RUNNING。**恢复不依赖内存 task 存续——跨重启可恢复**（快照与版本均在 DB）。
3. **状态面**：`ExecutionStatus` 增 `WAITING_APPROVAL`（非终态）；`workflow_run.status` 增 `waiting_approval`；前端 runtime-service 状态联合增 `waiting`；回放映射审批等待态。
4. **超时代管**：`ApprovalTimeoutScanner`（`@Scheduled` fixedDelay 30s，参照 `WorkflowSchedulerService` 的 DB 事实源 + 单线程扫描骨架）：到期按 timeoutPolicy 代批，系统 comment「超时自动通过/拒绝」；`timeoutSeconds=0` 不设超时（默认）。
5. **图校验**：审批节点在 loop 容器内 → `ChainParser` 校验报 `APPROVAL_IN_LOOP` error（loop 每轮迭代重置状态且外层 Phaser 收敛语义不覆盖循环内挂起，v1 明确不支持——探底事实）。

### C. 通知与审批入口

1. 轮询扩展：`GET api/task/report` 返回 `pendingApproval`（节点 id、prompt、content）；`GET /api/approval/pending` 列表（审批中心数据源，Tray 轮询 30s）。
2. Web 审批中心：运行历史中 `waiting_approval` 的 run 显示审批卡（通过/拒绝/修改输入/备注）；`/automations` 或独立路由入口（视觉稿视图 C）。
3. 桌面：Tray 菜单「待审批 N」+ 系统通知点击 → 打开审批中心。桌面壳现有零 IPC（唯一通道是 argv→localStorage 单程注入），通知与窗口聚焦需要新增 contextBridge 通道——与 trigger-surface 桌面快捷运行共享同一批 IPC 基建（衔接，不重复建设）。

### D. 同步调用面语义

REST（`/api/v1/wf`、`/api/execute`）与 MCP（`/mcp/invoke` tools/call）同步执行路径遇 approval 节点：返回结构化错误 `WORKFLOW_REQUIRES_APPROVAL`（附 approvalId 与指引文案），不阻塞等待——同步 API 的消费方（外部 Agent）拿不到小时级阻塞结果。

## 需裁决项（与既有决策的冲突，批准本提案即裁决）

| # | 裁决 | 选项 |
|---|---|---|
| R1 | 等待模式 | **推荐**：挂起释放线程 + 快照恢复（跨重启可恢复，不占 10 线程池） / 进程内阻塞等待（ask_user 同款，实现快但占死池线程、重启即丢） |
| R2 | 节点形态 | **推荐**：approval 单节点双出边先行 / 通用 wait/input 节点（覆盖面大、契约复杂，后置另案） |
| R3 | 超时默认 | **推荐**：`timeoutSeconds=0`（不限时）为默认，超时须显式配置 / 默认 24h auto_reject |
| R4 | loop 内审批 | **推荐**：v1 校验禁止（APPROVAL_IN_LOOP）/ 支持（需单独设计循环内挂起语义，成本高） |
| R5 | 同步 API 遇审批 | **推荐**：结构化错误 + 指引 / 长阻塞等待（不可行） |
| R6 | 桌面审批入口 | **推荐**：Tray 计数 + 系统通知 → 主窗口审批中心 / 独立审批小窗（需第二 BrowserWindow 基建，与对话运行面提案合并决策） |

## 非目标

- 多审批人 / 会签 / 按角色路由（单管理员模型，与 security-baseline 对齐；多用户体系另案）。
- IM 渠道审批（飞书/企微卡片审批，webhook 落地后另案）。
- 通用 wait/delay 节点、事件等待节点（另案）。
- 工作流 task 的 SSE 事件通道移植（v1 轮询够用，移植另案）。

## 影响的规则编号

- NC-01/02/03：新节点目录/schema/默认值全链路登记（新增节点成本清单见探底第 3 节）。
- NC-06：双出边汇合同一 end；`APPROVAL_IN_LOOP` 作为图校验规则。
- NC-08：恢复执行锁定 run 时 version_id，不用当前版本。
- P-01：审批快照序列化规则单一实现，前后端回放消费同一产物。
- 引擎行为变更（runInLifeCycle SUSPEND 分支）属执行语义新增，不破坏既有终态语义；已批准原则无需修改。

## 设计

见 [design.md](design.md)。

## 验收方案

| # | 验收项 | 命令/方法 |
|---|---|---|
| A1 | 节点契约全链 | `mvn -pl gaia-workflow-app -am -Dtest=NodeCatalogTest... test`（NodeCatalogTest 17）；前端 `pnpm test -- src/agent/node-templates/__tests__` + `pnpm ts-check` |
| A2 | 挂起语义 | 引擎级测试：approval 执行后 run=WAITING_APPROVAL、线程池无残留任务、后继节点未派发；loop 内审批被 APPROVAL_IN_LOOP 拦截 |
| A3 | 恢复语义 | 集成测试：approve 后从审批节点续跑走 true 出边、reject 走 false、editedInput 回填生效、comment 落库 |
| A4 | 跨重启恢复 | 测试：挂起后新建上下文（模拟重启）→ decision → 恢复成功（快照 + 版本锁定） |
| A5 | 超时代管 | 测试：到期 auto_pass/auto_reject 代批 + comment 标记；0 不设超时 |
| A6 | 同步调用面 | REST/MCP 调用含审批工作流返回 WORKFLOW_REQUIRES_APPROVAL 结构 |
| A7 | 前端闭环 | 试跑遇审批显示等待横幅与审批卡；回放映射 waiting；决策后实时续跑（Playwright/人工，记录范围） |
| A8 | 桌面通知（若 R6 采纳） | Tray 计数 + 通知点击打开审批中心（人工，mac 实测记录） |

## 批准依据

用户 2026-12-12 对「AI 时代云服务与 PC 端基础设施」方向认可并指示出技术方案拍板后执行；R1–R6 拍板后进入 tasks.md 实施。
