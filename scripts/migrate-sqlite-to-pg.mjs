#!/usr/bin/env node
/**
 * SQLite → PostgreSQL 单向搬迁（2026-12-12-pg-persistence 提案 E2）。
 *
 * 一次性工具：把存量 SQLite 库整库搬进 PG（服务「本地用户升级到云部署」），
 * 不承诺持续同步。完成判据 = 逐表行数一致 + 序列校正；不校验业务语义。
 *
 * 依赖：本机可用 `sqlite3` CLI 与 `psql` CLI（无 Node 驱动依赖）。
 * 前置：目标库已由 Gaia（GAIA_DB_TYPE=postgresql 启动一次）建好表结构；
 *       源库停写（停止 Gaia / 桌面版退出）。
 *
 * 用法：
 *   node scripts/migrate-sqlite-to-pg.mjs --sqlite ./gaia_workflow.db \
 *     --pg "postgresql://user:pass@127.0.0.1:5432/gaia" [--truncate]
 *
 * 导入机制：sqlite3 -json 逐表导出 NDJSON → psql \copy 进临时表 →
 * jsonb_populate_recordset(null::表, jsonb_agg(...)) 展开插入（类型按目标表定义自动转换）。
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

const sqlitePath = arg('--sqlite');
const pgUrl = arg('--pg');
const truncate = process.argv.includes('--truncate');

if (!sqlitePath || !pgUrl) {
  console.error('用法: node scripts/migrate-sqlite-to-pg.mjs --sqlite <db路径> --pg <postgresql连接串> [--truncate]');
  process.exit(1);
}

function runSqlite(sql, opts = {}) {
  return execFileSync('sqlite3', ['-json', sqlitePath, sql], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024 * 512,
    ...opts,
  });
}

function runPsql(sql) {
  return execFileSync('psql', [pgUrl, '--quiet', '--set', 'ON_ERROR_STOP=1', '--command', sql], {
    encoding: 'utf8',
  });
}

function runPsqlOutput(sql) {
  return execFileSync('psql', [pgUrl, '--tuples-only', '--no-align', '--command', sql], {
    encoding: 'utf8',
  });
}

const tables = runSqlite(
  "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_gaia_%' ORDER BY name;",
)
  .split('\n')
  .map((s) => s.trim().replace(/,$/, ''))
  .filter(Boolean)
  .filter((s) => /^[a-zA-Z_][a-zA-Z0-9_]*$/.test(s));

console.log(`[migrate] 源库 ${tables.length} 张表`);

if (truncate) {
  for (const table of [...tables].reverse()) {
    try {
      runPsql(`TRUNCATE TABLE "${table}" CASCADE;`);
      console.log(`[migrate] 目标表已清空: ${table}`);
    } catch (e) {
      console.warn(`[migrate] 清空跳过（表可能不存在）: ${table}`);
    }
  }
}

let failures = 0;

for (const table of tables) {
  const raw = runSqlite(`SELECT * FROM "${table}";`).trim();
  const rows = raw ? raw.split('\n').map((line) => line.trim()).filter(Boolean) : [];

  const tmp = join(tmpdir(), `gaia-migrate-${table}-${process.pid}.ndjson`);
  if (rows.length > 0) {
    writeFileSync(tmp, rows.join('\n') + '\n');
    try {
      const targetExists =
        runPsqlOutput(
          `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='${table}';`,
        ).trim() !== '0';
      if (!targetExists) {
        console.error(`[migrate] 目标库缺表 ${table}（请先用 GAIA_DB_TYPE=postgresql 启动一次 Gaia 建表）`);
        failures += 1;
        rmSync(tmp, { force: true });
        continue;
      }
      runPsql(`CREATE TEMP TABLE IF NOT EXISTS gaia_migrate_stage(line text);`);
      runPsql(`TRUNCATE gaia_migrate_stage;`);
      // psql 元命令 \copy 从本地文件流式导入
      execFileSync(
        'psql',
        [pgUrl, '--quiet', '--set', 'ON_ERROR_STOP=1', '--command',
          `\\copy gaia_migrate_stage FROM '${tmp}'`],
        { encoding: 'utf8', shell: false, stdio: ['ignore', 'pipe', 'inherit'] },
      );
      runPsql(
        `INSERT INTO "${table}" ` +
          `SELECT * FROM jsonb_populate_recordset(null::"${table}", ` +
          `(SELECT COALESCE(jsonb_agg(line::jsonb), '[]'::jsonb) FROM gaia_migrate_stage));`,
      );
      console.log(`[migrate] ${table}: ${rows.length} 行已导入`);
    } catch (e) {
      console.error(`[migrate] ${table} 导入失败: ${e.message.split('\n')[0]}`);
      failures += 1;
      rmSync(tmp, { force: true });
      continue;
    }
    rmSync(tmp, { force: true });
  } else {
    console.log(`[migrate] ${table}: 0 行（跳过导入）`);
  }

  // 行数对账
  const sqliteCount = Number(
    execFileSync('sqlite3', [sqlitePath, `SELECT COUNT(*) FROM "${table}";`], { encoding: 'utf8' }).trim(),
  );
  const pgCount = Number(runPsqlOutput(`SELECT COUNT(*) FROM "${table}";`).trim() || '0');
  if (sqliteCount !== pgCount) {
    console.error(`[migrate] 行数不一致: ${table} sqlite=${sqliteCount} pg=${pgCount}`);
    failures += 1;
  } else {
    console.log(`[migrate] 对账通过: ${table} = ${pgCount} 行`);
  }

  // 序列校正（有 identity/serial id 列的表；无则跳过）
  try {
    runPsql(
      `SELECT setval(pg_get_serial_sequence('${table}','id'), COALESCE((SELECT MAX(id) FROM "${table}"), 1));`,
    );
  } catch (e) {
    // 无 id 序列的表跳过
  }
}

if (failures > 0) {
  console.error(`[migrate] 完成但有 ${failures} 个问题；源库只读未动，可 --truncate 后重跑`);
  process.exit(2);
}
console.log('[migrate] 全部表对账通过。重启 Gaia（GAIA_DB_TYPE=postgresql）即切换到 PG 数据。');
