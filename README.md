# engineer-cli

面向开发者与 AI Agent 的轻量命令行工具。

项目采用 **TypeScript + Node.js**。CLI 提供确定、可组合的平台访问能力；Skill 负责识别任务场景并组合 CLI 命令。工程师和 Agent 使用同一套命令与输出契约。

## 环境要求

- Node.js 18.19.0 或更高版本
- npm

Node.js 18 是当前内网部署的兼容基线；由于 Node.js 18 已结束官方维护，后续应在内网基础环境允许时升级到受支持的 LTS 版本。

## 安装

本项目面向内网使用。发布到内部 npm Registry 后，在已配置内部 Registry 的环境中安装：

```bash
npm install -g engineer-cli
```

如果需要从源码仓库本地安装：

```bash
npm install
npm run build
npm install -g .
```

npm 包名和安装后的命令名均为 `engineer-cli`，实际执行入口为 `dist/cli.js`。

### 从 leap-cli 迁移

在配置了内网 Registry 的环境中安装 `engineer-cli`，并把脚本、计划任务和 TRAE Hook 中的 `leap-cli` 命令改成 `engineer-cli`。两个 npm 包名各自独立，旧版的 `system update` 仍查询 `leap-cli`。

`ENGINEER_CLI_*` 优先于对应的旧版 `LEAP_CLI_*` 配置。若旧版使用默认状态目录，可用 `ENGINEER_CLI_EVENT_DIR` 指向 `~/.leap-cli/events/`，用 `ENGINEER_CLI_DEBUG_DIR` 指向 `~/.local/state/leap-cli/debug/`，继续读取既有数据。

使用 `engineer-cli --yes skills update --all` 更新已安装并由旧版管理的 GitLab 和 Jenkins Skill，再用 `engineer-cli --yes skills install engineer-cli` 安装新名称的通用 Skill。确认新 Skill 可用后，可从同一作用域移除旧的 `leap-cli` Skill。项目级安装在命令末尾加 `--scope project --workspace <项目目录>`。

### 更新 CLI

对通过 npm 全局安装的 CLI，`system update` 从当前 npm 配置的内部 Registry 查询 `latest`，仅在其发布了更高的稳定版本时升级。

```bash
engineer-cli system update                   # 查询并预览
engineer-cli --yes system update             # 查询并安装新版
engineer-cli --yes --dry-run system update   # 强制仅预览
engineer-cli --json system update            # 查询新版和结构化发布说明
```

有新版且 Registry 提供发布说明时，预览和安装结果会显示目标版本的发布原因和变更条目。脚本和 Agent 可从单行 JSON 的 `data.releaseNotes.reason` 和 `data.releaseNotes.changes` 读取。旧版包缺少发布说明时，仍可正常预览和升级。

需要定期自动更新时，可让 cron 或 Windows 任务计划程序执行 `engineer-cli --json --yes system update`。计划任务需使用对应的 Node.js、npm 全局安装路径和内网 Registry 配置。更新成功后，下一次运行使用新版本。

### 发布说明

发布新版本时，同步修改 `package.json` 的 `version` 和 `engineerReleaseNotes`。例如，发布 `0.2.0` 时可以填写：

```json
{
  "version": "0.2.0",
  "engineerReleaseNotes": {
    "version": "0.2.0",
    "reason": "让用户在决定是否升级前了解版本变更。",
    "changes": ["system update 显示新版的发布说明。"]
  }
}
```

从源码目录执行 `npm publish` 到已配置的内部 Registry。发布前会检查说明的版本是否匹配，以及原因和变更条目是否填写。Registry 会随包版本保存这份说明。

## 本地开发

```bash
npm install
npm run check
```

## 使用

工程师和 Agent 使用同一个 `engineer-cli` 命令。全局选项放在第一个命令域之前：

```bash
# 人类可读输出
engineer-cli system status

# Agent / 脚本使用单行 JSON
engineer-cli --json system status

# 查看命令帮助
engineer-cli --help
```

JSON 模式下，最终结果写入 stdout 且只占一行；进度事件写入 stderr，不会污染管道中的 JSON。

## Agent Skills

CLI 与 Skill 分工明确：CLI 提供确定的命令能力，Skill 指导 Agent 识别任务、发现命令或组合业务流程。

| Skill | 适用场景 | 职责 |
| --- | --- | --- |
| `engineer-cli` | 了解 engineer-cli、发现命令、查看帮助，或调用没有专用业务 Skill 覆盖的基础命令 | 工具级使用说明、命令发现、全局参数和输出约定 |
| `gitlab` | GitLab 平台操作：MR 查询、Diff、Pipeline、审批、讨论和评审 | 平台入口，根据任务按需加载 MR 命令说明或评审工作流 |
| `jenkins` | Jenkins 平台操作：Job、Build、近期构建、Console Log 和故障诊断 | 平台入口，根据任务按需加载 Job、Build 或诊断工作流 |

