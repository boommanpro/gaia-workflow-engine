# 提案：桌面版签名与公证（macOS notarization + Windows 签名 + update feed 前置）

- 状态：**待批准（含证书采购费用，须逐项拍板）**
- 日期：2026-12-12
- 视觉稿：无（纯 CI/构建资产变更，无界面）
- 关联路线图：PC 端分发的信任件。desktop-runtime 提案解决「装得上」（内嵌 JDK 已实施，Windows/自动更新在第二批），本提案解决「敢安装、可自动更新」；desktop-runtime 第二批的 electron-updater 依赖本提案的 publish 配置与签名产物。

## 问题（均经代码核实）

1. **macOS 完全不签名**：`electron-builder.yml` `identity: null` + `hardenedRuntime: false`（:34-37，注释「未配置开发者证书：本地分发包不签名」）；release body 明示用户需右键打开或执行 `xattr -cr`（`release-desktop.yml:73`）。每次安装/升级都要绕 Gatekeeper——对「双击即用」定位是持续劝退；内嵌 JDK 后 quarantine 二进制的首次启动体验预计更差（待实测记录）。
2. **无公证**：`release-desktop.yml` 全文无 notarytool/任何公证步骤。
3. **Windows 未签名将更硬**：desktop-runtime 第二批 Windows 打包落地后，未签名 exe 直接触发 SmartScreen 拦截且无「右键打开」等价豁免话术，劝退强度高于 macOS。
4. **无 update feed**：electron-builder 无 publish 段（desktop-runtime 提案问题 4 已记录）；自动更新需要签名后的 `latest-mac.yml` / `latest.yml`。
5. **tag 与版本号无一致性校验**：产物版本来自 `apps/desktop/package.json`（当前 1.3.0），tag 只决定 release 挂靠（`release-desktop.yml:27`）——签名发布流要求两者一致（release note 与 update feed 匹配）。

## 拟议范围

### A. macOS 签名 + 公证

1. 证书：Apple Developer Program（$99/年，R1）签发 Developer ID Application 证书；P12 + 密码入 GitHub Secrets。
2. `electron-builder.yml`：identity 配置、`hardenedRuntime: true`、entitlements 文件（JVM JIT 所需 `com.apple.security.cs.allow-jit`、`allow-unsigned-executable-memory` 等——实施时以 Temurin 21 实测通过集为准并记录进 status.md）。
3. afterSign 公证：notarytool（`APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` secrets）+ stapler；dmg 必公证，zip 按实测结论处理。
4. 失败语义：公证失败 CI 中止发布（R4），不留「习惯性未签名」通道。

### B. Windows 签名（按 R2 二选一）

- **B1 OV 证书**（Sectigo/DigiCert，约 $200–400/年）：P12 入 Secrets + signtool（electron-builder `certificateFile/certificatePassword` 标准路径）。
- **B2 Azure Trusted Signing**（约 $9.99/月）：个人账号可用性未核实；若可行，electron-builder 经 signtoolOptions/自定义 sign 脚本集成——采纳前必须先做 spike 验证（任务 B2-spike）。
- v1 只签安装器与 exe，不覆盖 delta 更新包。

### C. update feed 前置

`publish: { provider: github }` 配置，生成 `latest-mac.yml` / `latest.yml` 随 Release 上传；desktop-runtime 第二批引入 electron-updater 时直接消费，本提案不实现 updater 本体。

### D. 发布流水线加固

1. tag ↔ package.json version 一致性校验（不一致 CI fail）。
2. Release body 的「右键打开 / xattr」话术按签名状态条件生成（签名生效后自动消失）。

## 需裁决项（涉及费用，批准时逐项拍板）

| # | 裁决 | 选项 |
|---|---|---|
| R1 | Apple Developer Program（$99/年） | 注册（推荐，PC 端信任件绕不开） / 暂缓 |
| R2 | Windows 证书路线 | B1 OV 证书 ~$200–400/年（成熟标准路径） / B2 Azure Trusted Signing ~$9.99/月（便宜；个人账号可用性未核实，需 spike） / 暂缓（Windows 未签名发布） |
| R3 | 密钥保管 | 全部 GitHub Actions Secrets（推荐）；涉及 Secrets 清单见下方设计 |
| R4 | 签名/公证失败语义 | 中止发布（推荐） / 降级发未签名包并在 release 明示（不推荐） |

