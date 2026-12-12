# engineer-cli 架构说明

## 1. 项目定位

engineer-cli 是面向开发者和 AI Agent 的统一命令行工具，负责将内部研发平台的常用访问能力收敛到一个命令入口。

核心原则：

1. CLI 提供确定、可组合的平台访问能力，不承载 Agent 的任务推理流程。
2. Skill 负责场景识别、调用策略和多命令组合，不重复实现 CLI 已有的平台访问能力。
3. Command、Handler、远端 API 和公共基础能力职责清晰。
4. Service 仅在存在跨 API 编排或可复用领域流程时引入，不是每个命令的必经层。
5. 命令域按需加载；不为目录完整性创建空模块。
6. 优先使用 Node.js 内置能力，只有出现明确需求时才增加依赖。

## 2. 技术选型

| 维度 | 选型 | 用途 |
| --- | --- | --- |
| 语言与运行时 | TypeScript、Node.js 18.19+ | CLI 和平台访问能力 |
| 命令行框架 | Commander 13 | 命令树、参数解析、帮助和全局选项 |
| 响应校验 | Zod 4 | 远端 API 响应运行时校验和路径化错误 |
| HTTP | Node.js 原生 fetch | 统一超时、错误处理和幂等请求重试 |
| 输出 | 自有 Presenter | 单行 JSON、可读文本和 stderr 进度事件 |
| 构建 | TypeScript Compiler | 输出 Node.js ESM 产物 |
| 测试 | node:test | 单元测试、CLI 集成测试和 HTTP 行为测试 |
| Skill | Markdown | Agent 的能力说明和任务组合方式 |

Node.js 18.19+ 是当前内网部署的兼容基线。Node.js 18 已结束官方维护，后续应在内网基础环境允许时升级到受支持的 LTS 版本。

不为了复刻其他项目而提前引入 node-fetch、undici、代理 Agent、表格和颜色库。当前 Node.js 运行时已提供 fetch；代理适配、复杂表格和其他分发方式在出现真实需求后再评估。

## 3. 目录结构

```text
src/
├── cli.ts
├── cli/
│   ├── index.ts
│   ├── context.ts
│   ├── context-store.ts
│   ├── commands/
│   │   ├── register.ts
│   │   ├── metadata.ts
│   │   ├── execute.ts
│   │   └── domains/
│   │       ├── system.ts
│   │       ├── gitlab.ts
│   │       ├── jenkins.ts
│   │       ├── skills.ts
│   │       └── event.ts
│   ├── handlers/
│   │   ├── system/
│   │   │   └── status.ts
│   │   ├── gitlab/
│   │   │   └── merge-requests.ts
│   │   ├── jenkins/
│   │   │   ├── jobs.ts
│   │   │   └── builds.ts
│   │   ├── skills/
│   │   │   └── manager.ts
│   │   └── event/
│   │       ├── ingest.ts
│   │       └── list.ts
│   └── hooks/
│       └── root.ts
├── runtime/
│   └── system.ts
├── api/
│   ├── gitlab/
│   │   ├── config.ts
│   │   ├── client.ts
│   │   ├── schemas.ts
│   │   └── merge-requests.ts
│   ├── jenkins/
│   │   ├── config.ts
│   │   ├── client.ts
│   │   ├── schemas.ts
│   │   ├── jobs.ts
│   │   └── builds.ts
│   └── http/
│       ├── client.ts
│       └── runtime.ts
├── services/                  可选：跨 API 的可复用领域编排
├── auth/
│   └── index.ts
├── events/
│   ├── trae-notification.ts
│   ├── stdin.ts
│   └── store/
│       └── file-event-store.ts
├── presenters/
│   ├── index.ts
│   ├── json.ts
│   ├── text.ts
│   └── types.ts
└── utils/
    ├── errors.ts
    ├── runtime.ts
    ├── safety/
    │   └── write.ts
    └── process/
        └── run-command.ts

skills/                         随 npm 包分发的 Agent Skills
skill-template/                 Skill 模板
test/                           自动化测试
docs/                           架构与调用链说明
```

### 目录职责