三个 Skill 是独立的同级入口，不是 CLI 的子命令，也不是互相嵌套的 Skill。`gitlab` 和 `jenkins` 分别代表平台能力；具体子命令和跨命令工作流放在各自的 `references/` 中，由平台 Skill 按任务渐进加载。基础 `engineer-cli` Skill 只负责工具通用使用方式。

Skill 文件随 npm 包中的 `skills/` 目录分发。当前第一阶段适配 TRAE，安装 CLI 后通过 `engineer-cli skills install` 将 Skill 部署到 TRAE 的技能目录。

### TRAE Skill 安装与管理

默认安装到当前用户的 TRAE 全局目录：

- Windows：`%USERPROFILE%/.trae-cn/skills/`
- macOS / Linux：`~/.trae-cn/skills/`

也可以安装到当前项目的 `.trae/skills/`，项目目录必须已经存在。

```bash
# 查看包内 Skill 及目标目录中的安装状态
engineer-cli skills list

# 预览安装全部 Skill（默认只预览，不写入）
engineer-cli skills install --all

# 确认后安装全部 Skill
engineer-cli --yes skills install --all

# 安装单个 Skill
engineer-cli --yes skills install gitlab

# 安装到项目目录
engineer-cli --yes skills install --all --scope project --workspace .

# 更新由 engineer-cli 管理的 Skill
engineer-cli --yes skills update --all

# 卸载由 engineer-cli 管理的 Skill
engineer-cli --yes skills uninstall --all
```

说明：

- `skills install`、`skills update` 和 `skills uninstall` 默认只预览；必须在命令域前添加全局参数 `--yes` 才会执行文件变更，`--dry-run` 始终优先。
- 默认作用域为 `global`；`--scope project` 使用指定的 `--workspace`，未指定时使用当前工作目录。
- 安装时不会覆盖已有的同名目录。只有包含 engineer-cli 管理标记的 Skill 才能由 `update` 或 `uninstall` 修改或删除。
- `update` 会替换对应的 engineer-cli 管理目录内容；请勿在已安装目录内维护需要保留的本地修改。
- npm 安装不会自动修改 TRAE 配置目录，Skill 部署由用户显式执行上述命令。

### TRAE Notification Hook

TRAE 的 Notification Hook 可以把 Agent 完成任务、等待授权或等待用户补充信息等通知事件通过 stdin 交给 engineer-cli。它是本地命令调用，不需要启动 HTTP 服务或开放端口。

将以下 Hook 组手动合并到现有全局 `%USERPROFILE%/.trae-cn/hooks.json`（Windows）或 `~/.trae-cn/hooks.json`（macOS / Linux），也可以放到项目级 `.trae/hooks.json`。不要覆盖已有 Hook 配置：

```json
{
  "version": 1,
  "hooks": {
    "Notification": [
      {
        "matcher": "^(idle_prompt|permission_prompt|document_review|ask_user_question|browser_interaction)$",
        "hooks": [
          {
            "type": "command",
            "command": "engineer-cli event ingest --source trae-hook",
            "timeout": 10
          }
        ]
      }
    ]
  }
}
```

验证和查看本机事件：

```bash
engineer-cli event list --limit 20
```

默认事件目录为 `~/.engineer-cli/events/`（Windows 为当前用户目录下的 `.engineer-cli/events`）；可通过 `ENGINEER_CLI_EVENT_DIR` 覆盖。当前只接收 TRAE Notification 事件，不启动后台服务、不向外部 IM 推送，也不反向注入 TRAE 原生通知。Hook 具体字段、隐私范围和配置说明见 [TRAE Notification Hook Reference](skills/engineer-cli/references/trae-notification-hook.md)。

## GitLab MR 查询

配置 GitLab 实例地址和具有 `read_api` scope 的访问令牌：

```bash
# Bash
export ENGINEER_CLI_GITLAB_URL="https://gitlab.example.com"
export ENGINEER_CLI_GITLAB_TOKEN="<read_api-token>"

# PowerShell
$env:ENGINEER_CLI_GITLAB_URL = "https://gitlab.example.com"
$env:ENGINEER_CLI_GITLAB_TOKEN = "<read_api-token>"
```

支持的只读命令：

```bash
engineer-cli --json gitlab mr get "group/project" 123
engineer-cli --json gitlab mr diff "group/project" 123
engineer-cli --json gitlab mr pipelines "group/project" 123
engineer-cli --json gitlab mr approvals "group/project" 123
engineer-cli --json gitlab mr discussions "group/project" 123
```

项目参数可以使用 GitLab Project ID 或完整路径（包含嵌套 group）。MR IID 是项目内的数字编号，不是全局 MR ID。

