# 设计：模板中心升级与分享链接

## 接口

### 新增端点

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/template/builtin` | 列出 `resources/template-catalog/*.json`（只读，不入库）；返回 `{templateCode, templateName, templateDesc, category, nodeCount, source:"builtin"}` |
| GET | `/api/template/builtin/{templateCode}` | 单份内置模板全文（含 `templateData`），供使用/预览 |
| GET | `/api/template/{id}/export` | 用户模板导出：清洗（凭证剥离默认开）→ JSON 附件下载；`?keepCredentials=true` 需显式并回执确认标记 |
| POST | `/api/template/import` | body `{source:"json", json:string}` 或 `{source:"url", url:string}`；流程：拉取 → DSL 校验链 → 凭证扫描 → 入库（source=imported） |
| POST | `/api/workflow/create-from-template`（扩参） | 既有端点扩 `source: {type:"builtin", templateCode} \| {type:"user", templateId}`；创建**无版本草稿工作流**，返回 workflowCode |

### 既有端点变化

- `/api/template/create|update`：请求体新增可选 `category`；DB 加列 `category VARCHAR(32)`、`source VARCHAR(16) DEFAULT 'user'`（`SqliteColumnMigrator.REQUIRED_COLUMNS` + `schema.sql` 双登记，遵循既有约定）。

## 数据流

```text
导出：工作流/模板 → DSL → 凭证扫描器（剥离） → JSON 文件
导入：URL/JSON → 拉取 → WorkflowDslValidator(S1–S4) → 凭证扫描器（阻断） → gaia_workflow_template(source=imported)
使用：内置资源 | 用户模板 → 从模板创建端点 → 无版本草稿工作流 → /editor/{code}
```

### 凭证扫描器（共享组件，位置 gaia-workflow-infra）

- 检测范围：遍历 `workflowData` 全部节点 `inputsValues`（含容器递归），键名匹配 `apiKey|api_key|token|secret|password` 或字符串值命中 `sk-\w{8,}`、`Authorization\s*:`、`Bearer\s+\w{8,}` 模式。
- 输出：`[{nodeId, fieldPath, kind}]`（不含值本身）。
- 消费方三处（保存警告 / 导出剥离 / 导入阻断），不允许绕过扫描器自行匹配（P-01）。

### 内置模板资源形状

```jsonc
// resources/template-catalog/daily-competitor-brief.json
{
  "templateCode": "daily-competitor-brief",
  "templateName": "每日竞品快报",
  "templateDesc": "抓取指定站点与关键词的近期内容，LLM 汇总成快报，发送到 webhook。",
  "category": "办公",
  "templateData": { ...完整工作流 DSL（start/end 齐全，过 S1–S4）... }
}
```

- DSL 必须过完整校验链并在单测中逐份验证（不合格的内置模板 = 构建期红灯）。
- 占位地址用 `https://example.com/...`、凭证字段留空——NC-03「默认值只是编辑起点，不填真实凭证/虚假业务地址」同款纪律。

## 兼容与迁移

- DB 变更仅 `SqliteColumnMigrator` 幂等补列，无数据迁移、无破坏性。
- 既有 `/manage/templates`、`/template-editor` 行为不变；模板中心为新增入口。
- 「从模板创建」既有调用方（设置区管理页）不受扩参影响（新参数可选）。

## 安全

- 导入是唯一外部数据入口：URL 拉取限定 http/https、禁内网地址段？——**v1 不做 SSRF 防护强约束**（本地单机信任模式与既有 http 节点同暴露面），但 must 记录：登录体系落地后（2026-12-12-security-baseline）导入端点纳入鉴权面复评。
- 导入产物为模板而非可执行工作流，运行仍需用户显式发布——天然限损。

## 失败处理与回滚

- 拉取失败/超时（10s）/非 JSON/校验失败/扫描命中：各自独立错误码返回，前端分文案。
- 回滚：本提案全部为增量（新端点/新列/新页面），回滚 = 移除入口与端点，DB 列无害保留。
