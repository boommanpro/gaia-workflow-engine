# 设计：桌面运行时升级（内嵌 JDK + Windows + 自动更新）

## 构建期

```text
pnpm build:mac / build:win
  └─ prepare:assets（既有） + prepare:runtime（新增 scripts/fetch-runtime.sh）
       └─ 下载 Temurin JDK 21（Adoptium API，按 platform/arch）
          → SHA256 校验（Adoptium 元数据）→ 解压至 apps/desktop/runtime/<os>-<arch>/
          → 写 runtime-manifest.json（版本、来源 URL、SHA256、下载日期）
  └─ electron-builder：extraResources 增 runtime → Resources/runtime/
```

- `runtime/` 进 `.gitignore`（构建期产物，不入库）；manifest 模板入库。
- `package.json` 增 `prepare:runtime`，并纳入 `build:mac` / `build:win` 编排；`GAIA_SKIP_RUNTIME=1` 供快速迭代。

## 运行期

### findJava 新顺序（backend-core.js 纯函数化）

```
GAIA_JAVA_PATH → GAIA_DISABLE_BUNDLED_JAVA≠1 时 Resources/runtime 内 java
             → JAVA_HOME → (darwin) /usr/libexec/java_home → PATH
```

- 每个候选（含内嵌）统一跑 `parseJavaMajor(-version)` + **编译器探测**：`java --list-modules` 输出含 `jdk.compiler` 才算合格（修正现状只验 `java -version` 的盲区）；探测结果进 `backend-status.json`（诊断字段）。
- 内嵌候选缺失/损坏（manifest 与实际不符）→ 记 status + 落到后续候选，不崩溃。

### Windows

| 项 | 方案 |
|---|---|
| target | electron-builder `win: { target: [nsis], arch: [x64] }`、icon ico（`build/icon.ico`，构建脚本由 icon.svg 生成 png→ico） |
| Tray | 非 template image 专用 ico/png（暗色底适配由构建脚本产两态图标）；点击=菜单（Windows 惯例），菜单项含「打开主窗口」；tray.js 平台分支 |
| 关窗 | 非 darwin：关窗=隐藏到 Tray（与 mac「关窗≠退出」对齐），设置项「关闭窗口时退出」可选；`window-all-closed` 只在显式 quit 时 `app.quit()` |
| auto-launch | 复用 `setLoginItemSettings`；NSIS perMachine/user 安装形态在验收中人工确认登录项生效 |
| 数据目录 | `app.getPath('userData')` 不变（`%APPDATA%\Gaia`）；jar cwd=userData/data → `extracted/` 可写性列入验收确认（Program Files 只读不影响） |
| verify 脚本 | 平台分支：产物路径（`win-unpacked/Gaia.exe`）、进程探测（`wmic`/`tasklist`）、Tray 图标断言复用 |

### 自动更新

```text
electron-builder.yml: publish: { provider: github, repo: boommanpro/gaia-workflow-engine }
main/update-manager.js（新增）:
  启动 30s 后静默 checkForUpdates()（不阻塞窗口）
  有更新 → 下载 → 对话框「重启安装 v<version>」→ quitAndInstall()
  手动入口：应用菜单 + Tray「检查更新」
  失败（断网/404）：静默，status 记录；手动入口给错误反馈
```

- mac：现有 dmg/zip + blockmap 产物直接兼容（GitHub provider）；`latest-mac.yml` 由 electron-builder 生成并随 Release 上传（CI `release-desktop.yml` 无需改上传逻辑，只验证产物清单含 yml）。
- win：nsis + electron-updater；未签名 → updater 校验降级警告（已知边界，文档明示；签名另案）。
- 灰度/多通道：不做（仅 stable）。

## 兼容与迁移

- 既有用户：无系统 JDK 时老版本弹引导下载，新版本直接可用；`GAIA_JAVA_PATH`/`JAVA_HOME` 优先级仍高于内嵌（已有自定义环境不受扰动）。
- e2e：五场景保留；新增「内嵌命中」「Windows 关窗驻留」「更新检查静默失败」三场景（win 场景仅 win runner 跑）。
- `frontend-dist`/`backend jar` extraResources 机制不变，仅增 runtime 一项。

## 安全

- runtime 下载必须 SHA256 校验 + 失败即中止打包（P-06/P-04：来源与校验和入 manifest，不静默换源）。
- 不引入代码执行面变化（后端 jar 与编译约束原样；内嵌仅改变 java 来源）。
- updater 拉取仅走 GitHub Releases HTTPS；不引入第三方更新源。

## 失败处理与回滚

- 内嵌 JDK 损坏/不可用：findJava 落到系统候选，status 记 `bundled_invalid`；仍无可用的走既有 no-java 引导。
- 更新下载失败/校验失败：丢弃缓存，静默；下次启动重查。
- 回滚：runtime 未命中即自动回退系统 JDK（顺序设计使然）；electron-updater 移除 = 删 update-manager 与 publish 配置，无数据残留。
