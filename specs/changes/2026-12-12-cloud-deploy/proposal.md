# 提案：云一键部署（官方镜像 + 一键部署模板 + 生产 compose）

- 状态：**待批准**
- 日期：2026-12-12
- 关联路线图：扩展步骤（建议第六步「云分发」）。定位澄清：Gaia 的「云服务」需求以「一键部署到用户自己的云」满足，不做自营 SaaS；与 2026-12-12-pg-persistence 组合覆盖团队共用形态。

## 问题（均经代码核实）

1. **从未发布过镜像**：`.github/workflows` 下无 docker push / ghcr / build-push 任何步骤（grep 零命中）；镜像只在 `compose.yaml:3-5,20-22` 本地 build。「部署摩擦全场最小」的优势被「没有现成镜像」抵消——云上部署必须 clone 仓库并在目标机本地 build（2C4G 小机跑 maven + 前端构建耗时长且易失败）。
2. **公网安全变量面未进 `.env.example`**：`application.yml` 实际引用 `GAIA_API_KEY`（:35）、`GAIA_AUTH_ENABLED`（:41）、`GAIA_CORS_ALLOWED_ORIGINS`（:44）、`GAIA_LLM_API_KEY`（:53），而 `.env.example` 仅 `GAIA_HTTP_PORT` 与 `GAIA_MCP_PUBLIC_URL` 两条——云部署用户照 .env 配置会漏掉鉴权，与 security-baseline「部署显式开启」的承诺衔接不上。
3. **无一键部署入口**：无 Railway template / Render blueprint / fly.toml / 国内平台模板；README 部署矩阵只有「在线前端 / macOS 桌面 / Docker Compose / 源码」四档。
4. **Pages demo 无在线后端**：gh-pages 前端兜底 apiBase 为 `127.0.0.1:48080`（`apps/console/src/utils/apiConfig.ts:5-24`）——在线 demo 体验断在「没有后端」，转化漏斗在此断裂。

## 拟议范围

### A. 官方镜像发布

1. 新 workflow `release-images.yml`：tag 触发（与 release-desktop 同 tag 并行、互不依赖），buildx 双架构（amd64+arm64，R4）。
2. 镜像形态按 R1 裁决：
   - **A1 双镜像（推荐）**：`ghcr.io/boommanpro/gaia-api`（复用 `apps/api/gaia-workflow/Dockerfile`，其基镜像修正属 springboot3-otel 提案 A7，须先合）+ `ghcr.io/boommanpro/gaia-web`（复用 `apps/console/Dockerfile`）；`compose.cloud.yaml` 消费镜像，用户零本地 build。
   - A2 单镜像：api 内嵌 console 静态资源由 Spring Boot 托管——需后端新增静态资源映射与路径策略，改动面大且镜像体积膨胀，v1 不推荐（理由记录，出现强需求再议）。
3. 标签策略：`vX.Y.Z` + `latest`；镜像不含任何密钥（P-06）。

### B. 一键部署模板

- `deploy-templates/` 目录随仓库维护：`render.yaml`（Render Blueprint）、Railway template 定义、`fly.toml`；国内平台（Sealos / Zeabur）按 R3 裁决是否 v1 做。
- 模板均为「双服务 + api 数据卷」形态（随 R1 变化），不含密钥，首启配置走应用内模型配置页既有流程。

### C. compose.cloud.yaml + 生产部署文档

- `compose.cloud.yaml`：拉 ghcr 镜像（无 build 段）、命名卷、健康检查、可选 Caddy TLS 反代注释段；公网示例默认 `GAIA_AUTH_ENABLED=true` 且要求显式 `GAIA_API_KEY`（与 security-baseline 对齐的安全姿态）。
- DEVELOPMENT.md 部署矩阵更新：镜像直拉 / compose.cloud / 一键平台三档。

### D. `.env.example` 补全

按 application.yml 实际引用补齐 4 个缺失变量（含注释说明哪些公网必填）；security-baseline 落地后如有新增变量一并补。

### E.（可选，R5）Pages demo 连接引导

- gh-pages demo 首次进入且无可用后端时，弹「连接你的 Gaia 实例」引导卡（填实例地址 → `localStorage.apiBaseUrl`——`apiConfig.ts` 既有读取链已支持）；不做官方共享后端（避免运维与数据责任）。

## 需裁决项

| # | 裁决 | 选项 |
|---|---|---|
| R1 | 镜像形态 | A1 双镜像（推荐，零代码改动、忠实现状） / A2 单镜像（后端托管前端，改动面大） |
| R2 | 镜像仓库 | ghcr.io（推荐，与 GitHub CI 同源） / 加 Docker Hub 同步（国内拉取友好，可后置） |
| R3 | 一键平台范围 | Railway + Render（国际，v1） / 加 Sealos/Zeabur（国内，v1 一并做） |
| R4 | 架构 | amd64+arm64（推荐） / 仅 amd64 |
| R5 | Pages demo 连接引导 | 做（推荐，修复转化漏斗） / 不做 |

## 非目标

- 自营 SaaS、多租户、官方托管实例。
- Helm chart、k8s operator（镜像化稳定后按需另案）。
- 镜像内嵌种子数据/模板（模板种子走 2026-12-12-template-gallery-share 的资源目录）。

## 影响的规则编号

- 无 NC 变更；P-06（镜像、模板、compose.cloud 均不含密钥）；与 2026-12-12-security-baseline 衔接（公网 compose 默认鉴权开启）。

## 设计

见 [design.md](design.md)。

## 验收方案

| # | 验收项 | 命令/方法 |
|---|---|---|
| A1 | 双架构镜像发布 | test tag → ghcr 两镜像 pull + run 冒烟（`/api/health` UP） |
| A2 | compose.cloud 可用 | 干净机 `docker compose -f compose.cloud.yaml up` → 浏览器建流冒烟 |
| A3 | 一键模板 | Render / Railway（Sealos 若做）从模板部署成功并记录 |
| A4 | .env.example 同步 | 脚本/人工核对 application.yml 引用全集 ∈ .env.example |
| A5 | Pages 引导（若 R5 做） | demo 无后端时引导卡出现、填地址后 API 正常（人工） |

## 批准依据

用户 2026-12-12 对「AI 时代云服务与 PC 端基础设施」方向认可并指示出技术方案拍板后执行；镜像命名与仓库（R1–R3）涉及对外发布身份，须用户拍板。
