# 实施状态

核查日期：2026-11-08。本文件是状态索引，不是测试报告。2026-11-08 整理：将 2026-10-24 至 11-07 的逐日实施日志压缩为事实索引；过程叙事、参数细节与当日验证输出见 git log 与 changes/ 归档，不再在此堆积。

## 已接入（摘要）

- node-catalog/index.json 登记 16 类节点；defaults.json 12 类可生成默认值；node-schemas 16 份 Draft-07 Schema。NodeCatalog/NodeSchemaRegistry 启动即检查缺失与非法资源（NC-02）。
- 前端模板直接 import 同一份 JSON：深拷贝默认值、数组整体替换、拒绝未知类型；前后端生成清单按 aiCreatable 派生；AI knowledge 在散文缺失时仍返回契约（NC-01/03/04）。
- 单一事实源钉子三件套：前端 inputs 由 x-gaia-form-inputs 派生（defaults 无副本，2026-10-26 收口）；节点尺寸前后端镜像由 WorkflowLayoutEngineNodeSizeContractTest 钉住；动态输出（condition/branches）三端口径（运行时 getOutputParameters / 校验 inferOutputFields / 画布变量引擎）由 specs/node-contracts/fixtures/ 共享样例双端红灯（NC-06）。
- 校验链：WorkflowDslValidator S1 结构 / S2 拓扑（MULTI_START、MULTI_END 均 error）/ S3 schema+端口 / S4 引用；草稿 normalizeDoc 与落版 canonicalize 全入口共用 NodeDataNormalizer；画布保存/AI 工具/落版同一链路（P-03）。
- 画布布局收口后端 ELK layered（WorkflowLayoutEngine：NETWORK_SIMPLEX + 层内居中对齐 dagre 观感、固定 RANDOM_SEED 确定性）；前端 headless 布局链已删除，仅手动「自动整理」保留 FlowGram 内置 dagre；`POST /api/agent/session/{key}/auto-layout` 为验收/运维入口。
- 版本模型（2026-11-04 单身份改版，用户决策）：版本只由「发布」产生，编辑器「保存」退役（本地 IndexedDB 兜底）；发布按内容键路由——恰好等于旧版本则 set-current 指针回拨，否则 applyDsl 生成新版本即生效；is_current 归一化无条件执行（含无 CAS 路径，2026-11-04 修复多 CURRENT 数据完整性）；内容键为全字段比对（拖动即「未发布的修改」，2026-11-04 深夜用户决策改 B）；回滚=指针回拨不产生新版本行（NC-08 口径）。
- AI 侧：画布草稿工具（node add/update 支持 parentId 落 loop 容器、connect 容器内边、get(canvas) 回执含子流程入出参 schema）；ask_user 多轮编排；测试用例 AI 三端点（ai-generate / ai-assertions / ai-diagnose，AI 只起草不落库）；版本说明 AI 代拟（LLM 失败/超时回退确定性摘要）；autoLayout 工具走 ELK。
- llm 凭证策略（2026-10-25 用户决策）：AI 生成时由 get(target=knowledge, nodeType=llm) 的 platformDefaultModel 三值原样填入、必填不自编，**无任何运行时注入**；平台默认单源 AgentModelConfigService.getPlatformDefaultLlmConfig（模型管理全局默认 > llm_config > yml，2026-10-26 修掉两条配置链）；前端经 `GET /api/agent/models/node-default` 预填空位。注意该端点返回明文 apiKey——与节点 inputsValues 明文携带凭证为同一既定暴露面（用户决策）。
- 编辑器呈现层：偏好系统 gaia.editor.prefs（主题/背景/强调色/工具栏位置/密度/添加方式五开关）；图标与副标题单源 nodes/node-visuals.tsx；工具栏「视图/编辑/插入/运行」分组 + 齿轮收纳；侧栏仅表单 + 精简头；description 可空（16 个 schema 根级声明，NodeSchemaDescriptionOptionalTest 钉住不降校验强度）；Schema 查看器（契约⇄实例双栏，前端 import 后端 schema 无第二套规则）；节点 ··· 菜单「导出 JSON」；历史时间线纯版本里程碑（快照不进 UI，撤销走 Ctrl+Z）。
- 2026-11-08：W6 规范债收口——`PUT /api/workflow-version/update` 不再允许修改既有版本 workflowData（NC-08「正式版本不可原地改正文」），仅放行元数据（如描述）更新；回归测试 WorkflowVersionUpdateImmutabilityTest。

