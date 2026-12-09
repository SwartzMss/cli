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
npm install
npm run build
npm install -g .
```

npm 包名和安装后的命令名均为 `leap-cli`，实际执行入口为 `dist/cli.js`。

## 离线安装

项目的运行时依赖只有 `commander` 和 `zod`。这两个依赖通过 npm 的 `bundleDependencies` 随安装包一起分发，因此目标环境安装本地压缩包时不需要访问 npm Registry；TypeScript 和 `@types/node` 等开发依赖不会进入离线包。

### 在联网环境生成离线包

确保当前仓库代码已检出，然后执行：

```bash
npm install --no-audit --no-fund
npm run check
npm run pack:offline
```

生成文件：

```text
offline/leap-cli-0.1.0.tgz
```

`pack:offline` 会先检查运行时依赖是否已安装，再调用 `npm pack`；`prepack` 会自动编译 TypeScript。生成的 `.tgz` 包含编译产物、Skills、文档以及两个生产依赖。压缩包适用于支持 Node.js 18.19.0 或更高版本的 Windows、Linux 环境。

也可以从 GitHub Actions 的 **Offline Package** 工作流下载构建产物：进入对应运行记录，在 Artifacts 中下载 `leap-cli-offline-...`，解压后取得 `.tgz` 文件。工作流在 PR、main 分支更新和手动触发时生成离线包，构建产物保留 90 天。

### 在离线环境安装

将 `leap-cli-0.1.0.tgz` 拷贝到目标机器，然后执行：

```bash
npm install -g ./leap-cli-0.1.0.tgz --offline --no-audit --no-fund
leap-cli --help
```

PowerShell 同样使用上述命令；如果文件位于当前目录，也可以写成：

```powershell
npm install -g .\\leap-cli-0.1.0.tgz --offline --no-audit --no-fund
leap-cli --help
```

离线安装只需要目标机器已有 Node.js 和 npm，不需要单独下载或安装 `commander`、`zod`，也不需要安装 TypeScript。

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

## Agent Skills

CLI 与 Skill 分工明确：CLI 提供确定的命令能力，Skill 指导 Agent 识别任务、发现命令或组合业务流程。

| Skill | 适用场景 | 职责 |
| --- | --- | --- |
| `leap-cli` | 了解 leap-cli、发现命令、查看帮助，或调用没有专用业务 Skill 覆盖的基础命令 | 工具级使用说明、命令发现、全局参数和输出约定 |
| `gitlab-mr-review` | GitLab MR 评审、变更分析和合并条件检查 | 组合 GitLab 只读命令，基于 Diff、Pipeline、审批和讨论形成评审结论 |
| `jenkins-build-diagnosis` | Jenkins Job / Build 查询、构建状态和失败诊断 | 组合 Job、Build 和 Console Log 查询，形成有证据的构建诊断 |

三个 Skill 是独立的同级能力，不是 CLI 的子命令，也不是互相嵌套的 Skill。用户任务匹配专项业务 Skill 时，优先使用对应 Skill；基础 `leap-cli` Skill 不重复实现这些业务流程。

Skill 文件随 npm 包中的 `skills/` 目录分发，但安装 CLI 不会自动将 Skill 注册到特定 Agent。需要按目标 Agent 的 Skill 目录规范分别安装或复制。

## GitLab MR 查询

配置 GitLab 实例地址和具有 `read_api` scope 的访问令牌：

```bash
# Bash
export LEAP_CLI_GITLAB_URL="https://gitlab.example.com"
export LEAP_CLI_GITLAB_TOKEN="<read_api-token>"

# PowerShell
$env:LEAP_CLI_GITLAB_URL = "https://gitlab.example.com"
$env:LEAP_CLI_GITLAB_TOKEN = "<read_api-token>"
```

支持的只读命令：

```bash
leap-cli --json gitlab mr get "group/project" 123
leap-cli --json gitlab mr diff "group/project" 123
leap-cli --json gitlab mr pipelines "group/project" 123
leap-cli --json gitlab mr approvals "group/project" 123
leap-cli --json gitlab mr discussions "group/project" 123
```

项目参数可以使用 GitLab Project ID 或完整路径（包含嵌套 group）。MR IID 是项目内的数字编号，不是全局 MR ID。

MR 评审流程由 `gitlab-mr-review` Skill 负责，具体路由见上方 [Agent Skills](#agent-skills)。

## Jenkins 构建查询

配置 Jenkins 实例地址、用户名和该用户的 API Token：

```bash
# Bash
export LEAP_CLI_JENKINS_URL="https://jenkins.example.com"
export LEAP_CLI_JENKINS_USER="build-reader"
export LEAP_CLI_JENKINS_TOKEN="<user-api-token>"

# PowerShell
$env:LEAP_CLI_JENKINS_URL = "https://jenkins.example.com"
$env:LEAP_CLI_JENKINS_USER = "build-reader"
$env:LEAP_CLI_JENKINS_TOKEN = "<user-api-token>"
```

也兼容 `JENKINS_URL`、`JENKINS_USER`、`JENKINS_API_TOKEN`（或 `JENKINS_TOKEN`）。Jenkins URL 可以包含反向代理上下文路径，例如 `https://ci.example.com/jenkins`。认证使用用户名和 API Token 的 HTTP Basic Authentication；凭证不放在 URL 或命令行参数中。

只读命令：

```bash
leap-cli --json jenkins job get "folder/project"
leap-cli --json jenkins job builds "folder/project" 10
leap-cli --json jenkins build get "folder/project" 123
leap-cli --json jenkins build get "folder/project" lastSuccessfulBuild
leap-cli --json jenkins build log "folder/project" 123 200
```

`job builds` 的数量范围为 1-50，`build log` 默认返回最后 200 行，最多 2000 行。当前不提供触发、重试、停止或修改 Jenkins Job / Build 的命令。

构建诊断流程由 `jenkins-build-diagnosis` Skill 负责，具体路由见上方 [Agent Skills](#agent-skills)。

## 架构

```text
src/
├── cli.ts                    可执行入口
├── cli/
│   ├── index.ts              根命令、全局选项、根钩子
│   ├── commands/
│   │   └── domains/           命令域定义（system、gitlab、jenkins）
│   ├── handlers/              命令处理与结果组织（system、gitlab、jenkins）
│   └── hooks/                 全局前置检查
├── runtime/                   本机运行时能力
├── api/
│   ├── gitlab/                 GitLab REST API 与响应模型
│   ├── jenkins/                Jenkins Remote API 与响应模型
│   └── http/                  远端平台请求基础能力
├── services/                  可选：跨 API 的可复用领域编排
├── auth/                      认证提供者接口
├── presenters/                JSON / text 统一输出
└── utils/                      错误、安全策略和进程工具

skills/                         Agent Skills
skill-template/                 Skill 模板
test/                           自动化测试
docs/                           架构与调用链说明
```

详细分层、懒加载边界、输出契约和写操作安全策略见 [架构说明](docs/architecture.md)。

## 当前实现边界

当前包含本机 `system status`、GitLab MR 只读查询和 Jenkins Job / Build 只读查询。Jenkins 支持 Job 状态、最近构建、指定 Build 详情和 Console Log 尾部读取。平台认证通过环境变量提供，API 响应由 Zod 校验；不包含 GitLab MR 写操作或 Jenkins 构建触发、停止、重试和配置修改。
