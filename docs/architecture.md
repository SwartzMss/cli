# swartz_cli 架构说明

## 1. 项目定位

swartz_cli 是面向开发者和 AI Agent 的统一命令行能力入口。它不仅包装系统命令，还为后续 MCP Server、SDK 和 Skills 提供稳定、可复用的能力边界。

核心原则：

1. CLI 负责参数解析和路由，不承载业务流程。
2. Handler 负责校验命令入参、调用 Service 或 API、组织本次命令结果。
3. Service 负责跨 API 的业务流程复用，不直接向终端输出。
4. API 负责接口访问、类型定义、认证接入和响应 Schema 校验。
5. Presenter 统一负责终端文本和 Agent JSON 输出。
6. Skills 描述 Agent 何时以及如何组合 CLI 能力，不重复实现 CLI 已有功能。
7. 命令域、Handler、Service 和 API 按需加载，不在启动时加载所有业务实现。

## 2. 技术选型

| 维度 | 选型 | 用途 |
| --- | --- | --- |
| 语言与运行时 | TypeScript、Node.js 20+ | CLI、API、Service 和后续 MCP / SDK 共用类型体系 |
| 命令行框架 | Commander 14 | 命令树、参数解析、帮助和全局选项 |
| 响应校验 | Zod 4 | API 响应运行时校验和路径化错误 |
| HTTP | Node.js 原生 fetch | 统一超时、错误处理和幂等请求重试 |
| 输出 | 自有 Presenter | 单行 JSON、可读文本和 stderr 进度事件 |
| 构建 | TypeScript Compiler | 输出 Node.js ESM 产物 |
| 测试 | node:test | 单元测试、CLI 集成测试和 HTTP 行为测试 |
| Skill | Markdown | Agent 的能力说明和工作流 |

不为了复刻其他项目而提前引入 node-fetch、undici、代理 Agent、表格和颜色库。Node.js 20+ 已提供 fetch；代理适配、复杂表格和 Bun 单文件分发在出现真实需求后再增加。

## 3. 目录结构

```text
src/
├── swartz.ts
├── cli/
│   ├── index.ts
│   ├── context.ts
│   ├── context-store.ts
│   ├── commands/
│   │   ├── register.ts
│   │   ├── metadata.ts
│   │   ├── execute.ts
│   │   └── domains/
│   │       └── system.ts
│   ├── handlers/
│   │   └── system/
│   │       └── status.ts
│   └── hooks/
│       └── root.ts
├── services/
│   └── system/
│       └── index.ts
├── api/
│   ├── http/
│   │   ├── client.ts
│   │   └── runtime.ts
│   └── system/
│       └── index.ts
├── auth/
│   └── index.ts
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
```

### 目录职责

| 层 | 目录 | 职责 | 不应该做的事 |
| --- | --- | --- | --- |
| 入口 | `src/swartz.ts` | 启动 CLI | 放命令和业务逻辑 |
| 命令层 | `src/cli/commands/<domain>` | 定义命令、参数和路由 | 写业务流程 |
| 处理层 | `src/cli/handlers/<domain>` | 校验入参、调用 Service / API、组织结果 | 编排跨多个 API 的长流程 |
| 编排层 | `src/services/<domain>` | 沉淀跨 API 的流程复用 | 直接输出终端文本、反向依赖 CLI |
| API 层 | `src/api/<domain>` | 接口访问、类型和响应校验 | 将原始响应形态直接透传给上层 |
| 认证 | `src/auth` | 认证 Provider 契约和凭证接入边界 | 在业务命令中散落 Token 读取逻辑 |
| 基础设施 | `src/utils`、`src/api/http` | 错误、HTTP、进程、安全策略等通用能力 | 放具体业务流程 |
| 输出 | `src/presenters` | JSON / text 渲染和进度输出 | 执行业务操作 |

## 4. 一次命令的调用链

以 `swartz --json system status` 为例：

1. **启动和按需加载命令域**
   - `src/swartz.ts` 检查 Node.js 运行环境并进入 CLI。
   - `src/cli/index.ts` 解析全局参数，识别第一个命令域。
   - `src/cli/commands/register.ts` 只动态加载被选中的命令域；根帮助仅使用轻量域描述，不加载业务实现。
2. **根钩子统一处理**
   - 创建 requestId 和命令上下文。
   - 配置 HTTP 超时等全局运行参数。
   - 检查命令要求的环境配置。
   - 执行安全策略前置检查。
