<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/logo-lockup-dark.svg" width="380" />
  <img src="assets/logo-lockup.svg" width="380" alt="Gaia — Open-source visual AI workflow engine" />
</picture>

**Drag your ideas into a workflow — or just tell the AI what you need**

Open-source visual AI workflow engine · Canvas editing × Chat-driven building × Runs locally


[![Stars](https://img.shields.io/github/stars/boommanpro/gaia-workflow-engine?style=flat&color=orange)](https://github.com/boommanpro/gaia-workflow-engine/stargazers)
[![Release](https://img.shields.io/github/v/release/boommanpro/gaia-workflow-engine?style=flat)](https://github.com/boommanpro/gaia-workflow-engine/releases)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat)](./LICENSE)
[![Demo](https://img.shields.io/badge/Live%20Demo-GitHub%20Pages-green?style=flat)](https://boommanpro.github.io/gaia-workflow-engine/)
[![Based on flowgram.ai](https://img.shields.io/badge/based_on-flowgram.ai-blue?style=flat)](https://flowgram.ai/guide/)

[简体中文](./README.md) · [Live Demo](https://boommanpro.github.io/gaia-workflow-engine/) · [Docs](https://boommanpro.github.io/gaia-workflow-engine/#docs) · [Release Log](https://boommanpro.github.io/gaia-workflow-engine/#/releases) · [Issues](https://github.com/boommanpro/gaia-workflow-engine/issues) · [Discussions](https://github.com/boommanpro/gaia-workflow-engine/discussions)

</div>

---

## See what Gaia can do

https://github.com/user-attachments/assets/2530ba1e-3ac2-49c3-835f-87ed9f77b44c

## Highlights

**Drag-and-drop orchestration**
An infinite canvas you can zoom, drag and connect, with minimap, auto-layout, snap lines and more. The node panel ships LLM calls, code execution, HTTP requests, string formatting, variable management, multi-branch conditions (and/or groups + else fallback) and loops.

**Describe it, and the AI builds it**
Describe what you need in the sidebar chat; the AI plans the steps, creates nodes and wires them up — every move visible in real time, interruptible at any point. Run HTTP / Query lookups right in the conversation, with live token usage, plan progress and a fully traceable Trajectory for every tool call.

**Test before you ship**
Run any node in isolation, or the whole flow with one click. Inputs, outputs, execution history and token usage are all visible live.

**Scheduled automation**
Set a cron expression or a simple rule and the workflow runs itself daily or hourly. Missed triggers can skip or catch up once, and run history carries scheduled-trigger markers.

**Every save is a version**
Versions are recorded automatically. Diff any two and switch the active one with a click — change boldly, roll back anytime.

**Config center & observability**
The Agent config center manages model parameters, system prompts, knowledge bases and tool definitions. Switch the execution engine between built-in AgentScope and Volcengine Ark Managed Agents, create workflows from one-click templates, and use the observability API (`/api/agent/metrics/*`) for tool-call, session-run and LLM-ledger statistics.

**Your coding agent can build too**
Gaia ships a built-in MCP server: Claude Code, DeepSeek, Cherry Studio — any streamable-http agent can build workflows inside Gaia while you watch it work on the canvas. See [MCP.md](./MCP.md).

## Documentation

- Project docs: <https://boommanpro.github.io/gaia-workflow-engine/#docs>
- Development guide (quick deploy · run from source · tech stack · data & model endpoints): [DEVELOPMENT.md](./DEVELOPMENT.md)
- MCP integration (let external agents build for you): [MCP.md](./MCP.md)
- flowgram.ai framework docs: <https://flowgram.ai/guide/>

## Contributing

Issues and PRs are welcome. Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/):

1. Fork the repo and create a feature branch
2. Commit your changes and open a Pull Request

## Star History

<a href="https://www.star-history.com/?repos=boommanpro%2Fgaia-workflow-engine&type=date&legend=top-left">
 <picture>
   <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/chart?repos=boommanpro/gaia-workflow-engine&type=date&theme=dark&legend=top-left" />
   <source media="(prefers-color-scheme: light)" srcset="https://api.star-history.com/chart?repos=boommanpro/gaia-workflow-engine&type=date&legend=top-left" />
   <img alt="Star History Chart" src="https://api.star-history.com/chart?repos=boommanpro/gaia-workflow-engine&type=date&legend=top-left" />
 </picture>
</a>
