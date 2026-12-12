# 任务：触发器体系扩展

状态：待批准（proposal.md 未获用户确认前不得实施；本文件不得提前勾选）。

## A. Webhook 服务端

- [ ] A1 `workflow_webhook` 表 + 实体/Mapper/Service（infra）
- [ ] A2 `POST /api/v1/hook/{token}`（token 鉴别、入参深合并、async/sync、可选 HMAC、防枚举 404）
- [ ] A3 `mergeDefaultInputs` 抽取共享（schedule/webhook/quick-run 三方）
- [ ] A4 管理 API（list/create/update/delete/toggle/regenerate-token）+ AuthInterceptor 白名单登记
  - 验收：A1–A4 单测（proposal 验收 A1–A4）。

## B. 自动化中心页

- [ ] B1 导航「定时任务」→「自动化」+ 页面双 Tab（定时任务内容原样保留）
- [ ] B2 Webhook Tab（表格/新建编辑弹窗/开关/复制 URL/运行历史复用抽屉）
  - 验收：B1/B2 vitest + `pnpm ts-check`/`lint` + B2 定时任务回归。
- [ ] B3 zh/en 文案

## C. 桌面快捷运行

- [ ] C1 `POST /api/desktop/quick-run`（channel=desktop）+ 单测
- [ ] C2 `gaia_workflow.quick_run` 列（实施时确认最小侵入方案：加列 vs 偏好机制）+ migrator
- [ ] C3 快捷运行面板窗口（Electron 无边框小窗 + 全局快捷键 + 回车触发）
- [ ] C4 Tray「快捷运行…」+ 完成系统通知
  - 验收：C1 单测；C2 桌面 e2e 新场景；C3/C4 mac 实机人工（未验证项如实列出）。

## D. 文档

- [ ] D1 README「Webhook 触发」章节（curl 签名示例）
- [ ] D2 status.md 登记实施证据

## 未完成项

（实施时填写）