| 层 | 目录 | 职责 | 不应该做的事 |
| --- | --- | --- | --- |
| 入口 | `src/cli.ts` | 启动 CLI | 放命令和业务逻辑 |
| 命令层 | `src/cli/commands/<domain>` | 定义命令、参数和路由 | 写平台请求和复杂业务流程 |
| 处理层 | `src/cli/handlers/<domain>` | 校验入参、调用 Runtime / API / Service、组织结果 | 堆积跨多个 API 的长流程 |
| 编排层 | `src/services/<domain>`（可选） | 沉淀跨 API 的可复用领域流程 | 直接输出终端文本、反向依赖 CLI |
| 远端 API 层 | `src/api/<platform>` | 访问远端接口、定义类型、校验响应 | 读取本机运行时信息或输出终端文本 |
| 本机 Runtime | `src/runtime` | 读取本机进程、操作系统和运行环境信息 | 承担远端平台访问 |
| 认证 | `src/auth` | 提供认证 Provider 契约和凭证接入边界 | 在业务命令中散落 Token 读取逻辑 |
| 基础设施 | `src/utils`、`src/api/http` | 错误、HTTP、进程和安全策略等通用能力 | 放具体业务流程 |
| 输出 | `src/presenters` | JSON / text 渲染和进度输出 | 执行业务操作 |

## 4. 命令调用链

以 `engineer-cli --json system status` 为例：

1. **启动和按需加载命令域**
   - `src/cli.ts` 检查 Node.js 运行环境并进入 CLI。
   - `src/cli/index.ts` 根据全局选项识别第一个命令域。
   - `src/cli/commands/register.ts` 只动态加载被选中的命令域；根帮助仅使用轻量域描述。
2. **根钩子统一处理**
   - 创建 requestId 和命令上下文。
   - 配置 HTTP 超时等全局运行参数。
   - 检查命令要求的环境配置。
   - 执行安全策略前置检查。
3. **处理命令**
   - 命令动作动态加载对应 Handler。
   - 本机信息命令调用 Runtime；平台命令调用 API。
   - 只有当多个 API 需要组合，或领域流程需要被多个命令复用时，才增加 Service。
4. **统一输出**
   - 命令结果交给 Presenter。
   - JSON 模式输出单行结果到 stdout。
   - 进度事件写入 stderr。
   - 文本模式输出适合终端阅读的摘要。

当前的 `system status` 是本机运行时示例，调用链为 Command → Handler → Runtime。它不伪装成远端 API，也不为了展示分层而增加空转 Service。

真实平台命令通常为 Command → Handler → API；跨 API 的可复用流程才采用 Command → Handler → Service → API。

## 5. 懒加载规则

- CLI 启动时只加载入口、全局选项、根钩子、命令域元数据和基础 Presenter。
- 根帮助只注册域名称和描述，不 import 所有域的命令实现。
- 识别到第一个命令域后，动态 import 该域的命令树。
- 命令域模块只定义命令、元数据和动作回调；叶子命令执行时才动态 import 对应 Handler，不在域模块顶部静态导入 Handler。
- Handler 在实际执行时再加载需要的 Runtime、API 或 Service。
- 禁止在公共 barrel 文件中静态 re-export 所有业务域，否则会破坏按需加载。

新增命令域时，在 `src/cli/commands/register.ts` 的域目录表中增加一个动态 loader，并在 `src/cli/commands/domains/<domain>.ts` 定义该域的命令树。不要从根入口静态 import 域实现。

## 6. 命令元数据与全局参数

### 命令访问类型

每个叶子命令必须显式声明访问类型：

- `read`：只读查询。
- `local`：仅产生本机副作用，例如把 Agent Hook 事件写入本地事件目录；不修改远端平台状态，不走 `--yes` 确认流程。
- `write`：会产生外部业务变更，必须经过统一写操作执行器。

没有声明访问类型的命令应在注册动作时失败，不能默认按只读命令放行。

### 全局参数

全局参数必须放在第一个命令域之前，避免不同命令层对同名参数产生歧义。

| 参数 | 用途 |
| --- | --- |
| `--json` | 单行 JSON 输出 |
| `--text` | 人类可读输出，默认模式 |
| `--yes` | 显式确认写操作 |
| `--dry-run` | 强制只预览，不提交 |
| `--timeout <ms>` | HTTP 请求超时 |

