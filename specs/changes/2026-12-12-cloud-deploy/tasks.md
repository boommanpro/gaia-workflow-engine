# 任务：云一键部署

状态：待批准（proposal.md 未获用户裁决前不得实施；本文件不得提前勾选）。

## A. 官方镜像

- [ ] A1 release-images.yml（buildx 双架构，ghcr push，latest 推进策略）（验收 A1）
- [ ] A2 test tag 全流程演练：两镜像 pull + `/api/health` 冒烟（验收 A1）
- [ ] A3 前置确认：springboot3-otel A7（容器基镜像 21-jre）已合，容器内代码节点编译通过

## B. compose.cloud 与部署矩阵

- [ ] B1 compose.cloud.yaml + Caddy TLS 注释段（验收 A2）
- [ ] B2 公网安全姿态：GAIA_AUTH_ENABLED/GAIA_API_KEY 注入示例 + 未配置 WARN
- [ ] B3 DEVELOPMENT.md 部署矩阵更新（镜像直拉 / compose.cloud / 一键平台）

## C. 一键部署模板

- [ ] C1 render.yaml + Railway template + fly.toml + 模板 README（验收 A3）
- [ ] C2（若 R3 含国内平台）Sealos / Zeabur 模板

## D. 环境变量面

- [ ] D1 `.env.example` 补 GAIA_API_KEY / GAIA_AUTH_ENABLED / GAIA_CORS_ALLOWED_ORIGINS / GAIA_LLM_API_KEY（验收 A4）

## E.（可选，R5）Pages demo 连接引导

- [ ] E1 无后端时「连接你的 Gaia 实例」引导卡 + apiConfig 既有链路验证（验收 A5）

## F. 收尾

- [ ] F1 status.md 登记实施证据与未验证范围（各一键平台实际部署项）

## 未完成项

（实施时填写）

## 实施记录（2026-12-12）

**已实施**：

- A1：.github/workflows/release-images.yml（tag 触发，api/web 双 job，buildx amd64+arm64 推 ghcr，双 tag 同次构建）
- A3：springboot3-otel A7 已在 b40e4fd1 落地（基镜像 21-jre），前置确认通过
- B1/B2：compose.cloud.yaml（拉镜像 + 公网安全姿态 GAIA_AUTH_ENABLED/GAIA_API_KEY + Caddy TLS 注释段 + 未配置启动文档警告）；B3 DEVELOPMENT.md 部署矩阵更新（六档）
- C1：deploy-templates/{render.yaml, fly.toml, README.md}（Railway 以文档步骤提供）
- D1：.env.example 补全 GAIA_API_KEY/GAIA_AUTH_ENABLED/GAIA_CORS_ALLOWED_ORIGINS/GAIA_LLM_API_KEY + 公网必读注释（本提案 D 项 + 与 pg 提案 GAIA_DB_* 一并补齐）

**未完成/未验证**：

- A2 真实镜像构建与推送（需 push tag 触发，本机未演练；YAML 语法已校验 + compose config 通过）
- C2 Sealos/Zeabur 模板（R3 未含国内平台裁决，未做）
- A3 各一键平台实际部署记录（Render/Fly/Railway 需账号操作）
- E1 Pages demo 连接引导未做——既有 ServerConfigGuard 已覆盖「未连后端弹窗配置实例地址」，标注部分覆盖
