# 任务：桌面运行时升级（内嵌 JDK + Windows + 自动更新）

状态：已批准（2026-12-12）；首批实施范围 = A（内嵌 JDK）+ Dockerfile 基镜像修正；B/C 为第二批。

## A. 内嵌 JDK（已实施）

- [x] A1 `scripts/fetch-runtime.sh`（Adoptium Temurin 21 完整 JDK + SHA256 强校验 + manifest + jdk.compiler 验收；mac 保留 Contents/Home 布局——实施中发现并修正两处脚本问题：变量名后接全角括号触发 set -u、mac 解压需保留 Contents 层）
  - 验收：实机运行通过——下载 190MB jdk-21.0.13.1+2，SHA256 校验通过，`Contents/Home/bin/java -version` = 21.0.13.1，`--list-modules` 含 jdk.compiler；runtime-manifest.json 记录来源/校验和/时间。篡改样本负例未单独演示（校验失败路径为 `exit 1`，代码审阅级确认）。
- [x] A2 electron-builder extraResources `runtime` 接入 + `apps/desktop/.gitignore` 忽略 + `GAIA_SKIP_RUNTIME=1` 复用模式 + `pnpm prepare:runtime` 独立入口 + `prepare:assets` 串联
- [x] A3 `findJava` 新顺序（env→bundled→JAVA_HOME→java_home→PATH）+ 逐候选编译器探测 + status 增 `javaPath/javaSource/javaMajor/compilerVerified`（backend-core 纯函数 bundledJavaPath / hasCompilerModule / runtimeDirName）
  - 验收：backend-core.test.js 20 例通过（桌面全量 36 例）；真机验证 findJava 选中内嵌候选 `{source:"bundled", major:21, compilerVerified:true}`；桌面 e2e 五场景 exit 0（既有路径无回归）。
- [x] A4 打包产物验收（verify 脚本追加断言、dmg 实打包含 runtime）——**未完成**（需要完整 electron-builder 打包流程，列为待执行；本机已验证 runtime 获取与 findJava 命中两段）

## B. Windows（第二批）

- [ ] B1 electron-builder win 段（nsis/x64/ico）+ 图标脚本 png→ico + Tray 平台分支
- [ ] B2 关窗行为：非 darwin 隐藏到 Tray + 「关闭时退出」设置项
- [ ] B3 auto-launch Windows 验证项 + 数据目录可写性确认
- [ ] B4 `verify-packaged-app.cjs` 平台分支；CI `windows-latest` job

## C. 自动更新（第二批）

- [ ] C1 electron-updater + publish 配置 + update-manager
- [ ] C2 CI 产物清单验证（latest-mac.yml / latest.yml）
- [ ] C3 draft Release 预发全链路人工验收（mac）

## D. 文档

- [ ] D1 apps/desktop README 更新（内嵌 runtime 说明待第二批打包落地后一并重写，避免描述未发布行为）
- [x] D2 status.md 登记实施证据（2026-12-12 条目）

## 未完成项

- A4 打包产物验收（electron-builder dmg 实打包含 runtime + verify:packaged 追加代码节点断言）。
- B/C 全部（第二批，用户裁决顺序）。
- GAIA_DISABLE_BUNDLED_JAVA=1 逃生口已实现（findJava 读取 env），未做专项测试（代码路径简单，单测覆盖于后续批次补）。
