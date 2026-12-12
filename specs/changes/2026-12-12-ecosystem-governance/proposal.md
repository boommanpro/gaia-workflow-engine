# 提案：生态与治理基建（MCP-first 工具生态入口 + 公开治理信号）

- 状态：**待批准**
- 日期：2026-12-12
- 关联路线图：基础设施路线第四步（生态）。前置依赖：无（本提案不依赖其他提案落地）。

## 问题

1. **第三方工具扩展无入口**：工作流已经能经 MCP 客户端调用外部工具（`McpServerManager` / `McpToolExecutor`），这是天然的正确扩展机制；但普通用户没有任何「有哪些工具、怎么接入」的入口——能力存在，可发现性为零。
2. **治理信号缺失**：无 CHANGELOG.md（发布史只存在于代码内 `ReleaseTimeline.tsx`）、无公开 roadmap、无 issue 模板、无安全披露渠道。在外部评估「敢不敢用」时，单人项目的治理空白是比功能缺口更靠前的否决项。

## 拟议范围

### A. 工具生态入口（MCP-first，不新建插件 SDK）

确立方向性原则：**第三方能力扩展一律经 MCP**，不新建私有插件协议与第三方节点 SDK。理由：MCP 已是业界工具协议事实标准，工作流侧调用链路（`McpToolExecutor`）已存在；自建 SDK 违反 P-07（不永久并行维护两套定义），且维护面与恶意供应链风险（参考 OpenClaw ClawHub 事件）不成比例。

实施内容：

1. **内置 MCP 工具目录**（数据文件，随版本发布）：预置 10–20 个常用 MCP server 的接入模板（名称、transport 类型、安装命令、连接参数模板、适用场景）。作为机器可读清单单一维护，前端「模型/MCP 管理」页消费渲染；不含任何真实密钥（P-06）。
2. **文档页**：MCP.md 扩充「在 Gaia 工作流里使用第三方 MCP 工具」章节，链接工具目录。
3. **RAG 出口（2026-12-12 增补）**：知识库已于 2026-10-17 主动下线且不回归内置实现；但「AI 工作流=要有知识库」是用户固有认知，缺位需给出可见出口而非沉默。落地方式：目录预置条目必须包含 2–3 个记忆/向量检索类 MCP server 模板（本地向量库与 Markdown 记忆类各至少 1 个），MCP.md 增「RAG via MCP」章节（讲清「接一个检索类 server + 工作流内引用其工具」的标准组合）。定位是认知出口，不是知识库回归。

### B. 治理基建

1. **CHANGELOG.md**：作为 `ReleaseTimeline.tsx` 发布史的**派生物**（P-01：派生结果可重建、可测试）。新增 `scripts/generate-changelog.mjs` 从 ReleaseTimeline 导出 Markdown；CI verify 中加入同步性检查（生成结果与仓库内文件 diff 为空），防止双源漂移。
2. **ROADMAP.md**：公开季度粒度路线；条目与 `specs/changes/` 待批准目录互相引用（roadmap 是入口，changes 是权威状态源，不复制状态）。
3. **.github/ISSUE_TEMPLATE**：bug_report.yml / feature_request.yml / question.yml（含版本、部署方式、复现步骤字段；中英双语提示）。
4. **SECURITY.md**：安全披露渠道、支持版本表、公网部署已知边界声明（引用 README 既有部署风险表述，不新增暴露面细节）。
5. **CONTRIBUTING.md**：从 README 贡献章节扩出：分支约定、Conventional Commits、specs/changes 提案流程指引、good-first-issue 标签约定。

## 非目标

- 插件市场、签名分发、评分审核（生态规模后置）。
- 模板中心与分享链接（另案：2026-12-12-template-gallery-share）。
- 改动 MCP 控制面协议（外部 Agent 建流端点行为不变）。
- 把 ReleaseTimeline 迁出代码（迁移权威资源位置属破坏性变更，另案申请）。

## 影响的规则编号

- P-01：CHANGELOG 明确为派生物并有重建测试。
- P-07：确立「扩展走 MCP、不建平行 SDK」的方向（本提案先作范围声明；若要上升为 principles.md 硬约束，另行批准规范文本变更）。
- 不改变 NC-01~NC-10。

## 设计说明（省略独立 design.md 的理由）

本提案不含执行语义、持久化或接口变更，设计要点（目录数据形状、CI 同步检查、模板字段）已在范围与验收中给足；按 changes/README.md 约定记录于本提案，省略 design.md。

### 内置 MCP 工具目录数据形状（草案）

```jsonc
// 唯一维护位置：apps/api/gaia-workflow/gaia-workflow-app/src/main/resources/mcp-catalog/index.json
// 与 node-catalog 同目录层级、同加载检查模式（NC-02 同款思路：缺失/损坏阻断启动可后议）
[
  {
    "id": "filesystem",
    "name": "Filesystem",
    "transport": "stdio",
    "install": "npx -y @modelcontextprotocol/server-filesystem <dir>",
    "scenarios": ["本地文件读写", "目录整理"],
    "envTemplate": {}   // 只声明需要什么，不含真实值
  }
]
```

### CHANGELOG 同步检查

`scripts/generate-changelog.mjs` 输出与仓库根 `CHANGELOG.md` 内容不一致时 CI 失败；本地入口 `pnpm changelog:gen`。

## 验收方案

| # | 验收项 | 命令/方法 |
|---|---|---|
| A1 | 工具目录随包存在且可被前端消费渲染 | 前端单测：目录页渲染目录条目数 = JSON 条目数（vitest） |
| A2 | 目录条目无真实密钥 | 检查脚本/测试断言 envTemplate 无非占位值 |
| A3 | RAG 出口存在（2026-12-12 增补） | 目录含 ≥2 个记忆/向量检索类条目；MCP.md 含「RAG via MCP」章节（脚本断言标题存在） |
| B1 | CHANGELOG 可从 ReleaseTimeline 重建 | `node scripts/generate-changelog.mjs --check` 退出码 0 |
| B2 | roadmap 与 changes 目录引用有效 | 脚本检查 ROADMAP.md 引用的 changes 目录存在 |
| B3 | issue 模板合法 | GitHub 渲染验证（人工，列未验证项） |
| B4 | 文档链接可达 | 人工核对 MCP.md / CONTRIBUTING.md / SECURITY.md |

## 批准依据

用户 2026-12-12 指示「其余部分先做方案与验收方案，确认后执行」；本提案为该指示下产出，待用户确认后进入 tasks.md 实施。
