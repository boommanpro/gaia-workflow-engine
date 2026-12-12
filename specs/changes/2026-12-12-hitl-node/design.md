# 设计：HITL 审批节点

## 接口

### 新增表 `workflow_approval`（schema.sql + 迁移）

| 列 | 类型 | 说明 |
|---|---|---|
| id | INTEGER PRIMARY KEY AUTOINCREMENT | |
| task_id | TEXT | 对应 workflow_run.task_id |
| node_id | TEXT | 审批节点 id |
| workflow_code / version_id | TEXT / INTEGER | 恢复时版本锁定（NC-08） |
| prompt / content_json | TEXT | 审批说明与待审内容快照 |
| status | TEXT | pending / approved / rejected（+ expired 分支代批记 comment） |
| decision_comment / edited_input | TEXT | 可空；edited_input 仅 allowEditInput=true 可填 |
| expires_at / decided_at | TEXT | expires_at 为空 = 不限时（默认，R3） |

### 新增/扩展端点

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/approval/{approvalId}/decision` | body `{decision:"approve"\|"reject", comment?, editedInput?}`；pending 校验 → 触发恢复执行；幂等（非 pending 返回当前状态） |
| GET | `/api/approval/pending` | pending 列表（审批中心 / Tray 轮询数据源） |
| GET | `/api/task/report`（扩展） | 运行报告增 `pendingApproval` 字段（轮询通道复用，前端 500ms 节奏不变） |

决策端点属管理面，security-baseline 落地后自动纳入登录保护。

### 状态机扩展

```text
ExecutionStatus: + WAITING_APPROVAL（非终态，isTerminal=false）
workflow_run.status: + waiting_approval
前端 runtime-service 状态联合: + 'waiting'（回放映射 waiting→审批等待态）
```

## 数据流

### 挂起（ApprovalNode.execute → 释放线程）

```text
执行到 approval 节点
  ① insert workflow_approval(pending, content=prompt+contentRef 求值结果)
  ② 序列化已完成节点输出 → workflow_run.paused_context_json（新增列，SqliteColumnMigrator 登记幂等补列）
  ③ chain.suspend(node) → suspendNodes + ChainStatus.SUSPEND
       - 派发检查点（参照 requestCancel 检查点模式，Chain.java:361-384 同位）阻止后继节点派发
       - runInLifeCycle 收敛判断增 SUSPEND 分支：不置 FINISHED_*，fire ChainSuspendListener
  ④ ThreadPoolAsyncWorkflowExecutor.onSuspend：
       workflow_run.status=waiting_approval（trigger_channel 保留）
       task 从内存仓移除，异步池线程立即释放
```

### 恢复（decision 端点 → 从审批节点续跑）

```text
POST /decision
  ① workflow_approval 校验 pending → 落 decision（approved/rejected + comment/edited_input）
  ② 重建执行上下文：
       - 按 workflow_code + run.version_id 取版本 DSL（不用当前版本，NC-08）
       - parse schema 重建 Chain
       - paused_context_json 反序列化 → 重建已完成节点 memory/executeInfoMap
  ③ resume：executeInternal 以 suspendNodes（= 审批节点）为起点
       - 审批节点不再等待：读 decision → approved 走 true 出边 / rejected 走 false 出边
       - editedInput 非空时写回变量作用域（供下游引用 approval.editedInput）
  ④ task 重新登记内存仓，状态回 RUNNING；完成时按既有 recordEditorRun 落终态
```

### 超时（ApprovalTimeoutScanner）

`@Scheduled(fixedDelay=30_000)`：扫 `workflow_approval.status=pending AND expires_at<=now` → 按 timeoutPolicy 代批（决策来源标记 `system:timeout`）→ 走同一恢复链路。扫描骨架参照 `WorkflowSchedulerService`（DB 事实源、单线程不重叠、单条异常不拖垮整轮）。

## 兼容与迁移

- `workflow_run` 新列 `paused_context_json` 与 `workflow_approval` 表均走 schema.sql + `SqliteColumnMigrator` 幂等补列/建表（既有约定，PG 化后随 2026-12-12-pg-persistence 通道同步）。
- 既有工作流不受影响（无 approval 节点则零新语义）；NodeCatalogTest 16→17 由本提案实施同步修改。
- 暂停快照截断策略沿用运行历史的 60k 字符/节点上限（`WorkflowRunHistoryService.java:223-231` 同参数），超限节点输出在快照中截断并在恢复时保留 null——下游引用显式失败不静默。

## 安全

- 待审内容快照沿用 P-06：不携带凭证（凭证字段本就应以引用存在；快照求值时遇引用按执行期值，若为密钥类节点输出由使用者自查——与运行历史同暴露面，不新增）。
- 决策端点幂等校验防重复提交；approvalId 为 UUID，不区分「不存在/已决策」的错误文案防枚举（与 webhook token 同思路）。

## 失败处理与回滚

- 恢复时版本 DSL 缺失 / 快照损坏：决策保留，恢复失败置 run=FAILED（error 指明 approvalId），审批中心可见——不静默重置。
- 挂起时快照写入失败：节点执行失败（run=FAILED），不产生半挂起状态。
- 回滚：移除节点类型登记与端点；`workflow_approval` 表与新列无害保留；存量 waiting_approval run（回滚场景）在启动时标记 FAILED 并记录——避免永久卡死。

## 测试策略

- 引擎级（gaia-workflow-base）：suspend 分支收敛、APPROVAL_IN_LOOP 校验、resume 起点正确性。
- 集成级（gaia-workflow-app）：A2–A6（proposal 验收编号）；跨重启恢复用新建 Spring 上下文模拟。
- 前端：runtime-service waiting 状态单测 + 回放映射；节点 registry 契约测试。
- 明确不做：真实 IM 通知、多审批人矩阵。
