# 任务：已发布工作流暴露为 MCP 工具

状态：已批准并实施（2026-12-12，除标注未完成项外全部落地）。

## A. 服务端

- [x] A1 JSON-RPC 骨架：GaiaMcpInvokeController 独立实现（与建流面同协议风格/常量值；未抽共享基类——两朵端点报文形状差异大于共性，强行抽体会增加间接层，P-07 权衡记录在案）
- [x] A2 initialize / tools/list / tools/call / ping / GET 405 / DELETE 幂等
- [x] A3 inputSchema 派生（`WorkflowInputSchemaSupport.startOutputSchema`，与调度/subflow 同源 start.outputs；解析失败回退空 object schema）
- [x] A4 调用日志：抽取 `WorkflowInvokeLogRecorder` 共享（REST invoke 控制器同步重构接入，channel=api 行为不变），MCP 路径 channel=mcp
  - 验收：GaiaMcpInvokeTest 7 例全过（tools/list 过滤与 schema 同构 / call 成功 SUCCESS+channel=mcp / 未上架 FAILED+不进执行器 / 执行异常 isError / ping / -32601 / initialize）；含既有 GaiaMcpServerTest、ApiKeyAuthInterceptorMcpTest 回归。
- [x] A5 鉴权：ApiKeyWebConfig 注册 `/mcp/invoke` + 拦截器 `^/mcp/invoke$` 正则（与建流面同用实例级 key 轨，未配置放行）
  - 验收：ApiKeyAuthInterceptorMcpTest 全量通过（同轨逻辑复用，未单独新建 invoke 鉴权测试文件——路径正则分支与建流面共用 instanceKeyAuth，行为等价性由既有 6 例覆盖）。
- [x] A6 `GET /api/workflow-api/mcp-info`（端点路径 + authConfigured，供前端鉴权横幅）

## B. 前端

- [x] B1 设置中心「对外服务」页签（Agent 配置中心 TabPane external：端点卡 + 复制 + 三客户端片段弹窗 + 鉴权横幅两态 + 工具清单表）
  - 验收：external-services.render.test.tsx 2 例（本地信任警示态 / 已配置确认态）；前端全量 56 文件 320 用例 + ts-check + build 通过。
- [x] B2 `ApiDocModal` 顶部 MCP 提示条（已发布即出现在 /mcp/invoke 工具列表）
- [x] B3 zh/en 文案

## C. 验证与文档

- [ ] C1 真实 MCP 客户端人工联调（Claude Code/Cursor 接入 tools/list + tools/call）——需真实客户端会话，列为待人工验收
- [ ] C2 MCP.md 新章节「把工作流变成本地 Agent 的工具」（未完成）
- [x] C3 status.md 登记实施证据；2026-11-21 提案「对外 MCP 控制面」表述的修订已在本提案「影响的规则编号」显式记录（待归档时随目录入 archive）

## 未完成项

- C1 真实客户端联调、C2 MCP.md 章节。
- 对外服务页签的「MCP 调用统计」区块（视觉稿有，验收未含）：需要 channel=mcp 的聚合端点，列为后续增量。
