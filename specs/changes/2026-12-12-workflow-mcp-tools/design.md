# 设计：已发布工作流暴露为 MCP 工具

## 接口

### 端点与报文（streamable-http，手写 JSON-RPC，与建流面同风格）

```
POST /mcp/invoke
Header: Content-Type: application/json
        X-API-Key: <GAIA_API_KEY>          ← 配置了实例 key 时必填
        Accept: application/json
Body:   {"jsonrpc":"2.0","id":1,"method":"initialize"|"tools/list"|"tools/call"|"ping","params":{...}}
```

- `tools/call` params：`{"name":"wf_xxx","arguments":{"城市":"北京"}}`。
- 响应结构、错误码风格、协议版本常量：照搬 `GaiaMcpServerController`（同一常量类/工具方法抽取共享，避免复制——P-07）。

### 新 Controller

`$app/agent/mcp/server/GaiaMcpInvokeController.java`，依赖注入：`GaiaWorkflowApiService`（列已发布）、`WorkflowSchemaResolverBridge`/版本读取（取 current version start outputs）、`WorkflowExecutor`、`GaiaWorkflowApiService` 日志写入路径（复用 invoke controller 的 `recordLog` 抽取为共享方法）。

### inputSchema 派生

- 数据流：workflowCode → current version workflowData → start 节点 outputs → `{type:"object", properties:{<字段名>:{type:<推断>}}, required:[]}`。
- 类型映射沿用调度入参派生的既有推断；对象/数组类型输出为 `object`/`array` 宽松声明。
- 字段说明（description）取 start outputs 的描述（若有）。
- **运行时不靠该 schema 强校验**——执行链既有校验为准（schema 仅面向 Agent 的工具说明，避免双校验漂移，P-03 人机同规：AI 看到的与 REST 调用方受到的校验同源）。

## 数据流

```text
tools/list：gaia_workflow_api(status=1) → workflow current version → start outputs → {name, description, inputSchema}
tools/call：name → workflow_code → workflowExecutor.execute(schema, inputs) → gaia_workflow_log(channel="mcp")
```

## 兼容与迁移

- 零 DB 变更（复用 `gaia_workflow_api` 的 status 语义作为暴露开关、`gaia_workflow_log` 加可空 channel 值，无需列变更——`invoke_channel` 列已存在）。
- REST invoke 行为不变；两朵端点互不依赖。
- 已有发布/下架/重置 key 的语义即 MCP 暴露开关——**不需要新开关字段**（发布=暴露）。

## 安全

- 鉴权：`ApiKeyAuthInterceptor` 增正则 `^/mcp/invoke$`；鉴权失败与建流面同款 401 JSON。
- 本地信任模式的公网风险在页面横幅 + 文档明示；最终解依赖 security-baseline 提案（登录后 GAIA_API_KEY 未配置策略将复评）。
- 工具执行上限/超时与 REST invoke 一致（现状无外层超时，同步链路固有），作为已知边界记录。

## 失败处理与回滚

- workflow 不存在/未上架：`tools/call` 返回明确错误文本（含提示「先在工作流 API 发布」）。
- 执行异常：MCP `isError:true` + 摘要文案（不带堆栈细节与凭证）。
- 回滚：移除 controller 注册与拦截器路径即完全下线，无数据残留（日志列复用）。
