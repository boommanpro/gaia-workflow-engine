# 提案：模板中心升级与分享链接（基于既有模板体系）

- 状态：**已批准（2026-12-12 用户确认，列入首批实施第一件）**
- 日期：2026-12-12
- 视觉稿：[prototype/template-gallery.html](../../../prototype/template-gallery.html)（可交互，含明暗主题）
- 关联路线图：第一步「模板库 + 分享链接」。

## 问题（经代码核实）

模板**体系已存在但不可发现、不可流通**：

- 后端已有 `gaia_workflow_template` 表（`schema.sql:1`，templateCode/Name/Desc + `templateData` DSL）与 `/template/list|create|update|delete` CRUD（`GaiaWorkflowTemplateController.java`），并有「从模板创建工作流」端点（`GaiaWorkflowController.java:193-211`）。
- 前端已有管理页 `TemplateManagement.tsx`（位于设置区 `/manage/templates`，管理表格形态）与模板编辑器路由 `/template-editor/:templateCode`。
- 缺的是流通三件：**无分类/搜索/卡片化呈现**（管理表格不适合浏览选用）、**无内置种子模板**（新装用户面对空列表）、**无导出/导入**（工作流级 DSL 导入端点 `POST /api/workflow-version/apply/{workflowCode}` 已存在，但模板与工作流之间没有分享通道；全仓无工作流级导出入口）。

增长逻辑：模板是最低摩擦的获客载体（「用模板，不是用产品」），分享链接是自托管产品唯一可行的零成本分发通道。

## 拟议范围

### A. 内置模板目录（资源化，不入库）

1. 新增资源目录 `apps/api/gaia-workflow/gaia-workflow-app/src/main/resources/template-catalog/*.json`（与 node-catalog 同层、同「单一事实源」思路，P-01/NC-01 同款）：每文件一份模板（元信息 + `templateData` DSL），首个版本内置 8–12 份真实场景模板（对应视觉稿演示清单）。
2. 新端点 `GET /template/builtin`：只读列出资源目录（启动登记、缺失不阻断——内置目录为可选资产，与 NC-02 的「已登记契约缺失阻断」强度区分开）。
3. **内置模板不入库**：DB 只存用户模板（现有表加 `category`、`source` 列，`SqliteColumnMigrator` 幂等补列 + schema.sql 同步登记）。避免种子与用户编辑互相覆盖；「使用内置模板」直接从资源实例化工作流。

### B. 模板中心页（升级既有管理页，不建平行 UI）

1. 一级导航新增「模板中心」入口（`AppRail.tsx:106-119` + `App.tsx` 路由 + zh/en locale），页面骨架复用 `ShellContentPage`。
2. 页面形态：分类筛选 + 搜索 + 卡片网格（内置 / 我的两个来源合并渲染）；卡片含名称、描述、分类、节点链预览、「使用此模板」。
3. 「使用此模板」：复用既有从模板创建端点（内置模板经 `templateCode="builtin:<code>"` 前缀进入同一 `POST /workflow/create` 链路，不另起平行端点），创建工作流（初始版本 v1.0 = 模板 DSL，与既有从模板创建行为一致）并跳转编辑器；后续修改按「版本只由发布产生」模型走草稿→发布。
4. 既有 `/manage/templates` 管理页保留「管理」职责（元数据编辑、删除），模板编辑器路由不变；`/manage/templates` 顶部加「前往模板中心」链接。**不删除不重定向**，避免破坏既有书签（P-07 渐进收敛，二阶段再议归一）。
5. 工作流管理页「更多」菜单加「另存为模板」「导出模板」入口（见 D）。

### C. 凭证安全扫描（P-06）

1. 新增共享扫描器（后端）：对 DSL `inputsValues` 做静态凭证检测（apiKey/token/sk-/Authorization 头等模式），返回命中清单。
2. 三个接入点：模板保存/更新时（命中仅警告+清单）；导出时（命中默认剥离，可逐项确认保留）；导入时（命中静态值**阻断**，明示原因）。
3. 日志与错误信息不携带凭证值（P-06 既有约束）。

### D. 分享：导出/导入（无云端，自托管自治）

1. 导出：`GET /template/{code}/export`（用户模板）或从工作流版本 DSL 导出——返回清洗后 JSON 文件下载；前端弹窗展示扫描结果（对应视觉稿弹窗 3）。
2. 导入：`POST /template/import`，body 支持两种来源——`{json}`（文件粘贴/上传）或 `{url}`（后端代取，规避浏览器 CORS）；走「校验链（复用 `WorkflowDslValidator` S1–S4）→ 凭证扫描 → 存为用户模板（source=imported）」。**导入产物是模板，不是工作流**——用户预览后手动「使用此模板」，与「AI 起草、人拍板」同边界。
3. 分享文档：README/MCP.md 增「分享你的模板」章节（导出 → 托管到任意可达地址 → 对方从链接导入）。

## 非目标

- 模板商店/市场、评分、签名、审核分发（生态规模后置；先做「文件+链接」的最小流通闭环）。
- 模板内变量占位符系统（${ inputs } 提示替换）——v1 用「占位符警告清单」实现同等效果。
- 跨实例模板同步。
- 前端语言切换（i18n 双语 key 照常落，但当前 zh-CN 锁定不变）。

## 影响的规则编号

- P-01：内置模板唯一来源 = `resources/template-catalog`；前端不复制清单。
- P-06：凭证扫描三接入点为硬约束。
- P-07：复用既有 `/template` CRUD、从模板创建端点、`WorkflowDslValidator` 校验链、`ShellContentPage` 骨架；不新建平行模板系统。
- 不改变 NC-01~NC-10（模板 `templateData` 保存与实例化均过既有校验链）。

## 设计

详见 [design.md](design.md)。

## 验收方案

| # | 验收项 | 命令/方法 |
|---|---|---|
| A1 | 内置目录登记与列出 | 后端单测：`GET /template/builtin` 返回条目数 = 资源文件数；JSON 非法时列表端点报错明示 |
| A2 | 每份内置模板可实例化 | 后端单测：逐份跑 `WorkflowDslValidator` 全链通过 + 从模板创建工作流冒烟 |
| A3 | 无真实凭证 | 扫描器单测：内置目录 0 命中（P-06 断言） |
| B1 | 模板中心页 | `pnpm ts-check`、`pnpm lint`、新增 vitest（渲染条目数 = API 条目数、分类过滤、使用模板跳转） |
| B2 | 既有页无回归 | `pnpm test` 全量；`/manage/templates` 管理操作回归 |
| C1 | 扫描器准确性 | 单测：apiKey/token/Authorization 头/普通 URL/普通文本的正负样本矩阵 |
| D1 | 导出剥离 | 单测：含凭证 DSL 导出后 0 命中；选择保留时文件含原文（有确认记录） |
| D2 | 导入阻断 | 单测：url 不可达/Schema 非法/凭证命中三路径分别报错明示；合法 JSON 成功入库 source=imported |
| D3 | 浏览器端到端 | 导出→（改托管）→导入→使用模板→编辑器草稿→发布 全链人工走查（无法自动化处如实列未验证） |

## 批准依据

用户 2026-12-12 指示「其余部分先做方案与验收方案，确认后执行」；本提案为该指示下产出，待用户确认后进入 tasks.md 实施。
