# 任务：生态与治理基建

状态：待批准（proposal.md 未获用户确认前不得实施；本文件不得提前勾选）。

## A. 工具生态入口

- [ ] A1 新增 `apps/api/gaia-workflow/gaia-workflow-app/src/main/resources/mcp-catalog/index.json`（10–20 条，envTemplate 全占位）
  - 验收：前端目录渲染单测通过；无真实密钥断言通过。
- [ ] A2 前端「模型/MCP 管理」页新增工具目录区块（数据自后端资源消费，不复制第二份清单）
  - 验收：`pnpm ts-check`、`pnpm lint`、相关 vitest 通过。
- [ ] A3 MCP.md 增补「工作流内使用第三方 MCP 工具」章节并链接目录
  - 验收：人工核对链接与示例命令可执行（列出实际验证的 1–2 条）。

## B. 治理基建

- [ ] B1 `scripts/generate-changelog.mjs` + 根 `CHANGELOG.md` 首次生成
  - 验收：`node scripts/generate-changelog.mjs --check` 通过；与 ReleaseTimeline 抽样比对 3 个版本内容一致。
- [ ] B2 CI verify 接入 changelog 同步检查
  - 验收：故意改动 CHANGELOG.md 后 CI 红灯的演示记录。
- [ ] B3 ROADMAP.md（条目引用 specs/changes/ 现存目录）
  - 验收：引用存在性脚本通过。
- [ ] B4 `.github/ISSUE_TEMPLATE/{bug_report,feature_request,question}.yml`
  - 验收：GitHub 界面人工验证（未验证需如实列出）。
- [ ] B5 SECURITY.md、CONTRIBUTING.md
  - 验收：人工核对与 README/specs 无冲突表述。

## 未完成项

（实施时填写）
