# 一键部署模板

官方镜像（多架构 amd64/arm64，tag 触发 CI 自动发布）：

- `ghcr.io/boommanpro/gaia-api` — 后端（内含 JDK 21，支持 Java 代码节点运行时编译）
- `ghcr.io/boommanpro/gaia-web` — 前端（nginx，`/api` 反代到 api）

数据落你自己的卷/磁盘上（compose 命名卷、Render disk、Fly volume），Gaia 不托管你的数据。

## 公网部署前必做

1. `GAIA_AUTH_ENABLED=true` + `GAIA_ADMIN_USER` / `GAIA_ADMIN_PASSWORD`（首启引导管理员）
2. `GAIA_API_KEY=<强随机串>`（保护 MCP 端点与对外 API 面）
3. 视需要收紧 `GAIA_CORS_ALLOWED_ORIGINS`
4. 模型端点配置在应用内「管理 → 配置 → 模型配置」完成（或注入 `GAIA_LLM_API_KEY` 兜底）

## Render（Blueprint，双服务）

控制台 → New → Blueprint → 选择本仓库（读取 `render.yaml`）。api 带挂载到 `/data` 的持久盘；
healthCheckPath `/api/health`。web 服务默认可从 api 内网地址访问（Render 私有服务名 `gaia-api`）。

## Fly.io（api 单文件）

```bash
fly volumes create gaia_data --size 1
fly launch --no-deploy          # 读取 fly.toml（app 名自定）
fly secrets set GAIA_API_KEY=$(openssl rand -hex 24)
fly secrets set GAIA_AUTH_ENABLED=true GAIA_ADMIN_USER=admin GAIA_ADMIN_PASSWORD=...
fly deploy
```

前端（gaia-web）是 nginx 静态站点 + `/api` 反代：Fly 上建议用本机 `compose.cloud.yaml` 或
Render 双服务形态；若坚持 Fly，则再起一个 web app 并把 `nginx` 上游指向 `gaia-api.internal`。
（差异说明：Fly 静态 app 无反代能力，需 proxy 或自建 nginx 镜像，v1 模板不提供。）

## Railway

Railway 模板经控制台以镜像方式创建两个服务：

1. api：Image `ghcr.io/boommanpro/gaia-api:latest`，挂 Volume 到 `/data`，健康检查 `/api/health`
2. web：Image `ghcr.io/boommanpro/gaia-web:latest`，注入变量 `GAIA_API_URL=http://gaia-api.railway.internal:48080`
3. web 服务 Generate Domain 对外；变量按上面「公网部署前必做」配置

## 本地/服务器 compose（零构建）

```bash
cp .env.example .env    # 按注释配置公网安全面
docker compose -f compose.cloud.yaml up -d
```

## 验证

- `curl http://<host>/api/health` → `{"status":"UP"}`
- 浏览器打开 web 入口，建一条测试工作流并试跑
