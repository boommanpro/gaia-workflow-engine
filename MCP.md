# 让外部 Agent 帮你建流（MCP 接入）

Gaia 暴露了一个自带会话的 MCP 控制面，任何支持 streamable-http 的 MCP 客户端都能接入，URL 自带会话键（自定义即可，首次连接自动创建「外部构建」会话）：

```
http://127.0.0.1:48080/mcp/gaia/我的第一个会话
```

- **实时观看**：构建期间在 console 打开同名会话（`/chat/会话键`），画布随 Agent 每一步增量渲染；Agent 的 `ask_user` 提问直接在页面作答
- **工具面**：与内置 Agent 完全一致——查节点契约、增量建流、试跑、测试用例
- **落版边界**：Agent 只产出会话草稿，**保存为版本**由你确认——AI 负责干活，人负责拍板
- **鉴权**（可选）：设置环境变量 `GAIA_API_KEY`（逗号分隔多个）后，`/mcp/gaia/**` 要求匹配的 `X-API-Key` 头；未设置则放行（本地单机信任模式）

<details>
<summary>curl 直调示例（MCP 即普通 HTTP POST + JSON）</summary>

```bash
# initialize（返回观看引导，并自动创建会话）
curl -s -X POST http://127.0.0.1:48080/mcp/gaia/ext-deepseek-01 \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","clientInfo":{"name":"DeepSeek Coder"}}}'

# 添加 start 节点（SSE /api/agent/session/ext-deepseek-01/events 可实时收到 tool_call/document 事件）
curl -s -X POST http://127.0.0.1:48080/mcp/gaia/ext-deepseek-01 \
  -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"node","arguments":{"action":"add","type":"start"}}}'
```

</details>
