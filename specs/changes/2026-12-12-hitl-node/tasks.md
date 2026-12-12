# 任务：HITL 审批节点

状态：待批准（R1–R6 未获用户裁决前不得实施；本文件不得提前勾选）。

## A. 节点契约全链路

- [ ] A1 `node-schemas/approval.schema.json` + node-catalog/index.json + defaults.json（capabilities: executable+aiCreatable）
- [ ] A2 后端：NodeTypeEnum + ApprovalNodeParser + ApprovalNode 执行体 + ChainParserManager 注册
- [ ] A3 前端：WorkflowNodeType + registry 目录（ports 双出边）+ 添加面板 + i18n + 图标
- [ ] A4 NodeCatalogTest 16→17 + defaults 过 paramSchema 断言
  - 验收：A1（proposal 验收编号）。

## B. 挂起/恢复语义

- [ ] B1 `workflow_approval` 表 + `workflow_run.paused_context_json`（schema.sql + SqliteColumnMigrator）
- [ ] B2 Chain SUSPEND 收敛分支（runInLifeCycle 不置 FINISHED）+ 派发检查点阻止后继派发
- [ ] B3 ThreadPoolAsyncWorkflowExecutor.onSuspend（落 waiting_approval + 释放线程 + 移除内存 task）
- [ ] B4 恢复执行器：快照反序列化 + 版本锁定重建 + resume 续跑（editedInput 回填）
- [ ] B5 decision 端点（幂等、防枚举文案）+ pending 列表端点 + report 轮询扩展
- [ ] B6 APPROVAL_IN_LOOP 图校验
  - 验收：A2、A3、A4、A6。

## C. 超时与同步面

- [ ] C1 ApprovalTimeoutScanner（30s 扫描，timeoutPolicy 代批，0=不限）
- [ ] C2 REST/MCP 同步路径 WORKFLOW_REQUIRES_APPROVAL 结构化错误
  - 验收：A5、A6。

## D. 前端与桌面

- [ ] D1 runtime-service waiting 状态 + 回放映射 + 运行历史审批卡（决策/修改输入/备注）
- [ ] D2 审批中心（pending 列表页或 /automations 页签，随视觉稿视图 C）
- [ ] D3（若 R6 采纳）桌面 Tray 待审批计数 + 系统通知 + contextBridge 通道（与 trigger-surface 共享基建）
  - 验收：A7、A8。

## E. 收尾

- [ ] E1 后端全量 mvn test + 前端 pnpm test / ts-check / build 分项报告
- [ ] E2 status.md 登记实施证据与未验证范围；节点契约 checklist 逐项过
- [ ] E3 提案视觉稿与实际实现对齐校对（差异记录）

## 未完成项

（实施时填写）

## 实施记录（2026-12-12）

**已实施（后端 476 测试全绿 / 前端 320 测试全绿 / ts-check 0 error）**：

- A1–A3：approval.schema.json + 目录/defaults + ApprovalNode/Parser + ChainParserManager 注册 + 前端 registry（constants/index/i18n/visuals/form-meta 动态端口）
- A4：NodeCatalogTest 16→17 绿；NodeKnowledgeContractTest 补 approval 词条后绿；WorkflowLayoutEngineNodeSizeContractTest 补 NODE_SIZES approval 登记后绿（契约测试两处拦截均已按清单修复）
- B1：workflow_approval 表（含 schema_json/paused_context_json = 版本锁定 + 快照自足恢复单元）+ schema.sql 登记
- B2/B3：Chain SUSPEND 收敛分支 + 派发拦截 + waitForCompletion 挂起退出 + executeAsync SUSPEND 分支；ThreadPoolAsyncWorkflowExecutor onSuspend→WAITING_APPROVAL(非终止) + WorkflowSuspendedEvent（事件解耦 executor↔审批服务）
- B4：恢复执行器（executeResumeAsync：入边 TRUE + WAIT 复位 + captureState/restoreState 全量快照重建）；ApprovalSuspendResumeTest 5 用例绿（挂起/通过/拒绝/状态还原/APPROVAL_IN_LOOP）
- B5：POST /api/approval/{id}/decision（幂等 + CAS 防与超时并发）+ GET pending/list + 任务报告沿用既有轮询
- B6：APPROVAL_IN_LOOP（LoopNodeParser try 外显式拒绝，防吞异常）
- C1：ApprovalTimeoutScanner（30s，CAS 抢占）+ processTimeouts
- C2：WorkflowApprovalRequiredException → REST /api/v1/wf 409 结构化 + /api/execute 结构化 + MCP isError 文案（含 CODE）
- D1/D2：试跑面板审批卡（轮询匹配 taskId，决策后 adoptResumedTask 跟踪续跑）+ /approvals 审批中心页 + AppRail 入口 + 回放 waiting→pending 映射

**未完成/未验证**：

- D3 桌面 Tray 待审批计数与系统通知（依赖 trigger-surface 的桌面 IPC 基建，后续批次）
- 验收 A7 的 Playwright 自动化与 A8 桌面实测：仅人工静态核对原型对齐，未真机跑桌面审批通知
- 超时代管 C1 的到点代批：单测覆盖 CAS 逻辑路径，未做真实时间流逝集成验证