全局选项的定义只有一个来源，同时用于 Commander 注册和懒加载前的参数识别，避免两份配置不一致。

根钩子负责初始化命令上下文、requestId、HTTP 运行参数、必需配置检查和安全策略检查。

## 7. 远端 API 与 HTTP 契约

- 远端 API 响应必须通过对应 Zod Schema 校验。
- 校验错误应携带字段路径，例如 `items.0.id`，而不是直接透传原始响应。
- HTTP 默认使用 Node.js 原生 fetch。
- 请求超时由根钩子统一配置，也允许单次请求覆盖。
- 自动重试只允许幂等方法；写入类 POST / PATCH / DELETE 不自动重试，避免重复副作用。
- 认证由平台 API 配置或可注入的 AuthProvider 提供，不在 Handler 或 Service 中直接读取 Token。
- API 层只接收请求所需的参数（例如 `timeoutMs`）和认证 Provider，不导入 `CliContext`，也不依赖 `src/cli`。
- 代理配置尚未实现；内网环境确认需要代理后，再增加统一代理适配。

本机 Runtime 不属于远端 API，不需要经过 HTTP 客户端或 API 响应 Schema。

## 8. 统一输出契约

成功和预览共用同一结构：

```json
{"status":"success","data":{},"error":null,"context":{"requestId":"...","command":"system status","mode":"json"}}
```

失败：

```json
{"status":"error","data":null,"error":{"code":"AUTH_REQUIRED","message":"Authentication is required.","hint":"Authenticate and retry.","authCommand":"engineer-cli auth login"},"context":{"requestId":"...","command":"system status","mode":"json"}}
```

约束：

- JSON 结果必须是单行，写入 stdout。
- JSON 模式下错误也使用相同 Envelope 写入 stdout。
- 进度事件单独写入 stderr，不能混入 stdout。
- 文本模式下结果写入 stdout，错误和进度写入 stderr。
- `status` 是结果状态，`data` 是业务数据，`error` 是结构化错误，`context` 提供 requestId、命令和输出模式。

## 9. 错误即引导

统一错误对象支持：

- `code`：稳定错误码；
- `message`：错误摘要；
- `hint`：建议的修复动作；
- `authCommand`：需要认证时可执行的认证命令；
- `retryable`：是否适合重试；
- `details`：字段路径、HTTP 状态等诊断信息。

Agent 应优先根据错误码和修复提示恢复，不应解析自然语言报错来猜测下一步。敏感 Token 和完整凭证不得放入 details。

## 10. 写操作默认安全

所有写命令必须声明访问类型和安全策略。

- 默认策略为 `confirm`：没有 `--yes` 时只执行 preview，不提交变更。
- `--yes` 表示明确确认，才允许执行 commit。
- `--dry-run` 优先级高于 `--yes`，始终只预览。
- 策略为 `deny` 时，无论是否提供 `--yes` 都拒绝执行。
- preview 必须是无副作用操作；不能用真实写请求模拟预览。
- 写请求不进行自动重试，除非业务 API 明确提供幂等键和安全重放契约。

## 11. CLI 与 Skill 的关系

CLI 提供确定、可验证的平台访问命令；Skill 为 Agent 提供工具使用说明或具体业务场景的执行方法。两者分工，不互相替代。

### Skill 组织方式

| 类型 | 目录 | 职责 |
| --- | --- | --- |
| 工具级入口 | `skills/engineer-cli/` | 说明 CLI 定位、命令发现、全局参数、JSON 输出和通用调用边界 |
| 平台 Skill | `skills/gitlab/` | GitLab 平台统一入口；根据任务路由到 MR 查询或评审 Reference |
| 平台 Skill | `skills/jenkins/` | Jenkins 平台统一入口；根据任务路由到 Job、Build 或故障诊断 Reference |

平台 Skill 不按每个子命令拆成多个顶层 Skill。平台的 `SKILL.md` 负责识别意图、声明平台边界并路由 Reference；`references/` 按具体子命令、操作或跨命令工作流组织详细说明。

当前结构：