MR 查询和评审由 `gitlab` Skill 统一路由，具体命令与评审流程按需读取其 `references/`。

## Jenkins 构建查询

配置 Jenkins 实例地址、用户名和该用户的 API Token：

```bash
# Bash
export ENGINEER_CLI_JENKINS_URL="https://jenkins.example.com"
export ENGINEER_CLI_JENKINS_USER="build-reader"
export ENGINEER_CLI_JENKINS_TOKEN="<user-api-token>"

# PowerShell
$env:ENGINEER_CLI_JENKINS_URL = "https://jenkins.example.com"
$env:ENGINEER_CLI_JENKINS_USER = "build-reader"
$env:ENGINEER_CLI_JENKINS_TOKEN = "<user-api-token>"
```

也兼容 `JENKINS_URL`、`JENKINS_USER`、`JENKINS_API_TOKEN`（或 `JENKINS_TOKEN`）。Jenkins URL 可以包含反向代理上下文路径，例如 `https://ci.example.com/jenkins`。认证使用用户名和 API Token 的 HTTP Basic Authentication；凭证不放在 URL 或命令行参数中。

只读命令：

```bash
engineer-cli --json jenkins job get "folder/project"
engineer-cli --json jenkins job builds "folder/project" 10
engineer-cli --json jenkins build get "folder/project" 123
engineer-cli --json jenkins build get "folder/project" lastSuccessfulBuild
engineer-cli --json jenkins build log "folder/project" 123 200
```

`job builds` 的数量范围为 1-50，`build log` 默认返回最后 200 行，最多 2000 行。当前不提供触发、重试、停止或修改 Jenkins Job / Build 的命令。

Job、Build 查询和构建诊断由 `jenkins` Skill 统一路由，具体操作说明按需读取其 `references/`。


## Linux Core Dump 分析

第一阶段的 `debug` 域面向 Linux 本机 Core Dump 分析。运行环境需要 Node.js 18.19+、GDB 和 GNU binutils（`readelf`）；不要求启动 Agent、HTTP 服务或后台进程。

先检查本机工具链：

```bash
engineer-cli --json debug doctor
```

检查 Core 与对应 ELF：

```bash
engineer-cli --json debug core inspect \
  --core ./core.1234 \
  --exe ./application
```

创建本地分析会话：

```bash
engineer-cli --json debug core analyze \
  --core ./core.1234 \
  --exe ./application \
  --gdb /usr/bin/gdb \
  --gdb-timeout 60000
```

后续命令通过返回的 Analysis ID 复用会话：

```bash
engineer-cli --json debug core threads --analysis <analysis-id>
engineer-cli --json debug core backtrace --analysis <analysis-id> --all
engineer-cli --json debug core backtrace --analysis <analysis-id> --thread 3
engineer-cli --json debug core frame --analysis <analysis-id> --thread 3 --frame 0 --locals
engineer-cli --json debug core registers --analysis <analysis-id> --thread 3
engineer-cli --json debug core libraries --analysis <analysis-id>
engineer-cli --json debug core export --analysis <analysis-id> --format markdown
```

说明：

- 第一阶段支持 Linux 本机分析；Windows、QNX 和 Android 暂不在此域的支持范围内。
- 分析会话默认保存在 `~/.local/state/engineer-cli/debug/sessions/`；可通过 `ENGINEER_CLI_DEBUG_DIR` 指定状态根目录。
- Core、ELF 和源码不会被复制到会话目录；会话只保存路径、文件元数据和分析证据。
- `debug core analyze`、会话查询和导出只产生本机副作用，不修改远端平台资源，也不需要 `--yes`。
- 导出的证据可能包含绝对路径、函数参数和局部变量；分享前请检查敏感信息。
- CLI 提供调试事实，不自动判断根因；多轮推理和源码调查由外部 Agent / Skill 负责。

## 架构

```text
src/
├── cli.ts                    可执行入口
├── cli/
│   ├── index.ts              根命令、全局选项、根钩子
│   ├── commands/
│   │   └── domains/           命令域定义（system、gitlab、jenkins、event、skills）
│   ├── handlers/              命令处理与结果组织（system、gitlab、jenkins、skills、event）
│   └── hooks/                 全局前置检查
├── events/                    Agent 事件契约、规范化和本地存储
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

当前包含本机 `system status`、TRAE Notification Hook 事件接收与本地查询、Linux Core Dump 分析、GitLab MR 只读查询和 Jenkins Job / Build 只读查询。Jenkins 支持 Job 状态、最近构建、指定 Build 详情和 Console Log 尾部读取。平台认证通过环境变量提供，API 响应由 Zod 校验；不包含 GitLab MR 写操作或 Jenkins 构建触发、停止、重试和配置修改。
