# 提案：Spring Boot 3.x 升级 + OTel Trace 导出（含 Docker 基镜像修正）

- 状态：**部分批准（2026-12-12 用户确认：仅「A7 Docker 基镜像 → 21-jre」随首批实施；Boot 升级与 OTel 待后续批次）**
- 日期：2026-12-12
- 类型：简单变更（design 并入本提案，省略独立 design.md 的理由：无持久化与对外接口变更，升级面已由后端调研定位到文件级）。
- 关联路线图：第三步。

## 问题（经代码核实）

1. **Spring Boot 2.7.18 已过 OSS 生命周期**（2023-11 终止），公网服务继续使用意味着无社区安全补丁——技术债清单第一项。
2. **Docker 基镜像与 Java 代码节点冲突（本次调研新发现）**：`Dockerfile` 基镜像 `eclipse-temurin:17-jre-jammy`，而代码节点运行时编译硬编码 `-source 21/-target 21`（`JavaCompiler.java:25`）——**容器化部署下 Java 代码节点必然编译失败**（JDK 17 编译器不支持 release 21）。该冲突与桌面版「内嵌必须 JDK 21+」同根。
3. **观测无生态出口**：观测全部是业务表 + 自写聚合端点（`/api/agent/metrics/*`），无 micrometer/OTel 依赖；企业侧对接（trace 查看、告警）没有标准入口。

## 拟议范围

### A. Spring Boot 2.7.18 → 3.x（最新 3.5.x）

升级触点（调研已定位）：

1. `javax.servlet` → `jakarta.servlet`：3 个文件（`ApiKeyAuthInterceptor`、`GaiaMcpServerController`、`GaiaWorkflowApiInvokeController`）。
2. `javax.annotation.@PostConstruct/@PreDestroy` → `jakarta.annotation`：约 12 个文件。
3. MyBatis-Plus 3.5.3.1 → `mybatis-plus-spring-boot3-starter`（对应版本线）。
4. 删除 logback 1.2 桥接类 `GaiaLogback12Slf4j2Provider`（Boot 3 原生 slf4j2+logback，类内注释早已预告）。
5. 依赖复核：`agentscope-harness 2.0.3` 与 jakarta 栈兼容性（不兼容则升/钉版本，发现阻断如实上报再议）；Jackson dependencyManagement 钉版复核；`javax.script/.sql/.tools` 不动（JDK 自带）。
6. 编译目标维持 Java 17（Boot 3 下限 17，桌面/CI 运行时 21 不受影响）。
7. **Dockerfile 基镜像 → `eclipse-temurin:21-jre`**（修正项 2；同时与桌面版 MIN_JAVA_MAJOR=21 口径对齐）。
8. 端口 48080 与 `/api/health` 契约不变。

### B. OTel Trace 导出（可选项，默认关）

1. 引入 `micrometer-tracing` + `micrometer-registry-otlp`（Boot 3 官方组合，零第三方 SDK 负担）；`gaia.otel.enabled`（默认 `false`）+ `gaia.otel.endpoint`。
2. Span 边界三处：工作流执行（executionId 为 trace 根）、节点执行（子 span，tag=nodeType）、LLM 调用（子 span，tag=model；**属性不含提示词正文与凭证**，P-06）。
3. 业务表观测（既有 `/api/agent/metrics/*`、`workflow_run` 等）**原样保留**——OTel 是出口不是替代（P-07 不替换既有机制）。

## 非目标

- Boot 3.x 内的 Reactive/WebFlux 迁移、虚拟线程调优。
- Micrometer metrics 面板（先只做 trace 出口）。
- GraalJS/JavaCompiler 链路任何改动（`javax.tools` 不受 jakarta 影响，零改动——调研确认）。
- SQLite → PG（用户已决策剔除执行规模化）。

## 影响的规则编号

- P-04：依赖升级属「无单独授权不得自动升级依赖」的显式授权申请，本提案即授权申请；升级前保留升级基线 tag，升级提交独立可回滚。
- P-06：OTel span 属性不含提示词/凭证（测试断言）。
- 不改变 NC-01~NC-10 与 P-01/02/03/05/07。

## 验收方案

| # | 验收项 | 命令/方法 |
|---|---|---|
| A1 | 全量测试 | `mvn -B -pl gaia-workflow-app -am test`（后端 417+ 用例全绿，数字以实际运行为准不复用旧值） |
| A2 | MCP 双端点回归 | `GaiaMcpServerTest` + invoke 新测试通过；curl initialize/tools-list 冒烟 |
| A3 | 容器内 Java 代码节点 | compose 起服务 → 代码节点 `runNode` 冒烟通过（当前基线先记录一次**失败**作为对照证据） |
| A4 | 契约测试 | `NodeCatalogTest`、`WorkflowLayoutEngineNodeSizeContractTest` 等既有钉子全过 |
| B1 | OTel 出口 | 本地 Jaeger/OTLP collector 接收：执行一条含 llm+code 的工作流 → 3 层 span 到达；`enabled=false` 时零导出 |
| B2 | P-06 断言 | 单测：span 属性集合不含提示词正文/apiKey |
| B3 | 前端无感 | `pnpm test`（API 契约无变化）、`pnpm ts-check` |

## 风险与回滚

- 主要风险点：agentscope 与 jakarta 兼容性（若阻断：先落 Docker 修正与 OTel，Boot 升级拆分另批）；MyBatis-Plus starter 行为差异（分页/逻辑删除配置迁移，重点回归 schema 初始化与 migrator）。
- 回滚：独立提交 + 升级基线 tag，revert 单提交即回 2.7.18；OTel 默认关，回滚零成本。

## 批准依据

用户 2026-12-12 指示「其余部分先做方案与验收方案，确认后执行」；本提案为该指示下产出，待用户确认后进入 tasks.md 实施。
