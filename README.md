# leap-cli

面向开发者与 AI Agent 的轻量命令行工具。

项目采用 **TypeScript + Node.js**。CLI 提供确定、可组合的平台访问能力；Skill 负责识别任务场景并组合 CLI 命令。工程师和 Agent 使用同一套命令与输出契约。

## 环境要求

- Node.js 18.19.0 或更高版本
- npm

Node.js 18 是当前内网部署的兼容基线；由于 Node.js 18 已结束官方维护，后续应在内网基础环境允许时升级到受支持的 LTS 版本。

## 安装

本项目面向内网使用。发布到内部 npm Registry 后，在已配置内部 Registry 的环境中安装：

```bash
npm install -g leap-cli
```

如果需要从源码仓库本地安装：

```bash
npm install -g .
```

npm 包名和安装后的命令名均为 `leap-cli`，实际执行入口为 `dist/cli.js`。

## 本地开发

```bash
npm install
npm run check
```

## 使用

工程师和 Agent 使用同一个 `leap-cli` 命令。全局选项放在第一个命令域之前：

```bash
# 人类可读输出
leap-cli system status

# Agent / 脚本使用单行 JSON
leap-cli --json system status

# 查看命令帮助
leap-cli --help
```

JSON 模式下，最终结果写入 stdout 且只占一行；进度事件写入 stderr，不会污染管道中的 JSON。

## 架构

```text
src/
├── cli.ts                    可执行入口
├── cli/
│   ├── index.ts              根命令、全局选项、根钩子
│   ├── commands/              命令域目录与懒加载注册
│   ├── handlers/              命令处理与结果组织
│   └── hooks/                 全局前置检查
├── runtime/                   本机运行时能力
├── api/
│   └── http/                  远端平台请求基础能力
├── services/                  可选：跨 API 的可复用领域编排
├── auth/                      认证提供者接口
├── presenters/                JSON / text 统一输出
└── utils/                      错误、安全策略和进程工具

skills/                         Agent Skills
skill-template/                 Skill 模板
scripts/                        仓库级工程脚本
test/                           自动化测试
docs/                           架构与调用链说明
```

详细分层、懒加载边界、输出契约和写操作安全策略见 [架构说明](docs/architecture.md)。

## 当前实现边界

当前提供 `system status` 作为命令调用示例。该命令读取本机 Node.js 运行时信息，不依赖外部业务服务。通用 HTTP、认证 Provider、Zod 响应校验和写操作预览策略已建立基础能力；具体业务域和真实认证流程按实际需求增加。
