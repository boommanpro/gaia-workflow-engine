# 设计：云一键部署

## CI（release-images.yml，新文件）

- 触发：push tag `v*`（与 release-desktop.yml 同 tag 并行，互不依赖）；`docker/login-action` 登录 ghcr（GITHUB_TOKEN）。
- 两个 job（api / web），各自 `docker buildx build --platform linux/amd64,linux/arm64 --push`：
  - `ghcr.io/boommanpro/gaia-api:$TAG` + `:latest`，上下文 `apps/api/gaia-workflow`（Dockerfile 已多阶段，基镜像 21-jre 修正依赖 springboot3-otel A7 先合）；
  - `ghcr.io/boommanpro/gaia-web:$TAG` + `:latest`，上下文 `apps/console`，build-arg `REACT_APP_API_BASE_URL=/api`（与 nginx 反代一致）。
- 缓存：GHA cache；arm64 用 QEMU（构建时长可接受再考虑 native runner）。

## compose.cloud.yaml（要点）

```yaml
services:
  api:
    image: ghcr.io/boommanpro/gaia-api:${GAIA_VERSION:-latest}
    environment:
      GAIA_AUTH_ENABLED: ${GAIA_AUTH_ENABLED:-false}     # 公网部署必须 true
      GAIA_API_KEY: ${GAIA_API_KEY:-}                     # 公网部署必须配置
      GAIA_MCP_PUBLIC_URL: ${GAIA_MCP_PUBLIC_URL:-}
      GAIA_DB_TYPE: ${GAIA_DB_TYPE:-sqlite}               # pg 时配 GAIA_DB_URL/USER/PASSWORD（2026-12-12-pg-persistence）
    volumes: [gaia_data:/data]
    healthcheck: /api/health
  web:
    image: ghcr.io/boommanpro/gaia-web:${GAIA_VERSION:-latest}
    ports: ["${GAIA_HTTP_PORT:-8080}:8080"]
    depends_on: { api: { condition: service_healthy } }
  # caddy（注释段）：TLS 反代示例，/api 反代 api:48080
volumes: { gaia_data: {} }
```

## 一键部署模板形状（deploy-templates/）

- `render.yaml`：web（env web）+ api（docker + 1GB disk 挂 /data）+ healthCheckPath `/api/health`。
- Railway：template 定义 web/api 两服务 + api 卷。
- `fly.toml`：api 单文件（web 需要静态站点 app，差异说明写在模板 README，避免误导）。
- 平台细节以各平台文档为准；模板不含密钥（P-06），首启模型端点配置走应用内配置页既有流程。
- 每个模板附一句「数据在你自己的卷/磁盘上」定位语（与 README 口径一致）。

## 安全

- 镜像内无密钥、无种子数据；与仓库同源构建。
- `compose.cloud.yaml` 公网示例默认要求 `GAIA_AUTH_ENABLED=true` + `GAIA_API_KEY`；未配置时 api 启动日志 WARN 提醒（security-baseline 落地后升级为可选强制）。
- GitHub Actions 仅使用内置 GITHUB_TOKEN 推 ghcr，不新增第三方凭据。

## 失败处理与回滚

- 镜像发布失败不影响桌面 release（独立 job 独立产物）。
- 回滚 = 引用旧 tag 镜像；`latest` 永远指向最近一次成功发布的 tag（先 push 带 tag 再推 latest，失败不覆盖 latest）。
- 模板部署失败属平台侧，README 提供镜像直拉/compose.cloud 兜底路径。