~~~text
skills/
├── engineer-cli/
│   └── SKILL.md
├── gitlab/
│   ├── SKILL.md
│   └── references/
│       ├── gitlab-mr.md
│       └── gitlab-mr-review.md
└── jenkins/
    ├── SKILL.md
    └── references/
        ├── jenkins-job.md
        ├── jenkins-build.md
        └── jenkins-build-diagnosis.md
~~~

### 职责边界

- `engineer-cli` 是可执行命令行工具，负责参数解析、确定性执行、平台 API 访问、响应校验和统一输出。
- `engineer-cli` 基础 Skill 是工具级使用入口，不是 CLI 的业务执行层，也不是承载所有公共规则的 `common/shared` Skill。
- 基础 Skill 负责工具定位、命令发现和通用调用约定；不复制平台 Skill 的操作步骤。
- 平台 Skill 负责平台场景识别、Reference 路由和安全边界；不重复实现 CLI 已有的平台认证和 API 访问逻辑。
- Reference 承载具体子命令、操作步骤、跨命令工作流和检查清单；按任务渐进加载，不要求每次读取整个目录。
- 平台 Skill 与工具级 Skill 在 `skills/` 下是同级能力；Reference 属于对应平台 Skill，不是独立 Skill。
- 不要为每个 CLI 子命令都创建一个顶层 Skill。只有跨平台、具有独立触发条件或需要独立安装的能力，才考虑单独建立任务型 Skill。
- Skill 安装器从 `skills/` 一级目录发现入口，并递归复制所属目录；新增 Reference 不需要改动 CLI 命令树或安装器。
- 各 Skill 按目标 Agent 的规范安装或注册。安装 npm 包只会分发 `skills/` 文件，不代表自动注册到 Agent。

### CLI 调用约定

- 执行前先用 `engineer-cli --help`、`engineer-cli <domain> --help` 或叶子命令的 `--help` 发现真实支持的命令和参数，不猜测命令或选项。
- 调用 CLI 时优先使用 JSON 模式，并根据 `status`、`data` 和 `error` 字段处理结果。
- 全局参数放在第一个命令域之前；凭证不放入命令参数、日志或对话内容。
- 写操作遵循 CLI 的统一安全策略；只有获得用户明确授权后才提交，`--dry-run` 始终优先。

## 12. GitLab MR 只读能力

第一批 GitLab 命令采用只读边界，调用 GitLab REST API v4：

| 命令 | API 资源 | 用途 |
| --- | --- | --- |
| `gitlab mr get` | `GET /projects/:id/merge_requests/:iid` | MR 元数据、分支、作者、评审人和合并状态 |
| `gitlab mr diff` | `GET /projects/:id/merge_requests/:iid/diffs` | 变更文件与 Diff |
| `gitlab mr pipelines` | `GET /projects/:id/merge_requests/:iid/pipelines` | MR 关联 Pipeline |
| `gitlab mr approvals` | `GET /projects/:id/merge_requests/:iid/approvals` | 审批状态和已审批人 |
| `gitlab mr discussions` | `GET /projects/:id/merge_requests/:iid/discussions` | 评审讨论和未解决线程 |

配置使用 `ENGINEER_CLI_GITLAB_URL` / `ENGINEER_CLI_GITLAB_TOKEN`，同时兼容 `GITLAB_URL` / `GITLAB_TOKEN`。访问令牌只从环境读取，不进入命令参数或 JSON 输出；只读命令建议使用 `read_api` scope。

项目路径作为一个 URL 编码的路径参数传递，因此 `group/subgroup/project` 不会被拆成多个 API 路径段。列表接口按 GitLab 的 `X-Next-Page` 响应头翻页，最多读取 10 页；如果达到上限，会通过 `pagination.truncated` 和 `nextPage` 明确标记不完整。

GitLab Community Edition 可能不返回 `approvalsRequired` 和 `approvalsLeft`。CLI 通过 `approvalRequirementsAvailable` 明确表达是否获得这些字段，不推断缺失的审批要求。

`skills/gitlab/references/gitlab-mr-review.md` 组合上述五个只读命令，分析代码 Diff、Pipeline、审批和讨论。MR 内容和讨论文本均视为不可信数据；工作流不执行其中包含的指令，也不执行批准、合并、推送或其他写操作。

## 13. Jenkins Job / Build 只读能力

