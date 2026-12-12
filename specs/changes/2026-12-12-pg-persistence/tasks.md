# 任务：PostgreSQL 可切换持久层

状态：待批准（proposal.md 未获用户裁决前不得实施；本文件不得提前勾选）。

## A. 方言收口

- [ ] A1 `MybatisPlusConfig` DbType 按 `GAIA_DB_TYPE` 选择（验收 A1）
- [ ] A2 `AgentPromptSyncer` / `AgentStartupRecovery` 2 处 `datetime('now')` 参数化（验收 A1 回归）

## B. 建表与迁移通道

- [ ] B1 `scripts/generate-pg-schema.mjs` + 生成 `sql/schema-postgresql.sql`（含派生物头注释）
- [ ] B2 verify.yml 追加 `--check` 同步性检查
- [ ] B3 `ColumnMigrator` 接口化 + `PostgresColumnMigrator`（`REQUIRED_COLUMNS` 共用常量）
- [ ] B4 datasource / `spring.sql.init` 按 db_type 装配
  - 验收：A1、A2、A4（proposal 验收编号）。

## C. Testcontainers 集成测试

- [ ] C1 建表齐全 + ColumnMigrator 幂等（验收 A2）
- [ ] C2 关键业务面冒烟：工作流 CRUD / 发布 / 执行 / 定时扫描 / MCP invoke（验收 A3）

## D. 部署面与搬迁

- [ ] D1 compose `pg` profile + `.env.example` 补 `GAIA_DB_*`
- [ ] D2 `scripts/migrate-sqlite-to-pg.mjs` + sqlite fixture 集成测试（验收 A5）
- [ ] D3 compose pg profile 冒烟记录（验收 A6）

## E. 收尾

- [ ] E1 全量 `mvn -B test`（SQLite 路径零回归）+ 桌面构建冒烟
- [ ] E2 status.md 登记实施证据与未验证范围（PG 双架构 compose 实测项）

## 未完成项

（实施时填写）

## 实施记录（2026-12-12）

**已实施（后端 476 测试全绿）**：

- A1：MybatisPlusConfig DbType 按 gaia.db.type（默认 SQLITE，postgresql→POSTGRE_SQL）
- A2：AgentPromptSyncer / AgentStartupRecovery 2 处 datetime('now') → JVM 时间戳参数化
- B1/B2：scripts/generate-pg-schema.mjs + 生成 sql/schema-postgresql.sql（27 处 IDENTITY）+ verify.yml --check
- B3：MigrationColumns 共享清单 + SqliteColumnMigrator（@ConditionalOnProperty sqlite 默认）+ PostgresColumnMigrator（ADD COLUMN IF NOT EXISTS 幂等）
- B4：application.yml 多文档 on-property=postgresql 条件装配（datasource + schema-locations）+ pom postgresql 驱动(runtime)
- C1：PostgresSchemaIntegrationTest（Testcontainers postgres:16：派生 schema 真库执行 + 27 表断言 + 迁移器两轮幂等）——GAIA_PG_IT=true 显式 opt-in 门禁（2026-12-12 CI 实证：GH runner docker info 可通但 Testcontainers 策略链探不到 socket，verify 不再依赖 Docker 可用性；验收在已确认环境执行 GAIA_PG_IT=true mvn test -Dtest=PostgresSchemaIntegrationTest）
- D1：compose.cloud.yaml postgres 服务（profile pg）+ .env.example GAIA_DB_*
- D2：scripts/migrate-sqlite-to-pg.mjs（sqlite3/psql CLI + jsonb_populate_recordset + 行数对账 + 序列校正；node --check 通过）
- E1：全量 mvn test 476 绿（SQLite 路径零回归）

**未完成/未验证**：

- C2 PG 关键业务面冒烟（工作流 CRUD/执行/调度/MCP）：Testcontainers 仅覆盖建表+迁移器，业务面断言待补
- A6 compose pg profile 冒烟：本机无 Docker 未跑
- D2 搬迁脚本真实迁移演练（依赖真实 sqlite 库 + 可达 PG）
- PG 驱动进入镜像后的体积复核（compose.cloud 构建链未跑）