## 逐日事实索引

- 2026-10-24：NodeDataNormalizer 吸收模型常见写法（http api.* 提层、start 扁平 outputs 提 properties、code 入参键回填 + 带 language 裸 script 归一）；ChainParser 放行条件/分支多出边汇合；SpEL `.length/.size` 内置访问器；GraalJS fat jar 类加载修复。
- 2026-10-25：编辑器渲染一致性双侧修复（http api.url 包装、template token 空格收敛、fillStaticOutputs 整体对齐 x-gaia-outputs、引用校验前移 + TEMPLATE_REF_FIELD warning、code 入参类型传播、render-compat 存量展示修复）；llm outputMode=text/json 全链路（schema/运行时/校验/表单/提示词五层）；对象输出声明引用驱动补全；SSE 断线对账自愈；凭证策略五批演进收敛为「AI 生成时填入」；30 对话全节点评测（16/30 通过，14 失败归因对话模型编排能力而非平台缺陷）；AgentSkillCatalog 种子按 classpath 内容同步。已知渲染层边界：`.length` 在 PromptEditor 行内徽标显示 Unknown（flowgram 变量树不暴露 length，node_modules 渲染层残余）。
- 2026-10-26：end 顶层唯一（MULTI_END，变更归档 2026-10-26-end-node-uniqueness）；llm 表单双源漂移收口（inputs 由扩展派生、FormInputs.order 按契约行序）；凭证三字段统一 fatal；平台默认配置单源 + node-default 端点。
- 2026-10-28：assignee 节点全量移除（前端注册/后端枚举/校验链；render-compat stripRemovedNodes 幂等剥离存量草稿并过滤悬空边）。
- 2026-10-29：动态输出物化（变更归档 2026-10-29-dynamic-node-output-materialization）；画布布局收口 ELK（尺寸单一来源前端注册表 + 契约测试）。
- 2026-10-30：gaia_workflow_version.source_session 溯源列（SqliteColumnMigrator PRAGMA 探测幂等补列）；版本说明 AI 代拟端点。
- 2026-11-03：ELK 两轮调参对齐 dagre 观感（层间距 ≥100、NETWORK_SIMPLEX、层内居中后处理，观感钉子测试）；历史统一时间线（快照+版本合并展示，「设为生效」直切移除，线上切换唯一入口=编辑器发布生效）。
- 2026-11-04：单身份版本模型（六写入点盘点 W1-W6 后收敛）；多 CURRENT 数据完整性修复；时间线收敛纯版本；内容键标准两轮迭代定为全字段比对；编辑器头部收纳（发布 API 回工作流管理页、测试用例进工具栏）；编辑器 UX 方案一基线（偏好系统/图标单源/工具栏重组/主题 token 化）。
- 2026-11-05：卡片副标题重写（修复 6 处取数字段与 schema 不一致导致的「永不显示」）；description 可空；Schema 查看器；卡片宽 360→300（前端 13 注册表 + 后端 NODE_SIZES + CanvasPlacement 三端同步）。
- 2026-11-06：工具栏/侧栏/节点菜单交互更新；测试用例面板重设计 + AI 三端点。用户决策记录：画布节点交互重设计（芯片紧凑/n8n 方块/双击全面板）暂缓不做。
- 2026-11-07：交互审计 53 项修复（弹窗遮罩竞态/数据守卫/会话与编辑器交互）；测试用例 run workflowCode 分支存量 500 修复（Lombok 实体 toString 误当 JSON 解析）；侧栏精简头；面板统计/操作分两行防跳动；runAll/runOne 补错误反馈与 loading 态。
- 2026-11-08：W6 规范债收口（见已接入末条）；ts-check 29 个既有错误清零并纳入 CI verify（Semi Select 显式泛型实例化 `<Select<T>>`、runtime client DI rebind 显式断言）；运行时 console 扫描收口——后端启动+运行期 WARN/ERROR 清零（networknt x-gaia-* 扩展键注册 NonValidationKeyword、mybatis log-impl StdOutImpl→Slf4jImpl 消 SQL 全量转储），前端 7 路由加载与编辑器/chat 交互 0 告警（useLanguage 订阅微任务化消除 render-phase 跨组件更新、flowgram sortAll stub 警告精确静音补丁 plugins/flowgram-compat.ts）；包管理收口 pnpm（onlyBuiltDependencies 放行 esbuild/core-js）；docs 目录整体移除、checklist 命令 npm→pnpm、本文件瘦身（逐日日志压缩为事实索引）。
- 2026-11-21：外部 agent 建流能力（变更归档 2026-11-21-external-agent-builder）——外部 coding agent（MCP 客户端）作为第三驱动方接入 `/mcp/gaia/{sessionKey}`，与内置 agent 共用同一工具/草稿/事件/校验/落版链路；initialize 懒创建 engine=external_mcp 会话；离线 tools/call 补 tool_call/tool_result/document 事件（托管 Agent 离线路径同受益）；实例级 key（GAIA_API_KEY）默认不鉴权。AI 不落库边界不变。
- 2026-12-01：节点折叠态持久化修复——flowgram 1.0.12 对 WorkflowDocumentOptions 的 toNodeJSON/fromNodeJSON rebind 运行时未生效（实测 doc.options.toNodeJSON===undefined，2026-11-07 的 meta.compact 透传钩子自落地起从未执行过），序列化收口 utils/canvas-serialize（EditorCanvasBridge 两处 binding.toJSON + editor.tsx 发布路径；浏览器拦截发布请求实测 payload 携带 compact:true）；AI 组件配置（component.* 提示词键，agent_prompt_config 同表同优先级，设置中心新「AI 组件配置」页签 /api/admin/agent-config/component-prompt）+ 新建工作流表单 AI 一键填写（POST /api/workflow/ai-suggest-fields，WorkflowFieldSuggestionService 规范为 lowerCamelCase，AI 只起草、编码唯一性仍由 create 校验）；定时任务页列结构对齐（容器满宽、目标工作流新窗口链接、绝对时间、调度/错过信息独立列）。前端 43 文件 261 用例 + ts-check + lint（0 error）通过；后端全量 417 用例通过（2 skipped，含 WorkflowFieldSuggestionServiceTest）。验证边界：浏览器端到端（发布→重进回显折叠、配置页/新建弹窗 UI）因本机 dev 环境挂载退化未走完（两轮 git stash A/B 对照确认画布空渲染/顶栏按钮缺失与本次改动无关，属既有环境问题）。
- 2026-12-06：画布首帧抖动与「未保存」误报收口。抖动：首帧画布先隐藏，节点层尺寸连续两帧稳定（或 480ms 兜底）后再 fitView 并显形（utils/canvas-viewport）；空文档结构键统一为 empty，编辑器订阅不再用空文档重挂（document/structure）；产物右栏自动展开跳过宽度动画（AppShell/shell-slots）。误报：未保存判定由内容指纹与服务端基线比较（document/fingerprint + store.hasUnsyncedChanges），服务端权威内容一律 keepClean；切会话守卫按「画布归属=正要离开的会话」收窄并给出取消/放弃/保存三选一 + 进行中守卫；编辑器「放弃修改并离开」清理无归属画布；`GET /api/agent/session/{key}/document` 回传 boundCode（前端不再只依赖 localStorage 绑定表）。前端 54 文件 315 用例 + ts-check + lint（0 error）+ build 通过；后端 SessionDraftGetOrCreateTest 等 9 用例通过（含新增 boundCode 回归）。浏览器端到端（dev 3020 指向新构建后端 48081 + 数据库副本）：首页建议词 3 个、底部文案、演示画布两次挂载均正常；编辑器 wf_087b971f1357 加载后 6 节点两次采样坐标零跳变、顶部为「✓ 与生效版本一致」、历史弹层 v1.0~v1.19 可开合、改节点文本后出现「● 有未发布的修改」、返回确认框「取消」留守、「放弃修改并离开」回对话页无报错；对话页会话间直接切换无「未保存」弹窗。切会话三选一弹窗未在真实 UI 触发（对话页产物面板是只读预览，AI 内容一律 keepClean，正常路径本就不该出现），其判定规则由 session-switch-guard 单测覆盖。
- 2026-12-12：基础设施首批三件（specs/changes/2026-12-12-*，用户批准后实施）。①模板中心：内置目录 resources/template-catalog（8 份，逐份过 validateForTemplate + 凭证 0 命中钉子测试）；凭证扫描器 WorkflowCredentialScanner（键名命中仅当值非空——剥离后占位不再命中，保证导出→导入往返）；/template/builtin、/{id}/export（默认剥离）、/import（拉取→校验→凭证阻断→source=imported）、/save-from-workflow；gaia_workflow_template 加 category/source 列（SqliteColumnMigrator）；校验链加模板路径豁免项 validateForTemplate——仅豁免「LLM 凭证缺失」fatal（NC-05 白名单「未选择凭证」），占位地址/空 prompt 等其余 fatal 不豁免，落版路径行为不变；前端 /templates 一级页（AppRail 入口 + 分类/搜索/卡片 + 使用/导入/导出）+ 工作流管理「另存为模板」。②MCP 服务面：/mcp/invoke（GaiaMcpInvokeController）——已发布工作流映射为 MCP 工具，inputSchema 由 start outputs 派生（WorkflowInputSchemaSupport，与调度/subflow 同源），tools/call 与 REST invoke 同链路；调用日志口径抽取 WorkflowInvokeLogRecorder 共享（REST invoke 重构接入）；实例级 X-API-Key 与建流面同轨（ApiKeyWebConfig 注册 /mcp/invoke）；前端 Agent 配置中心新「对外服务」页签（端点/片段复制/鉴权横幅/工具清单）+ ApiDocModal MCP 提示条。③桌面内嵌 JDK：scripts/fetch-runtime.sh（Adoptium Temurin 21 完整 JDK + SHA256 强校验 + manifest + jdk.compiler 验收），findJava 顺序 env→bundled→JAVA_HOME→java_home→PATH 且逐候选编译器探测（backend-core 纯函数 bundledJavaPath/hasCompilerModule/runtimeDirName），backend-status.json 增 javaSource/compilerVerified；GAIA_DISABLE_BUNDLED_JAVA=1 逃生口；Dockerfile 基镜像 17-jre→21-jre（修正：17 编译器不支持代码节点 -source 21，容器内 Java 代码节点此前必然失败）。验证：后端全量 mvn test 通过——surefire 汇总 87 个测试类 / 453 用例（0 失败 0 错误 2 skipped，较 12-01 的 417 净增 36，含新增 GaiaMcpInvokeTest 7 例、GaiaWorkflowTemplateControllerTest 11 例、WorkflowCredentialScannerTest 8 例、BuiltinTemplateCatalogTest 5 例）；前端 56 文件 320 用例 + ts-check + lint（0 error）+ build 通过；桌面 36 单测 + e2e 五场景 exit 0 + 主进程模块加载冒烟；fetch-runtime 实机验证通过（jdk-21.0.13.1+2 / SHA256 校验 / Contents/Home 布局 / jdk.compiler 在位），findJava 真机命中内嵌候选 `{source:"bundled", major:21, compilerVerified:true}`。未验证：浏览器端到端（模板中心/对外服务页真实 UI 走查）、真实 MCP 客户端联调、electron-builder 含 runtime 的打包产物（dmg 实打 + verify:packaged 追加断言）、Windows/更新链路（第二批）、容器内代码节点冒烟（基镜像修正的容器验证）。
- 2026-12-12（第二批续，用户「没问题，开始吧」）：首批人工验收关闭——浏览器真实 UI 走查（dev 3020 → 48080 新构建）：模板中心页 8 内置 + 2 用户模板渲染、使用模板弹窗（预填/警示条）、创建→跳转编辑器→画布完整渲染模板 4 节点（Start/HTTP/LLM/End 含凭证必填标红）、对外服务页签（鉴权横幅/端点/三片段/工具清单）、工作流管理更多菜单含「另存为模板」、ApiDocModal 顶部 MCP 提示条；curl 协议级 MCP 联调（initialize/tools/list/tools/call 真实执行 + channel=mcp 日志落库 + 未上架报错）；模板另存/导出（X-Gaia-Scan-Stripped）/导入往返/凭证阻断 422（错误响应不含值）。安全基线 A/B/D 实施并真机双实例验证（详见 specs/changes/2026-12-12-security-baseline/tasks.md）：gaia_user bcrypt、AuthInterceptor /api/** 矩阵（/api/execute 旁路堵上）、/login + 401 闸门 + UserMenu 账号区、CredentialCrypto（enc:v1: 幂等）落库加密（applyDsl/草稿镜像/llm_model/agent_config）+ 读取解密（版本端点/解析漏斗）+ 执行兜底（LlmNode）；CORS 默认同源。校验链新垫片：无。C（代码节点 restricted/subprocess）待下一批——接缝结论：GraalJsEngines 为共享静态引擎，per-exec 超时需独立 Context 架构改动。
- 2026-12-12（模板入口归一完成，用户裁决「冲突，给方案」）：/manage/templates 与 /manage 索引重定向 /templates；设置区移除模板管理项；UserMenu 设置改指 Agent 配置中心；TemplateManagement.tsx 删除；模板中心补「新建空白模板」（start/end 空白 DSL → 模板编辑器）。管理页三能力（选用/创作/元数据）全部收敛到模板中心单页。验证：真机（重定向、设置区、新建空白→/template-editor/tpl-* 标题正确）；前端 56 文件 320 用例 + ts-check + lint（0 error）。验证：后端全量 469 例 0 失败（BUILD SUCCESS，含 AgentDataSeederLlmModelTest 更新到密文契约、CredentialCryptoIntegrationTest 6 例、AuthInterceptorTest 4 例、AuthControllerTest 5 例）；前端 56 文件 320 用例 + ts-check + lint（0 error）；真机双实例矩阵（48080 默认关直通 200；48081 开：管理面 401/execute 旁路 401/统一防枚举文案/登录后 200/登出 401/数据面 Key 自治 200/MCP 本地信任放行/gaia_user bcrypt/gaia_secret.key 0600）。未验证：auth on 的浏览器登录流走查、node-default 审计日志、CORS 预检矩阵单测、C 模式。
- 2026-12-12（模板入口归一第一步，用户追问两页差异后实施）：模板中心补齐管理能力——用户模板卡片增「编辑内容」（跳 /template-editor，原模板管理页独占入口）与「编辑信息」（元数据弹窗：名称/描述/分类可改，编码只读=引用身份）；破坏性收敛（/manage/templates 重定向下线）未做，待用户裁决。验证：真机闭环（编辑信息→保存→卡片实时更新，截图证据）+ 前端 56 文件 320 用例 + ts-check + lint（0 error）。

## 未完成及注意事项

| 规范 | 当前边界 | 后续验收 |
|---|---|---|
| NC-01/03/04 | 非全部画布创建、端口、动态输出统一 | 逐节点接入及一致性测试 |
| NC-02 | validateParams 对目录外类型可能返回空问题 | 所有调用入口先校验类型；不得单独依赖该返回值 |
| NC-05/06 | 未完成统一编译、草稿分级、递归子图和公共绑定语义 | 同文档跨入口一致，图与引用整链回归 |
| NC-07 | 未完成证据失效和完整有限修复协议 | 修改后测试状态过期、结构化错误与预算验证 |
| NC-08 | version 为元数据，NodeCatalog 仍按 type 索引；~~W6 /update 可原地改已发布正文~~（2026-11-08 已收口，见已接入） | type/version 解析、执行产物锁定、发布并发与迁移测试 |
| NC-09 | 未完成知识派生和数据库覆盖冲突同步 | 来源哈希、冲突处理和生成内容只读 |

尚无 contracts/nodes/<type>/v<version> 目录，不得因设计建议而复制一套平行定义；先提交明确迁移计划。

其他运行时注意：`.length/.size` 引用校验已放行但 flowgram 变量树不暴露（渲染层残余，见 2026-10-25 条）；模型管理页全局默认与节点内凭证为同一配置链（getPlatformDefaultLlmConfig），禁用默认条目时回退且不返回空凭证。

## 验证记录的边界

首批实施记录（`docs/node-catalog-p1-implementation.md`，已随 docs 目录移除，git 历史可检索）记录前端 90 项测试及构建通过，后端相关测试通过，前端类型检查未通过。未执行浏览器端到端、真实模型评测、全量后端测试和数据库迁移。本次不把旧记录作为重新验收结果。

后续更新本文件时附代码入口、执行命令及日期；未完成项只有在代码与测试都有证据时才能移入已接入。逐日日志压缩后，新增条目请保持一行事实 + 验证数字的粒度，不再展开过程叙事。
