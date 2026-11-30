<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-lockup-dark.svg" width="380" />
  <img src="assets/logo-lockup.svg" width="380" alt="Gaia — 开源可视化 AI 工作流引擎" />
</picture>

**把想法拖成工作流，或者——直接说给 AI 听**

开源可视化 AI 工作流引擎 · 画布编排 × 对话生成 × 本地运行


[![Stars](https://img.shields.io/github/stars/boommanpro/gaia-workflow-engine?style=flat&color=orange)](https://github.com/boommanpro/gaia-workflow-engine/stargazers)
[![Release](https://img.shields.io/github/v/release/boommanpro/gaia-workflow-engine?style=flat)](https://github.com/boommanpro/gaia-workflow-engine/releases)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat)](./LICENSE)
[![Demo](https://img.shields.io/badge/在线演示-GitHub%20Pages-green?style=flat)](https://boommanpro.github.io/gaia-workflow-engine/)
[![Based on flowgram.ai](https://img.shields.io/badge/based_on-flowgram.ai-blue?style=flat)](https://flowgram.ai/guide/)

[English](./README.en.md) · [在线体验](https://boommanpro.github.io/gaia-workflow-engine/) · [文档](https://boommanpro.github.io/gaia-workflow-engine/#docs) · [发布日志](https://boommanpro.github.io/gaia-workflow-engine/#/releases) · [Issues](https://github.com/boommanpro/gaia-workflow-engine/issues) · [Discussions](https://github.com/boommanpro/gaia-workflow-engine/discussions)

</div>

---

## 看看 Gaia 能做什么

https://github.com/user-attachments/assets/2530ba1e-3ac2-49c3-835f-87ed9f77b44c

## 核心亮点

**拖拽即编排**
无限画布自由缩放、拖拽、连线，小地图、自动布局、吸附线等插件齐备；节点面板内置 LLM 调用、代码执行、HTTP 请求、字符串格式化、变量管理、条件分支（and/or 组合条件 + else 兜底）与循环。

**一句话，AI 帮你画**
在侧栏对话里描述需求，AI 分步规划、自动创建节点和连线，每一步实时可见、随时干预；对话中即可发起试跑，token 消耗与计划进度实时预览，执行轨迹（Trajectory）完整可查。

**先试后用**
单个节点可以单独测试，整条流程一键试运行；输入输出、执行历史、token 消耗全部实时可见。

**定时自动化**
给工作流设置 cron 或简单规则，让它每天 / 每小时自己跑；错过的触发可配置跳过或补跑一次，运行历史含定时触发标记。

**每次保存都有版本**
版本自动记录，任意两版 diff 对比，一键切换生效版本——大胆改，随时回。

**配置中心与运行观测**
Agent 配置中心统一管理模型参数、系统提示词、知识库与工具定义；执行引擎可切换内置 AgentScope 或火山方舟 Managed Agents；工作流模板一键创建；运行观测 API（`/api/agent/metrics/*`）提供工具调用、会话运行与 LLM 调用账本统计。

**你的 Coding Agent 也能来搭**
Gaia 内置 MCP 服务端：Claude Code、DeepSeek、Cherry Studio 等任何支持 streamable-http 的 Agent，都能直接在 Gaia 里建工作流——你在画布上看它一步步搭。接入方式见 [MCP.md](./MCP.md)。

## 文档

- 项目文档：<https://boommanpro.github.io/gaia-workflow-engine/#docs>
- 开发指南（快速部署 · 源码运行 · 技术栈 · 数据与模型端点）：[DEVELOPMENT.md](./DEVELOPMENT.md)
- MCP 接入（让外部 Agent 帮你建流）：[MCP.md](./MCP.md)
- flowgram.ai 框架文档：<https://flowgram.ai/guide/>

## 贡献

欢迎 Issue 与 PR。提交信息遵循 [Conventional Commits](https://www.conventionalcommits.org/)：

1. Fork 本仓库并创建功能分支
2. 提交更改并发起 Pull Request

## Star History

<a href="https://www.star-history.com/?repos=boommanpro%2Fgaia-workflow-engine&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=boommanpro/gaia-workflow-engine&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=boommanpro/gaia-workflow-engine&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=boommanpro/gaia-workflow-engine&type=date&legend=top-left" />
 </picture>
</a>
