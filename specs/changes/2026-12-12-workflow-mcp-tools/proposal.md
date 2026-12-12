# 提案：已发布工作流暴露为 MCP 工具（对外服务面）

- 状态：**已批准（2026-12-12 用户确认，列入首批实施第二件）**
- 日期：2026-12-12
- 视觉稿：[prototype/mcp-tools.html](../../../prototype/mcp-tools.html)（设置中心「对外服务」页签，可交互）
- 关联路线图：第一步「工作流 → MCP 工具暴露」。这是本路线中把 Gaia 从「编排工具」变成「AI 时代基础设施」的关键一步：**每条已发布工作流 = 任何 MCP 客户端（Claude Code/Cursor/DeepSeek 等）工具列表里的一个工具**。

## 问题（经代码核实）

- Gaia 已有双向 MCP：对外**建流**控制面（`/mcp/gaia/{sessionKey}`，`GaiaMcpServerController`，手写 streamable-http JSON-RPC）+ 工作流内**调用**外部 MCP 工具（`McpServerManager`/`McpToolExecutor`）。
- 但对外**服务**只有 REST 一条路：`POST /api/v1/wf/{workflowCode}`（`GaiaWorkflowApiInvokeController.java:43-96`，每工作流 X-API-Key）。2026 年的 AI 应用形态里，Agent 才是主要调用方——REST 端点对 Agent 不可发现（工具列表、schema、说明全部缺失），每工作流一把 key 的模式也无法映射到「一个 Agent 接入一个服务器」的 MCP 惯例。
- 现有工具注册体系（`ToolExecutorRegistry` + `AgentToolRegistry` schema 存储）已能产出 MCP `{name, description, inputSchema}` 三元组——缺的只是「把已发布工作流映射为工具」这一层。

## 拟议范围

### A. 对外服务端点（与建流控制面分开，互不影响）

新端点 `POST /mcp/invoke`（无会话、无 `{sessionKey}` 路由段；同样手写 JSON-RPC，复用 `GaiaMcpServerController` 的协议骨架与错误风格）：

1. `initialize`：协议版本对齐 2025-03-26；instructions 说明「此服务器暴露 Gaia 已发布工作流」。
2. `tools/list`：数据源 = `gaia_workflow_api` 中 `status=1`（已发布/上架）的工作流，逐一映射为工具：
   - `name`：workflowCode（`wf_` 前缀天然满足 MCP 工具名字符集）；
   - `description`：工作流名称 + 描述；
   - `inputSchema`：从该工作流当前生效版本 start 节点 outputs 派生 JSON Schema（复用调度器同源的入参派生逻辑，`WorkflowSchedulerService.mergeDefaultInputs` 的反向——描述性 schema，不作强校验，运行时仍由执行链校验）。
3. `tools/call`：按 name 找到工作流 → 同步执行（复用 `workflowExecutor.execute(schema, inputs)`，与 REST invoke 同链路）→ 写 `gaia_workflow_log`（`invoke_channel="mcp"`，`api_key_prefix` 记实例 key 前 8 位）；失败返回 MCP isError 结构，错误文案不带凭证（P-06）。
4. `ping`/`GET`/`DELETE`：与建流控制面同语义（GET 405、DELETE 幂等空响应）。

### B. 鉴权

- `ApiKeyWebConfig` 注册 `/mcp/invoke/**`；`ApiKeyAuthInterceptor` 增路径正则，鉴权用**实例级 key**（`GAIA_API_KEY`，与建流面同轨）：未配置 = 放行（本地单机信任模式，现状口径不变）；配置后要求 `X-API-Key`。
- 明确记录边界：本地信任模式 + 公网部署 = 任意调用；该边界的最终解在 2026-12-12-security-baseline（登录体系 + 默认必配 key），本提案不重复解决。
- 未上架（`status≠1`）的工作流不出现在 tools/list，tools/call 对未上架 name 返回明确错误——**发布/下架即生效的可见性开关**。

### C. 前端「对外服务」页签（设置中心）

- Agent 配置中心新增页签「对外服务」（`AgentConfigManagement.tsx` Tabs 加 `TabPane`），内容：
  1. 端点信息卡：MCP URL + 一键复制各客户端配置片段（Claude Code / Cursor / 通用 mcpServers JSON）；
  2. 鉴权状态横幅：GAIA_API_KEY 未配置时黄条提示「本地信任模式：任何本机进程可调用」；
  3. 已暴露工具清单：自动列出 `status=1` 工作流（名称、编码、key 前缀、参数个数）、「去发布/下架」跳工作流 API 文档弹窗；
  4. 最近 MCP 调用统计（读 `gaia_workflow_log` channel=mcp 聚合，复用既有 stats 模式）。
- 工作流管理「API 文档」弹窗（`ApiDocModal`）加一个「MCP」说明块：本工作流已在 MCP 工具列表中的提示 + 工具名。

## 非目标

- 不改既有建流控制面 `/mcp/gaia/{sessionKey}`（协议、鉴权、会话模型原样）。
- 不做 MCP SSE 传输（保持 streamable-http POST 单端点，与建流面一致）。
- 不做按工具粒度的 key（实例级 key 已覆盖 MCP 惯例；粒度细化后置）。
- 不做调用限流/配额（与 REST invoke 同暴露面，后置）。
- tools/call 异步化（长工作流超时问题）——保持与 REST 同步语义一致，后置另议。

## 影响的规则编号

- P-01：inputSchema 派生与调度入参派生同源（start 节点 outputs 单一事实）。
- P-06：日志/错误不带凭证；工具描述由用户填写的名称/描述原样输出，不注入示例值。
- P-07：复用 JSON-RPC 骨架、执行链、日志表、聚合端点模式；不新建第二套 MCP 实现。
- 2026-11-21-external-agent-builder 提案确立「对外 MCP 控制面即 /mcp/gaia/{sessionKey}」——本提案新增第二类对外端点，**按该提案的修订条款要求，在此显式修订**：对外 MCP 控制面扩为两朵（建流面 /mcp/gaia/*、服务面 /mcp/invoke），两朵共用鉴权轨与协议风格，互不替代。
- 不改变 NC-01~NC-10。

## 设计

详见 [design.md](design.md)。

## 验收方案

| # | 验收项 | 命令/方法 |
|---|---|---|
| A1 | tools/list 正确性 | 后端单测：发布 2 条/下架 1 条 → 仅 1 条出现；inputSchema 与 start outputs 同构 |
| A2 | tools/call 链路 | 单测：合法调用返回结果 + `gaia_workflow_log` 落 `invoke_channel="mcp"`；未上架 name 报错明示；执行失败 → MCP isError |
| A3 | 鉴权 | 沿用 `ApiKeyAuthInterceptorMcpTest` 模式新增：配置 GAIA_API_KEY 后无 key 401、有 key 通过；未配置放行 |
| A4 | 建流面无回归 | 既有 GaiaMcpServerTest 全量通过 |
| C1 | 对外服务页签 | vitest（清单条目数 = status=1 数、复制片段内容含端点 URL）+ `pnpm ts-check`/`lint` |
| C2 | 真实客户端联调 | Claude Code（或任一 streamable-http 客户端）人工接入：tools/list 可见、tools/call 拿到结果（无法自动化处如实列未验证） |
| D1 | 文档 | MCP.md「把工作流变成本地 Agent 的工具」章节，示例可复制执行 |

## 批准依据

用户 2026-12-12 指示「其余部分先做方案与验收方案，确认后执行」；本提案为该指示下产出，待用户确认后进入 tasks.md 实施。