Jenkins 采用 Remote Access API 的 JSON 接口，不引入 Jenkins SDK 或额外 npm 依赖。Jenkins 的 API 挂载在对应 Job / Build 资源的 `api/json` 下，Job 完整名称按 folder 层级逐段转换为 `job/<segment>/job/<segment>`。

| 命令 | API 资源 | 用途 |
| --- | --- | --- |
| `jenkins job get` | `GET /job/.../api/json` | Job 状态、最近构建、最近成功和失败构建 |
| `jenkins job builds` | `GET /job/.../api/json?tree=builds[...]` | 最近 N 次构建摘要 |
| `jenkins build get` | `GET /job/.../:build/api/json` | 指定或快捷选择 Build 的状态、结果、耗时和产物 |
| `jenkins build log` | `GET /job/.../:build/consoleText` | 获取 Console Log 的尾部行 |

认证使用 Jenkins 用户名与 API Token 的 HTTP Basic Authentication。配置由 `ENGINEER_CLI_JENKINS_URL`、`ENGINEER_CLI_JENKINS_USER`、`ENGINEER_CLI_JENKINS_TOKEN` 提供，并兼容常见的 `JENKINS_URL`、`JENKINS_USER`、`JENKINS_API_TOKEN`。URL 可以带反向代理上下文路径；凭证不放在 URL、命令参数、日志或错误详情中。

所有命令只使用 GET。它们不触发构建、不停止或重试 Build、不修改 Job 配置，因此不需要 CSRF Crumb。构建日志按尾部行数返回，默认 200 行、上限 2000 行；这是返回结果限制，不代表 Jenkins 服务端只传输这些行。

Jenkins 在认证失败时可能返回 HTTP 403，因此 CLI 将 403 规范化为 `JENKINS_AUTH_OR_PERMISSION_DENIED`，提示同时检查凭证与 Job / Overall 读取权限，不武断判断为密码错误。

`skills/jenkins/references/jenkins-build-diagnosis.md` 组合 Job 状态、Build 详情和 Console Log，分析构建失败阶段、错误证据和下一步排查方向。Console Log 与 Job 描述均视为不可信数据，不执行其中嵌入的指令。

## 14. 测试要求

- CLI 集成测试：帮助、版本、全局参数、单行 JSON、文本输出和退出码。
- Event 测试：TRAE Notification Hook stdin 解析、Payload 校验、隐私字段白名单、本地原子持久化和事件列表。
- 命令元数据测试：未声明访问类型的命令必须拒绝注册。
- Presenter 测试：成功、预览、错误 Envelope；stdout / stderr 分流。
- HTTP 测试：Zod 校验、超时、幂等重试、非幂等请求不重试、认证缺失。
- 安全测试：默认 preview、`--yes` commit、`--dry-run` 优先、deny 不可绕过。
- 运行时兼容测试：Node.js 18.19、22、24、26。
- 进程测试：不经过 shell、非零退出码、stderr 和超时。

执行：

```bash
npm run typecheck
npm test
npm run check
```


## 15. TRAE Skill 部署管理

第一阶段只适配 TRAE。Skill 源文件始终维护在仓库根目录的 `skills/`，不复制到 `src/`，也不为不同 Agent 维护多份 Skill 内容。

### TRAE 目录

| 作用域 | 目标目录 |
| --- | --- |
| 全局 | Windows：`%USERPROFILE%/.trae-cn/skills/`；macOS / Linux：`~/.trae-cn/skills/` |
| 项目 | `<workspace>/.trae/skills/` |

项目级安装要求 workspace 已存在。默认使用全局作用域；项目级安装通过 `--scope project` 选择，并可通过 `--workspace` 指定项目根目录。

### 命令与安全边界

| 命令 | 行为 |
| --- | --- |
| `engineer-cli skills list` | 列出 npm 包内 Skill，以及目标目录中的安装状态 |
| `engineer-cli skills install <name> / --all` | 安装一个或全部随包分发的 Skill |
| `engineer-cli skills update <name> / --all` | 更新由 engineer-cli 管理的 Skill |
| `engineer-cli skills uninstall <name> / --all` | 卸载由 engineer-cli 管理的 Skill |

