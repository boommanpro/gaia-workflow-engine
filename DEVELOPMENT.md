# 开发指南（DEVELOPMENT）

> 面向部署与二次开发。产品速览见 [README](./README.md)。

## 快速开始

| 方式 | 适合场景 | 上手耗时 |
|---|---|---|
| [在线体验](https://boommanpro.github.io/gaia-workflow-engine/) | 零安装，先逛逛 | 10 秒 |
| macOS 桌面版 | 个人电脑长期使用 | 约 5 分钟 |
| 官方镜像（compose.cloud） | 服务器部署、团队共用（零本地构建） | 约 3 分钟 |
| 一键平台（Render / Fly / Railway） | 云端部署，免自己装 Docker | 约 5 分钟 |
| Docker Compose（本地构建） | 定制/离线环境、镜像发布前的自验 | 约 10 分钟 |
| 源码运行 | 二次开发 | 需 JDK 21+ / Node 18+ |

> 无论哪种方式，跑通 AI 建流的最后一步相同：在 **管理 → 配置 → 模型配置** 填写一个 OpenAI 兼容端点（API Host / API Key / 模型名），保存即时生效，无需重启。默认执行引擎为内置 AgentScope，也可在配置页切换为火山方舟 Managed Agents。

### macOS 桌面版（最省心）

前后端打包进一个 App，双击即用：

```bash
cd apps/desktop
pnpm install
pnpm build:mac   # 产出 out/Gaia-<version>-mac-{arm64,x64}.dmg 与 .zip
```

双击 dmg 拖入 Applications 即可。运行机器需装有 JDK 21+；未签名包首次打开需右键 → 打开，或执行 `xattr -cr /Applications/Gaia.app`。数据独立存放在 `~/Library/Application Support/Gaia/data/`，关闭窗口后应用在后台运行（菜单栏图标可唤回，支持开机自启动）。细节见 [apps/desktop/README](./apps/desktop/README.md)。

### Docker Compose（服务器推荐）

```bash
cp .env.example .env
docker compose up --build -d
```

打开 <http://localhost:8080> 即用（健康检查 `/api/health`）。数据持久化在命名 volume 中，`docker compose down` 不会丢失。

### 官方镜像 / 一键部署（零本地构建）

```bash
cp .env.example .env          # 公网部署按文件内注释配置安全面（登录 + 实例 Key + CORS）
docker compose -f compose.cloud.yaml up -d
```

拉取 `ghcr.io/boommanpro/gaia-api` / `gaia-web` 多架构官方镜像（push tag `v*` 时 CI 自动发布，
见 `.github/workflows/release-images.yml`）；版本固定用 `.env` 中 `GAIA_VERSION=v1.3.0`。
一键平台模板（Render Blueprint / Fly / Railway 步骤）见 [deploy-templates/](./deploy-templates/README.md)。

<details>
<summary>Docker 运维速查</summary>

```bash
docker compose ps                # 状态
docker compose logs -f web api   # 日志
docker compose up --build -d     # 更新后重建
docker compose down              # 停止（数据保留）
```

- SQLite 文件位于 `api` 容器 `/data/gaia_workflow.db`，由命名 volume 持久化；仅在确认不再需要数据时用 `docker compose down -v` 清空
- SQLite 只支持单写实例，不能水平扩容为多个同时写入的 api 副本
- 若使用需要回连 Gaia 的外部托管引擎（AgentScope Service 等），设置 `GAIA_MCP_PUBLIC_URL=https://你的公网域名`，并让入口把 `/mcp/`（及界面所需 `/api/`）转发到 Compose 的 web 服务；仅本机运行 + 内置 Agent 时保持为空
- 常见故障：502 先看 `docker compose ps` 是否 healthy；SSE 中断检查上游代理未开缓冲；SQLite 权限错误不要覆盖 `/data` 所有权（镜像以非 root 用户写入）

</details>

### 源码运行（开发）

<details>
<summary>展开</summary>

环境要求：Node.js ≥ 18 · JDK ≥ 21（运行环境）· Maven 3.x

```bash
# 前端（端口 3000）
cd apps/console
npm install
npm run dev

# 后端（端口 48080）——首次克隆先安装 base/infra 本地构件
cd apps/api/gaia-workflow
mvn install -DskipTests
cd gaia-workflow-app
mvn spring-boot:run
```

SQLite 数据库 `gaia_workflow.db` 在进程工作目录自动创建，首次启动自动建库建表并写入默认配置。项目按 Java 17 构建，但代码节点在运行时以 `-source 21` 编译，因此**运行环境**需 JDK 21+。

生产部署打包为可执行 jar：

```bash
cd apps/api/gaia-workflow
mvn package -DskipTests
java -jar gaia-workflow-app/target/gaia-workflow-app-0.0.1-SNAPSHOT.jar
```

</details>

## 数据留在你手里

SQLite 单文件存储，数据全部在你自己的电脑或服务器上；模型端点也由你指定（vLLM / Ollama / LM Studio / 任意 OpenAI 兼容网关），在 **管理 → 配置 → 模型配置** 中填写即可。

## 技术栈

| 层级 | 技术 |
|------|------|
| 前端 | React 18 · TypeScript · [flowgram.ai](https://flowgram.ai/guide/) 1.0.12 |
| 后端 | Spring Boot · MyBatis Plus · Java 17（构建）/ 21（运行） |
| 存储 | SQLite 单文件 |
| 交付 | 单 jar · Docker Compose · macOS 桌面版 · GitHub Pages 前端 |
