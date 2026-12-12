# 任务：模板中心升级与分享链接

状态：已批准并实施（2026-12-12，除标注未完成项外全部落地）。

## A. 内置模板目录

- [x] A1 `resources/template-catalog/` 首批 8 份模板（真实公开端点：hnrss / GitHub API / er-api 等；`end` 引用上游输出——校验链实测拒绝 example.com 占位地址与零引用 end，两处按链路实际约束修正模板）
  - 验收：BuiltinTemplateCatalogTest 5 例通过（逐份 validateForTemplate 全链 + 凭证 0 命中 + 编码唯一）。
- [x] A2 `GET /template/builtin`、`GET /template/builtin/{code}` 端点 + 目录登记
  - 验收：控制器测试 builtinListExposesReadonlyEntries / builtinGetUnknownCodeReturns404 通过。
- [x] A3 `gaia_workflow_template` 加列 `category`/`source`（migrator + schema.sql 双登记）

## B. 模板中心页

- [x] B1 凭证扫描器（`app/service/WorkflowCredentialScanner`，app 层共享；设计文档原计划 infra 层，实施时按消费方位置落 app/service，行为不变）
  - 验收：WorkflowCredentialScannerTest 8 例（正负样本矩阵 + 剥离往返 + P-06 不携带值断言）。
- [x] B2 模板中心页（AppRail 入口 + `/templates` 路由 + zh/en locale + 分类/搜索/卡片 + 使用模板弹窗 + 导入弹窗 url/json 双模式）
  - 验收：`pnpm ts-check` 通过、`pnpm lint` 0 error、template-center.render.test.tsx 3 例、前端全量 56 文件 320 用例通过、`pnpm build` 通过。
- [x] B3 「使用此模板」双来源（builtin 前缀 / 用户模板原编码），复用 `POST /workflow/create` 既有链路（创建即 v1.0 初始版本 = 模板 DSL，与既有从模板创建行为一致）
- [x] B4 `/manage/templates` 加「前往模板中心」链接；工作流管理「更多」加「另存为模板」（弹窗含剥离提示与结果计数）

## C. 导出/导入

- [x] C1 `GET /template/{id}/export`（默认剥离 + `X-Gaia-Scan-Stripped` 头 + keepCredentials 显式保留）
  - 验收：导出剥离/显式保留/剥离后再导入往返三路径测试通过。
- [x] C2 `POST /template/import`（json/url 双来源；错误码 INVALID_URL/INVALID_JSON/INVALID_DSL/CREDENTIAL_HIT/FETCH_FAILED）+ `POST /template/save-from-workflow`
  - 验收：GaiaWorkflowTemplateControllerTest 11 例全过（含凭证阻断 422、错误文案不带凭证值断言）。
- [x] C3 前端使用模板/导入弹窗（对齐视觉稿交互）
  - 验收：render 测试覆盖卡片合并渲染/分类筛选/动作按钮。

## D. 文档

- [ ] D1 README「分享你的模板」章节 + MCP.md 链接（未完成）
- [x] D2 status.md 登记实施证据（2026-12-12 条目）

## E. 入口归一（2026-12-12 用户裁决「冲突，给方案」后实施）

- [x] E1 `/manage/templates` 与 `/manage` 索引重定向到 `/templates`（书签不失效）；设置区 SettingsRail 移除「模板管理」；UserMenu「设置」改指 Agent 配置中心；删除 TemplateManagement.tsx
- [x] E2 模板中心补「新建空白模板」（名称/编码/分类 → start/end 空白 DSL → 模板编辑器）——原管理页「从零创作」能力归一
- [x] E3 模板编辑器路由 /template-editor 原样保留（中心「编辑内容」与新建空白共同入口）
  - 验收：真机（重定向 302→/templates、设置区无模板管理项、新建空白→编辑器标题正确）；前端 56 文件 320 用例 + ts-check + lint（0 error）。

## 未完成项

- D1 文档章节。
- D3 浏览器端到端人工走查（导出→托管→导入→使用→编辑器→发布全链）未执行——需要真实后端环境的浏览器会话，列为待人工验收。