## 非目标

- Linux 打包与签名（desktop-runtime 已定非目标）。
- App Store 上架、企业 MDM/内部分发通道。
- SmartScreen 信誉积累与误报申诉（签名是前提，信誉随安装量自然积累）。

## 影响的规则编号

- 无 NC 变更；P-06 相关：证书密码 / App 专用密码只入 Secrets，不入仓库与构建日志。
- `release-desktop.yml` 为 CI 资产不受 specs 约束，但话术条件生成逻辑在 workflow 内联实现并记录。

## 设计说明（省略独立 design.md 的理由）

纯 CI/构建资产变更，无持久化、无对外接口变更，按 changes/README.md 约定设计并入本提案。

### CI 步骤（release-desktop.yml 增量，mac job）

```yaml
# 1. 导入证书（Security: MACOS_CERTIFICATE_P12 / MACOS_CERTIFICATE_PWD）
#    security create-keychain → import → set-key-partition-list
# 2. pnpm run build:mac            # identity 生效，electron-builder 自动签名
# 3. xcrun notarytool submit <pkg> --keychain-profile gaia --wait
#    （Secrets: APPLE_ID / APPLE_APP_SPECIFIC_PASSWORD / APPLE_TEAM_ID）
# 4. xcrun stapler staple <dmg>    # zip 是否 staple 按实测结论记录
# 5. 校验：codesign -dv --verify-strict + spctl -a -vv
```

### electron-builder.yml 增量

```yaml
mac:
  identity: <Developer ID Application>
  hardenedRuntime: true
  gatekeeperAssess: true
  entitlements: build/entitlements.mac.plist
  entitlementsInherit: build/entitlements.mac.plist
publish:
  provider: github
  owner: boommanpro
  repo: gaia-workflow-engine
```

### GH Secrets 清单

| Secret | 用途 |
|---|---|
| `MACOS_CERTIFICATE_P12` / `MACOS_CERTIFICATE_PWD` | Developer ID 证书与密码 |
| `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` | notarytool 公证 |
| `WINDOWS_CERTIFICATE_P12` / `_PWD`（R2 选 B1） | OV 证书 |
| `AZURE_TRUSTED_SIGNING_*`（R2 选 B2） | Azure 签名账号 |

### entitlements 起点（实施时以公证通过集收敛）

`com.apple.security.cs.allow-jit`、`com.apple.security.cs.allow-unsigned-executable-memory`（JVM JIT/C2 编译代码节点需要）、`com.apple.security.cs.allow-dyld-environment-variables`（排障）。多申请的项以最小化为原则，最终通过集记录进 status.md。

## 验收方案

| # | 验收项 | 命令/方法 |
|---|---|---|
| A1 | mac 产物签名+公证+staple | test tag 触发 CI；`codesign --verify-strict` 与 `spctl -a -vv` 通过；公证日志留存 |
| A2 | 干净 macOS（未装 JDK）首次打开无右键/xattr 步骤 | 干净环境实测并记录；无法取得时明确列未验证项 |
| A3 | 桌面构建回归 | release-desktop 既有步骤（内嵌 JDK 冒烟、桌面单测）全部通过 |
| A4 | update feed 产物 | Release assets 含 `latest-mac.yml` / `latest.yml` |
| A5 | 一致性校验 | 构造不匹配 tag 的 dry-run 失败证据 |
| A6 | Windows 签名（若 R2 采纳） | signtool verify 通过；SmartScreen 行为人工观察（列未验证范围） |

## 批准依据

用户 2026-12-12 对「AI 时代云服务与 PC 端基础设施」方向认可并指示出技术方案拍板后执行；证书采购（R1/R2）属费用支出与账号开通，须用户逐项拍板后才进入实施。