3. **处理层到 API 层**
   - 命令动作动态加载对应 Handler。
   - Handler 动态加载 Service。
   - Service 动态加载对应 API 命名空间。
   - API 访问接口并使用 Zod 校验响应；HTTP 重试仅针对 GET、HEAD、OPTIONS 等幂等方法。
4. **统一输出**
   - 同一个命令结果交给 Presenter。
   - JSON 模式输出单行结果到 stdout。
   - 进度事件写入 stderr。
   - 文本模式输出适合终端阅读的摘要。

当前的 `system status` 是本机运行时适配器示例，不伪造外部业务 API。它用于验证命令域、Handler、Service、API Schema 和 Presenter 的边界。新增真实业务域时，API 层再接入实际服务端点和认证 Provider。

## 5. 懒加载规则

- CLI 启动时只加载入口、全局钩子、命令域元数据和基础 Presenter。
- 根帮助只注册域名称和描述，不 import 所有域的命令实现。
- 识别到第一个命令域后，动态 import 该域的命令树。
- 叶子命令执行时才动态 import 对应 Handler。
- Handler 执行时动态 import Service；Service 执行时动态 import API。
- 禁止在公共 barrel 文件中静态 re-export 所有业务域，否则会破坏按需加载。

新增命令域时，在 `src/cli/commands/register.ts` 的域目录表中增加一个动态 loader，并在 `src/cli/commands/domains/<domain>.ts` 定义该域的命令树。不要从根入口静态 import 域实现。

## 6. 根钩子与全局参数

全局参数必须放在第一个命令域之前，避免不同命令层对同名参数产生歧义。

| 参数 | 用途 |
| --- | --- |
| `--json` | 单行 JSON 输出 |
| `--text` | 人类可读输出，默认模式 |
| `--yes` | 显式确认写操作 |
| `--dry-run` | 强制只预览，不提交 |
| `--timeout <ms>` | HTTP 请求超时 |
| `--verbose` | 额外诊断信息 |

根钩子负责：

- 初始化命令上下文和 requestId；
- 写入 HTTP 运行配置；
- 校验命令声明的必需环境配置；
- 在进入 Handler 前执行安全策略检查。

## 7. API 与 HTTP 契约

- API 响应必须通过对应 Zod Schema 校验。
- 校验错误应携带字段路径，例如 `items.0.id`，而不是直接透传原始响应。
- HTTP 默认使用 Node.js 原生 fetch。
- 请求超时由根钩子统一配置，也允许单次请求覆盖。
- 自动重试只允许幂等方法；写入类 POST / PATCH / DELETE 不自动重试，避免重复副作用。
- 认证通过可注入的 AuthProvider 提供，不在 Handler 或 Service 中直接读取 Token。
- 代理配置尚未实现；内网环境确认需要代理后，再增加统一代理适配。

## 8. 统一输出契约

成功和预览共用同一结构：

```json
{"status":"success","data":{},"error":null,"context":{"requestId":"...","command":"system status","mode":"json"}}
```

失败：

```json
{"status":"error","data":null,"error":{"code":"AUTH_REQUIRED","message":"Authentication is required.","hint":"Authenticate and retry.","authCommand":"swartz auth login"},"context":{"requestId":"...","command":"system status","mode":"json"}}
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

## 11. CLI、MCP、SDK 与 Skill 的关系

CLI、MCP 和 SDK 是不同入口，不是三套业务实现：

- CLI：面向终端用户和通过 Skill 调用的 Agent。
- MCP：未来把同一命令能力或 Service 暴露给 Agent 客户端。
- SDK：未来给其他程序提供类型化调用接口。
- Skill：描述场景、约束和命令组合方式。

三种程序化入口应复用 Service、API、Schema 和错误契约。当前尚未实现 MCP Server、SDK 和 Skill 安装器，不在本次基础架构中预先引入运行时。

## 12. 测试要求

- CLI 集成测试：帮助、版本、全局参数、单行 JSON、文本输出和退出码。
- Presenter 测试：成功、预览、错误 Envelope；stdout / stderr 分流。
- HTTP 测试：Zod 校验、超时、幂等重试、非幂等请求不重试、认证缺失。
- 安全测试：默认 preview、`--yes` commit、`--dry-run` 优先、deny 不可绕过。
- 进程测试：不经过 shell、非零退出码、stderr 和超时。

执行：

```bash
npm run typecheck
npm test
npm run check
```
