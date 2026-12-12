# 任务：Spring Boot 3.x 升级 + OTel 导出

状态：待批准（proposal.md 未获用户确认前不得实施；本文件不得提前勾选）。

## A. 升级前置

- [ ] A1 升级基线 tag + 当前容器 Java 代码节点失败对照记录（验收 A3 对照证据）

## B. Spring Boot 3.x

- [ ] B1 pom：Boot 3.5.x + mybatis-plus-spring-boot3-starter + 依赖复核（agentscope/Jackson）
- [ ] B2 jakarta 迁移（servlet 3 文件 + annotation 约 12 文件）
- [ ] B3 删除 `GaiaLogback12Slf4j2Provider`；日志行为回归（`[组件名]` 前缀惯例不丢）
- [ ] B4 Dockerfile 基镜像 → temurin:21-jre
  - 验收：A1 全量测试、A2 MCP 回归、A3 容器代码节点冒烟、A4 契约钉子。

## C. OTel

- [ ] C1 micrometer-tracing + OTLP 依赖与配置（默认关）
- [ ] C2 三处 span 边界（workflow / node / llm）+ P-06 属性断言单测
  - 验收：B1/B2（proposal 验收 B1/B2）。

## D. 收尾

- [ ] D1 前端回归：`pnpm test` + `pnpm ts-check`
- [ ] D2 status.md 登记实施证据（含升级前后版本对照）

## 未完成项

（实施时填写）
