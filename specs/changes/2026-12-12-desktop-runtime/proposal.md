# 提案：桌面运行时升级（内嵌 JDK + Windows 打包 + 应用内自动更新）

- 状态：**已批准（2026-12-12 用户确认；首批实施第三件中的「内嵌 JDK」部分，Windows/自动更新随第二批）**
- 日期：2026-12-12
- 关联路线图：第一步「桌面版内嵌 JRE」（修正为内嵌 **JDK**，见下）+ 第二步「Windows 打包」+ 自动更新（原路线未显式列，属 PC 端分发必要件）。

## 问题（均经代码核实）

1. **安装摩擦**：桌面版要求用户自装 JDK 21+（`apps/desktop/README.md`），找不到 JDK 时弹窗引导下载 Temurin。对「双击即用」的 PC 端定位这是最大劝退点。
2. **内嵌约束比预想硬**：代码节点编译是**进程内** `ToolProvider.getSystemJavaCompiler()`（`gaia-workflow-infra/.../code/compiler/java/JavaCompiler.java:20`，`-source 21` 硬编码 :25），纯 JRE 下返回 null——**内嵌物必须是含 `jdk.compiler` 模块的 JDK 21+，不是 JRE**。且桌面壳现有 `findJava` 只验证 `java -version`，未验证编译器可用性（`backend-manager.js:125-164`）。
3. **仅 macOS**：electron-builder 无 win/linux target（`electron-builder.yml`）；Tray mac-only（`main.js:259-262`）；`window-all-closed` 非 darwin 直接退出（`main.js:426-430`）与常驻形态冲突；`verify-packaged-app.cjs` 硬编码 mac 路径；图标脚本用 sips/iconutil。
4. **无更新通道**：未引入 electron-updater、无 publish 配置、无 `latest-mac.yml`；分发靠 GitHub Release 手动下载（`release-desktop.yml`）。未签名包叠加无更新通道，用户升级成本每次都是重新安装。

## 拟议范围

### A. 内嵌 JDK 运行时

1. 构建期下载 Temurin JDK 21（`scripts/fetch-runtime.sh`，按平台/arch，采用 Adoptium API 的 SHA256 校验），经 `extraResources` 打进 `Resources/runtime/`；版本号记录在 `runtime-manifest.json`。
2. v1 打**完整 JDK**（正确性优先）；jlink 裁剪为后续优化项（见非目标）。产物体积预期 dmg +~180–200MB 压缩，作为定位取舍明确记录。
3. `findJava` 顺序改为：`GAIA_JAVA_PATH` → **内嵌 runtime** → `JAVA_HOME` → `/usr/libexec/java_home` → PATH；新增编译器可用性探测（`java --list-modules` 含 `jdk.compiler` 即通过），`backend-core.js` 纯函数化并补单测。
4. 逃生口：`GAIA_DISABLE_BUNDLED_JAVA=1` 跳过内嵌项（排障用，文档记录）。

### B. Windows 打包（Linux 本提案不做，见非目标）

1. electron-builder 增 `win` 段：nsis target、ico 图标（图标脚本扩展 png→ico，或交给 electron-builder 自动转换）、x64 起步（arm64 后置）。
2. Tray Windows 形态：非 template image 专用图标；点击开菜单（Windows 惯例），菜单含「打开主窗口」；去掉 mac 专属左键唤窗断言的平台耦合。
3. 关窗行为分平台：Windows 关窗=最小化到 Tray（与 macOS「关窗=隐藏、后端常驻」对齐），设置项「关闭主窗口时」可选退出；`window-all-closed` 相应调整（`main.js:426-430`）。
4. auto-launch 复用 `setLoginItemSettings`（本就跨平台），补 Windows 下 NSIS 安装形态的验证项；数据目录仍走 `app.getPath('userData')`（`%APPDATA%\Gaia`，无需改代码），确认 `extracted/` 解压目录落在可写 cwd（`SpringBootJarExtract` 以 jar 进程 cwd 为基准，桌面版 cwd=userData/data，不受 Program Files 只读影响——列入验收确认项）。
5. `verify-packaged-app.cjs` 平台分支（win 路径 + 进程探测改 `tasklist`/`wmic`）；CI 增 `windows-latest` 打包+验收 job。

### C. 应用内自动更新

1. 引入 `electron-updater`；electron-builder 增 `publish: { provider: github }`（CI 已产 blockmap，mac 接近零成本；win nsis 亦受支持）。
2. 启动后台静默检查 + 应用菜单/Tray「检查更新」手动入口；下载完成后询问重启安装。
3. 未签名现状下：mac 更新流程可用（包内含已 xattr 提示的分发约定不变）；Windows 未签名 nsis 更新有 SmartScreen/校验提示，**作为已知边界记录**，签名证书采购另案。
4. 更新通道仅 stable。

## 非目标

- Linux 打包（需求出现后另案，Tray/路径差异同源可复用）。
- jlink 裁剪运行时（v1 完整 JDK 上线后再评估体积优化，避免一次引入两个变量）。
- 代码签名证书（mac Developer ID / Windows EV）：另案采购与配置。
- 差分更新调优、多通道（beta channel）。

## 影响的规则编号

- 不改变 NC-01~NC-10（后端执行语义零改动；`-source 21` 编译约束原样保留）。
- P-06：`fetch-runtime.sh` 必须做 SHA256 校验；manifest 记录来源与校验和（诚实可追溯）。
- P-04：内嵌 runtime 版本变更走 manifest 记录，不静默替换。

## 设计

详见 [design.md](design.md)。核心数据流：构建期 `prepare:assets` 追加 runtime 获取 → electron-builder `extraResources` 带入 → 运行时 `findJava` 按 A.3 顺序命中内嵌项 → 后端以该 java 拉起（其余编排逻辑不变）。

## 验收方案

| # | 验收项 | 命令/方法 |
|---|---|---|
| A1 | fetch-runtime 校验 | 脚本对篡改样本 SHA256 失败退出（演示记录）；`manifest.json` 记录版本+校验和 |
| A2 | 内嵌 JDK 含编译器 | `java --list-modules` 断言含 `jdk.compiler`（进 verify 脚本） |
| A3 | 无系统 JDK 时内嵌命中 | e2e 新场景：环境隔离下 `findJava` 返回内嵌路径（单测 + 打包产物验收） |
| A4 | Java 代码节点在内嵌 runtime 下可编译执行 | 打包产物验收脚本追加代码节点 runNode 断言 |
| A5 | 既有回归 | `pnpm test`、`pnpm e2e`（五场景不回归） |
| B1 | Windows 产物 | CI `windows-latest` 产出安装包；`verify:packaged` Windows 分支通过（含 Tray 图标非空、子路由、退出回收） |
| B2 | Windows 关窗=驻留 | e2e（win runner）：关窗后 java 进程存活、Tray 可见、重开不重载 |
| B3 | auto-launch（win） | NSIS 安装版人工验证登录项生效（列入未验证项若 CI 无法覆盖） |
| C1 | mac 更新链路 | 以 draft GitHub Release 预发一版，应用内检查→下载→重启安装全链路人工验收 |
| C2 | 更新失败兜底 | 断网/404 时静默失败不阻塞主流程（单测 + 手动） |

## 批准依据

用户 2026-12-12 指示「其余部分先做方案与验收方案，确认后执行」；本提案为该指示下产出，待用户确认后进入 tasks.md 实施。