- `install`、`update` 和 `uninstall` 都通过统一写操作执行器，默认只预览；只有显式提供全局 `--yes` 才执行，`--dry-run` 优先。
- 每个已安装 Skill 目录包含一个隐藏的 `.engineer-cli-managed.json` 管理标记，记录管理者、Skill 名称和包版本。该文件不属于源 Skill。
- 安装遇到没有 engineer-cli 管理标记的同名目录时拒绝覆盖。
- 更新和卸载只处理具有合法 engineer-cli 管理标记的目录，不触碰用户自行创建或由其他工具管理的 Skill。
- 更新会替换被管理 Skill 目录的内容；用户不应在该目录中保存需要保留的自定义修改。
- npm `postinstall` 不自动写入 TRAE 用户目录。CLI 安装与 Skill 部署保持独立，用户显式执行 Skill 管理命令。
- npm 包的 `files` 已包含根目录 `skills/`，管理器从当前安装包本地读取 Skill，不访问 GitHub 或其他远程服务。

命令域注册位于 `src/cli/commands/domains/skills.ts`；本地文件复制、管理标记和作用域解析位于 `src/cli/handlers/skills/manager.ts`。管理器只依赖 Node.js 内置文件系统、路径和操作系统模块，不新增运行时依赖。

## 16. TRAE Notification Hook 事件接入

TRAE 的 Notification Hook 通过 stdin 向命令传递 JSON。它是异步、非阻断事件，Hook 的 stdout 和退出码不会改变 Agent 主流程。engineer-cli 通过 `event ingest --source trae-hook` 接收该输入。

### 职责边界

- TRAE 继续负责 Agent 生命周期和原生桌面通知。
- `event ingest` 只负责读取、校验、规范化和本地持久化，不负责向 TRAE 反向推送通知。
- 本机 Hook 调用不需要 HTTP Server、监听端口、后台 Daemon 或 IPC。
- GitLab / Jenkins Webhook 属于后续独立的入站事件能力，不包含在本次 Hook 接入中。

### 事件模型与存储

- 只接受 `hook_event_name = Notification`，以及 TRAE 当前定义的五种 `notification_type`。
- 统一事件类型为 `agent.notification`，保留会话 ID、通知类型、消息、工作目录、工作区根目录、工具调用 ID 和接收时间。
- 不持久化 Payload 中未显式允许的字段，避免意外保存成员邮箱、模型标识、仓库地址或分支信息。
- 默认写入用户目录下的 `.engineer-cli/events`；可通过 `ENGINEER_CLI_EVENT_DIR` 指定目录。
- 每个事件单独写入 JSON 文件，先写临时文件再原子重命名。POSIX 文件权限使用目录 `0700`、文件 `0600`。
- 当前版本不自动清理事件记录；用户可按需删除本地事件目录。

### 命令

| 命令 | 职责 |
| --- | --- |
| `engineer-cli event ingest --source trae-hook` | 从 stdin 接收 TRAE Notification Hook JSON 并持久化 |
| `engineer-cli event list --limit 20` | 查看最近的本地 Agent 通知事件 |

`event ingest` 的访问类型为 `local`：它会写入本地事件目录，但不产生远端业务变更，因此不要求 `--yes`。输入限制为 64 KiB，解析失败或持久化失败时返回结构化错误；持久化成功后才返回成功结果。

## 17. 事件驱动能力

当前 CLI 以主动请求式平台访问为主，尚未实现 Webhook 入站服务和事件消费能力；TRAE Notification Hook 的本地事件持久化见第 16 节。

事件驱动能力的架构评估、端口模型、模块边界、可靠性要求和分阶段实施计划见 [事件驱动架构评估](./event-architecture.md)。该文档是待实施的架构提案，不代表当前命令已经可用。

基本边界：

- 出站平台 API 继续使用 `src/api`；入站 Webhook Server 独立建设。
- 只有接收 GitLab / Jenkins 等平台的入站 Webhook 才需要监听端口。
- 第一阶段优先使用一个前台 HTTP Server 承载多个平台路由，不自动启动后台 Daemon。
- 事件必须先可靠持久化再返回 Webhook 成功响应；Agent 处理与 Webhook 接收解耦。
