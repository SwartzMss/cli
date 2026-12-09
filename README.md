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

## 离线构建依赖

这里提供的是**源码构建依赖包**，不是已经编译好的 CLI 安装包。离线包同时包含生产依赖、开发依赖及其传递依赖，包括 `commander`、`zod`、`typescript`、`@types/node` 等。

### 在联网环境生成依赖包

在联网环境的仓库根目录执行：

```bash
npm run pack:offline-deps
```

脚本会自动完成：

1. 生成并更新 `package-lock.json`，固定依赖版本。
2. 下载锁文件中的全部依赖到独立目录 `.offline-npm-cache/`，包括 devDependencies。
3. 删除当前 `node_modules`，使用 `npm ci --offline` 验证缓存足以完成干净安装。
4. 在离线安装成功后运行 `npm run check`，确认 TypeScript 编译和测试可用。
5. 将锁文件和完整 npm 缓存压缩为一个文件。

生成文件：

```text
offline/leap-cli-build-deps-0.1.0.tar.gz
```

也可以从 GitHub Actions 的 **Offline Build Dependencies** 工作流下载同名 Artifact。每次 PR、main 分支更新或手动触发都会生成，并保留 90 天。

### 在内网环境使用

将源码仓库和 `leap-cli-build-deps-0.1.0.tar.gz` 拷贝到内网，在仓库根目录解压：

```bash
tar -xzf leap-cli-build-deps-0.1.0.tar.gz
```

然后完全离线安装依赖并编译：

```bash
npm ci --offline --no-audit --no-fund --cache .offline-npm-cache
npm run build
```

需要执行完整检查时：

```bash
npm run check
```

PowerShell 同样可以使用 Windows 自带的 `tar` 命令解压和执行上述 npm 命令。

**内网机器仍需预先安装 Node.js（>= 18.19.0）和 npm**，但不需要连接 npm Registry，也不需要手动逐个安装 npm 包。压缩包包含当前项目完整的生产、开发及传递依赖；不包含 Node.js 运行时本身。

依赖发生变化时，在联网环境重新执行 `npm run pack:offline-deps`，并将新生成的依赖包与源码版本一起交付。应使用同一提交对应的依赖包和源码。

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
