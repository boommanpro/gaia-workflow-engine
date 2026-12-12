# 任务：桌面版签名与公证

状态：待批准（R1–R4 未获用户逐项拍板前不得实施；本文件不得提前勾选）。

## A. macOS 签名 + 公证（依赖 R1）

- [ ] A1 Apple Developer Program 注册 + Developer ID 证书签发（用户操作，产出 P12）
- [ ] A2 entitlements.mac.plist + electron-builder mac 段（identity / hardenedRuntime）
- [ ] A3 release-desktop.yml：证书导入 Secrets + 公证（notarytool/stapler）步骤
- [ ] A4 内嵌 JDK 下签名/公证实测：entitlements 通过集收敛，记录进 status.md
  - 验收：A1、A2、A3（proposal 验收编号）。

## B. Windows 签名（依赖 R2；若 R2=暂缓则整体挂起）

- [ ] B2-spike（仅 R2 选 Azure Trusted Signing 时）：个人账号可用性与 electron-builder 集成方式验证，结论回填 proposal
- [ ] B1 证书/secrets 配置 + win 段签名配置（与 desktop-runtime 第二批 win 打包任务衔接）
  - 验收：A6。

## C. update feed 前置

- [ ] C1 `publish` 段配置 + latest-mac.yml / latest.yml 产物确认（验收 A4）

## D. 流水线加固

- [ ] D1 tag ↔ package.json version 一致性校验（验收 A5）
- [ ] D2 Release body 签名状态条件话术

## E. 收尾

- [ ] E1 桌面构建全流程回归（验收 A3）
- [ ] E2 status.md 登记实施证据与未验证范围（干净环境首次打开实测项）

## 未完成项

（实施时填写）

## 实施记录（2026-12-12）

**未实施**：R1（Apple Developer $99/年）与 R2（Windows 证书路线）属费用/账号动作，待用户拍板；按拍板结论再进入 A/B 任务。费用无关的 D1（tag↔version 一致性校验）D2（签名状态条件话术）随签名实施一并落地（单独先做会重复改 release 流程）。
