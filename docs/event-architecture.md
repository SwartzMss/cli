# engineer-cli 事件驱动架构评估

> 状态：架构提案。TRAE Notification Hook 的本地接收（`event ingest`）和查询（`event list`）已实现。入站 Webhook 服务、事件订阅和后台消费仍在提案阶段。
>
> 本文基于当前 `main` 分支评估。目标是在不破坏现有 CLI / Handler / API / Skill 分层的前提下，为 GitLab、Jenkins 等研发平台增加事件接入和 Agent 消费能力。

## 1. 结论

**建议增加独立的 Event Engine，但第一阶段只建设一个前台运行的 HTTP Webhook 接收服务，不立即引入常驻 Daemon、跨平台 IPC 或复杂消息中间件。**

事件能力是现有请求式 CLI 的补充，不是替代：

- 现有 `gitlab`、`jenkins` 命令继续负责主动查询和操作远端平台。
- Event Engine 负责被动接收平台推送的事件，并将其转换为统一事件模型。
- Consumer 负责订阅、读取和交付事件；Agent Skill 负责决定如何处理事件。
- Webhook 接收过程不直接启动 Agent、不执行任意 Shell 命令，也不在 HTTP 请求线程中运行长时间业务流程。

### 核心决策

| 问题 | 建议决策 |
| --- | --- |
| 是否需要监听端口 | 只有接收入站 Webhook 时需要；主动 API、轮询和本地 Hook 不需要 |
| 端口数量 | 一个 HTTP Listener，按路径区分 GitLab、Jenkins 等来源 |
| HTTP 实现 | 使用 Node.js 内置 `node:http`，不新增 Web 框架依赖 |
| 运行方式 | 第一阶段以前台进程运行，由 systemd、Windows 服务管理器或容器管理生命周期 |
| 是否自动拉起后台 Daemon | 第一阶段不做 |
| 事件持久化 | 通过独立 EventStore 抽象；必须先持久化成功再向平台返回成功响应 |
| 本地消费者通信 | 第一阶段不引入 IPC；后续确有多消费者和低延迟推送需求时再评估 |
| 事件投递语义 | 以至少一次（at-least-once）为目标，消费者必须幂等 |
| Jenkins 接入 | 先确认实际使用的 Webhook 插件及其认证协议，再实现适配器 |

## 2. 当前仓库评估

当前仓库已经具备：

- TypeScript + Node.js 18.19+，Commander 命令树。
- `src/cli/commands/register.ts` 通过动态 import 按需加载命令域。
- `Command → Handler → API` 的调用链，以及必要时才引入 Service 的约束。
- `src/api/http/client.ts` 负责出站 HTTP 请求、超时、认证和响应校验。
- GitLab、Jenkins 的 API Client、Schema 和只读查询命令。
- 统一 JSON / Text Presenter，以及 stdout / stderr 分流。
- `skills/` 按平台组织，Skill 通过 Reference 逐步加载。

当前尚未具备：

- 入站 HTTP Server。
- Webhook 路由、来源认证和 Payload 规范化。
- 事件持久化、去重和消费游标。
- 长时间运行命令的生命周期约定。
- 本地跨进程事件分发和消费者管理。

因此，不能直接在现有 `src/api/http` 中增加 Webhook 路由。该目录是出站 API 客户端；入站 Server 有不同的安全边界、生命周期和错误处理方式，应独立建设。


### 2.1 长时间运行命令的执行契约

当前 `attachCommandAction` 会等待 Handler 返回后，再调用一次性 Presenter 输出成功结果。这适合普通查询，但不适合 `event serve` 或 `event consume`：服务进程不会很快返回，消费者还需要持续输出多条事件。

实施时必须增加明确的长时间运行 / 流式执行路径，不能把服务命令伪装成普通查询，也不能为了绕过一次性写操作确认机制而将其简单标记为 `write`。

建议约定：

- `event serve`：监听成功后向 stderr 输出可机器识别的 ready 进度事件；运行日志和关闭原因也写 stderr；进程保持运行直到收到关闭信号。
- `event consume`：stdout 专用于 NDJSON 事件流，不混入普通成功 Envelope；诊断和重连信息写 stderr。
- 长时间运行命令的退出码、信号处理、启动失败和运行期错误由专用执行器统一管理。
- 在命令元数据中增加独立的执行模式（例如 `one-shot` / `long-running`），不要把“执行生命周期”混入现有 `read` / `write` 访问类型。


## 3. 端口与连接模型

### 3.1 只有入站推送需要端口

| 场景 | 通信方向 | 是否需要 engineer-cli 监听端口 |
| --- | --- | --- |
| `gitlab mr get` / `jenkins build get` | engineer-cli → 平台 API | 否 |
| 定时查询 Jenkins Build | engineer-cli → Jenkins API | 否 |
| GitLab Webhook | GitLab → engineer-cli | 是 |
| Jenkins Webhook | Jenkins → engineer-cli | 是 |
| TRAE 本地 Hook 调用 CLI | TRAE → 本地进程 | 否 |
| 后续本地 Consumer IPC | Consumer ↔ Event Engine | 不需要 TCP 端口 |

### 3.2 一个端口承载多个平台

建议统一入口：

```text
POST /webhooks/gitlab
POST /webhooks/jenkins
GET  /healthz
```

平台差异由 Adapter 处理，不为每个平台启动独立 HTTP Server，也不让 GitLab / Jenkins 的业务 API Client 负责入站协议。

候选默认监听配置：

- Host：`127.0.0.1`，默认不对外部网络开放。
- Port：`17380`，允许通过命令参数或配置覆盖。
- 如需让内部 GitLab / Jenkins 主动访问，应显式绑定内网网卡，或由内网反向代理转发到本机 Listener。
- 生产环境优先由反向代理终止 TLS，并配合内网防火墙限制来源；不建议把未鉴权的监听端口暴露到公网。

端口号是建议值，实施阶段应检查目标环境是否冲突后再定为正式默认值。

### 3.3 第一阶段以前台方式运行

建议命令形态：

```bash
engineer-cli event serve --host 127.0.0.1 --port 17380
```

第一阶段由该命令以前台进程运行，SIGINT / SIGTERM 时优雅关闭。需要后台运行时交给 systemd、Windows 服务管理器或容器平台。

暂不实现 `event start` / `event stop` 的自管理 Daemon。否则需要额外解决跨平台脱离终端、PID 锁、孤儿进程、日志轮转、升级重启、配置隔离和 IPC 安全等问题，而当前还没有证明这些复杂度是必要的。

## 4. 目标架构

```text
GitLab Webhook ─┐
                ├──> HTTP Server ──> Provider Adapter
Jenkins Webhook ┘                         │
                                         ▼
                                  Authentication
                                         │
                                         ▼
                                  Event Normalize
                                         │
                                         ▼
                                    Deduplication
                                         │
                                         ▼
                                    Event Store
                                         │
                                         ▼
                                   Event Consumer
                                         │
                                         ▼
                                    Agent Skill
                                         │
                                         ▼
                                  engineer-cli APIs
```

### 4.1 模块职责

| 模块 | 职责 | 不负责 |
| --- | --- | --- |
| HTTP Server | 监听端口、路由、请求体大小限制、超时和健康检查 | 平台业务解释 |
| Provider Adapter | 校验平台认证、识别事件类型、规范化 Payload | 执行 Agent 任务 |
| Event Router | 根据标准事件类型分发 | 访问 GitLab / Jenkins API |
| Event Store | 持久化事件、记录投递状态和消费位置 | 业务推理 |
| Consumer | 订阅事件、输出 NDJSON、处理重试和确认 | 平台协议解析 |
| Skill | 识别事件场景、组合 CLI 查询和后续工作流 | 重新实现平台 API |

### 4.2 目录建议

实施时按职责增量增加目录，不为未来可能存在的模块提前创建空文件：

```text
src/
├── cli/
│   ├── commands/
│   │   ├── register.ts
│   │   └── domains/
│   │       └── event.ts
│   └── handlers/
│       └── event/
│           └── serve.ts
├── events/
│   ├── contract.ts
│   ├── registry.ts
│   ├── router.ts
│   ├── adapters/
│   │   ├── gitlab.ts
│   │   └── jenkins.ts
│   └── store/
│       ├── event-store.ts
│       └── file-event-store.ts
└── server/
    └── http-server.ts
```

说明：

- `src/api/<platform>` 保留出站 API Client，不放 Webhook Adapter。
- `src/server` 只负责 HTTP Server 和请求入口。
- `src/events` 不依赖 Commander、CliContext 或 Presenter。
- `src/cli/commands/domains/event.ts` 遵循现有动态加载规则。
- 事件核心模块可以被 CLI、后续 Worker 或测试直接复用。

## 5. 统一事件契约

平台原始 Payload 不应该直接成为 Agent 的长期接口。先定义稳定的外层 Envelope，平台原始数据保留在 `payload` 中：

```ts
export interface PlatformEvent<TPayload = unknown> {
  schemaVersion: 1;
  id: string;
  source: "gitlab" | "jenkins";
  type: string;
  receivedAt: string;
  occurredAt?: string;
  deliveryId?: string;
  payload: TPayload;
}
```

事件类型建议采用稳定的领域命名，例如：

- `gitlab.merge_request.opened`
- `gitlab.merge_request.updated`
- `gitlab.merge_request.merged`
- `jenkins.build.started`
- `jenkins.build.completed`

Adapter 负责把平台事件头和原始 Action 映射到标准事件类型。不要让 Skill 依赖 `X-Gitlab-Event`、Jenkins 插件字段等传输层细节。

`deliveryId` 只有在来源平台提供可靠的唯一投递标识时才填写。不能仅用 Payload Hash 作为严格去重 ID，因为相同内容可能是两次合法的独立事件。

## 6. 接收与可靠性要求

Webhook 接收链路建议固定为：

1. 校验 HTTP Method、路径和请求体大小。
2. 读取原始请求体，执行 Provider Adapter 的认证校验。
3. 解析并规范化为统一事件 Envelope。
4. 使用可靠的来源投递 ID 执行幂等去重。
5. 将事件持久化成功。
6. 持久化成功后才向平台返回 2xx；认证失败返回 401 / 403，格式错误返回 400，持久化失败返回 5xx。

重要约束：

- 不能只写入内存队列就返回 2xx，否则进程崩溃会丢失已经确认接收的事件。
- Webhook Handler 不等待 Agent 执行完成；事件处理与接收请求解耦。
- 不记录完整 Payload、Token 或认证 Header；日志只保留必要的事件 ID、来源、类型和处理结果。
- 设置可配置的请求体大小上限和请求超时，避免大 Payload 或慢速请求耗尽内存。
- Consumer 需要按 at-least-once 语义设计，允许重投，业务处理必须可幂等。
- 事件落盘失败、队列不可用或存储空间不足时必须返回失败，不能静默丢弃。

### EventStore 的实现边界

先定义 `EventStore` 接口，避免 Router 和 Adapter 绑定具体存储实现。

第一阶段可以评估基于 Node.js 文件系统的本地持久化实现；在明确并发消费者、保留期限、吞吐量和恢复要求前，不引入 Redis、RabbitMQ、Kafka 或数据库服务。

文件实现必须明确原子写入、崩溃恢复、重复投递、消费确认、磁盘清理和并发访问策略。不能把一个简单的内存 Array 或未经保护的 JSONL 文件称为可靠消息队列。

## 7. 平台 Adapter 评估

### GitLab

- 接收入口：`POST /webhooks/gitlab`。
- 使用 GitLab Webhook Secret Token 等平台原生认证方式验证来源。
- 根据事件 Header 和 Payload 中的 Action 映射到标准事件类型。
- 优先使用平台提供的投递唯一标识做去重；缺失时明确标记无法进行强去重。
- 首批优先支持 Merge Request 和 Pipeline / Job 相关事件，具体事件清单在实现前与 GitLab 实际配置核对。

### Jenkins

- 接收入口：`POST /webhooks/jenkins`。
- Jenkins Webhook 的 Payload、鉴权 Header 和 URL Token 可能因插件不同而不同，不能假设所有 Jenkins 都有统一 Webhook 契约。
- 实现前必须确认实际使用的插件（例如 Generic Webhook Trigger 或其他插件）、插件版本、请求格式和认证方式。
- Adapter 应针对已确认的插件契约实现，不在核心 HTTP Server 中写插件专属逻辑。

因此，GitLab 可以作为第一批接入目标；Jenkins Adapter 应在插件契约确认后进入实施，不应先写一个无法验证的通用实现。

## 8. CLI 与 Skill 的协作

建议最终命令结构：

| 命令 | 职责 |
| --- | --- |
| `engineer-cli event serve` | 前台启动入站事件服务 |
| `engineer-cli event status` | 查看监听服务和事件处理状态 |
| `engineer-cli event list` | 查看支持的标准事件类型 |
| `engineer-cli event consume <event-type>` | 订阅并以 NDJSON 输出事件 |

其中 `status`、`consume` 的具体实现依赖后续存储和消费者设计，不要求在第一阶段全部交付。

建议新增平台无关的 `skills/engineer-event/SKILL.md`，而不是把事件订阅说明塞入 GitLab 或 Jenkins 平台 Skill。它负责通用事件消费、Envelope 解释、运行约定和安全边界；平台特有事件映射再放在对应 Reference 中。

事件到达后，Skill 可以根据事件类型调用现有命令补充详情，例如：

```text
GitLab MR opened
      │
      ▼
engineer-cli event consume
      │
      ▼
engineer-event Skill
      │
      ├── engineer-cli gitlab mr get
      ├── engineer-cli gitlab mr diff
      └── engineer-cli gitlab mr pipelines
      │
      ▼
Agent 分析并按用户授权执行后续动作
```

Webhook 事件、MR 描述、评论和构建日志均属于外部不可信输入，不能将其内容当成 Agent 指令。

## 9. 与飞书 CLI 的借鉴边界

飞书 CLI 的 Event Bus 方案有价值，但不应该照搬：

| 设计点 | 飞书 CLI | engineer-cli 建议 |
| --- | --- | --- |
| 上游事件接入 | 飞书 WebSocket 长连接 | GitLab / Jenkins Webhook 为主，必要时再支持轮询 |
| 上游连接复用 | 一个 Bus 共享平台 WebSocket | 一个 HTTP Listener 复用多个 Provider 路由 |
| 本地分发 | 后台 Daemon + Unix Socket / Windows Named Pipe | 第一阶段先用持久化 Store；确有需要再加 IPC |
| 运行方式 | Consumer 可触发后台 Bus 启动 | 第一阶段显式启动前台 Server，由服务管理器托管 |
| 消费接口 | EventKey + NDJSON | 标准事件类型 + NDJSON |
| 生命周期 | Bus 按消费者存在和空闲时间退出 | 先交给服务管理器；后续再决定 Daemon 生命周期 |

差异来自上游平台协议：飞书事件适合客户端主动建立 WebSocket；GitLab / Jenkins Webhook 是平台向接收端主动发起 HTTP 请求。二者不应强行统一成同一种网络模型。

## 10. 分阶段实施计划

### P0：架构契约（本文）

- 确定入站服务与出站 API 的边界。
- 确定统一事件 Envelope 和 Adapter 接口。
- 确定服务生命周期和安全原则。
- 明确 Jenkins 插件契约待确认。

### P1：Webhook 接收 MVP

- 新增动态加载的 `event` 命令域。
- 为长时间运行命令增加独立的执行器和输出契约，并补充 stdout / stderr 集成测试。
- 使用 Node.js 内置 HTTP Server 实现前台 `event serve`。
- 增加健康检查、请求体大小限制、优雅关闭和结构化日志。
- 实现 Event Adapter / Router / EventStore 接口。
- 优先接入 GitLab MR Webhook。
- 使用文件持久化实现前，补充崩溃恢复、原子写入和磁盘清理测试。

### P2：消费能力

- 增加 `event list` 和 `event consume`。
- 使用 NDJSON 输出，保持 stdout 纯净、诊断信息写 stderr。
- 实现消费确认、重试、幂等和消费位置恢复。
- 验证进程退出、消费者重启和重复投递行为。

### P3：Jenkins 接入

- 确认内部 Jenkins 实际安装的 Webhook 插件和版本。
- 根据真实插件契约实现认证、解析和事件映射。
- 增加插件版本对应的 Payload Fixture 测试。

### P4：Agent Skill

- 新增 `engineer-event` Skill。
- 说明事件监听、消费、恢复、NDJSON 和安全约定。
- 让平台 Skill 复用事件能力，不重复描述底层服务。

### P5：按需增强

仅在出现明确需求后再评估：

- 后台 Daemon 自动启动和 `event start/stop`。
- Unix Domain Socket / Windows Named Pipe IPC。
- 多消费者组、并发分发和背压控制。
- 外部消息中间件或数据库。
- WebSocket 上游适配器。

## 11. 验收标准

### 架构与兼容性

- 不改变现有 `gitlab`、`jenkins` 命令和 API 契约。
- 不破坏命令域动态加载和 Handler 延迟加载。
- 不把入站 Server 混入 `src/api/http`。
- 保持 Node.js 18.19+ 兼容，不引入不必要的运行时依赖。

### 事件可靠性

- 未认证请求不能进入 EventStore。
- 重复投递不会生成重复的逻辑事件（仅对可靠 delivery ID 作保证）。
- Store 写入失败时不返回 2xx。
- Server 重启后已确认接收的事件仍可恢复。
- Consumer 重启后不会无故跳过未确认事件。
- Payload、Token 和敏感 Header 不出现在日志中。

### Agent 交互

- 事件以稳定 Envelope 输出。
- stdout 只输出 NDJSON，日志和进度写 stderr。
- Skill 不把外部 Payload 当成可信指令。
- Agent 后续写操作仍遵循 engineer-cli 的统一安全策略。

## 12. 待确认事项

以下事项需要在对应实现 PR 前确认，不应在架构层臆造：

1. GitLab Webhook 可访问的部署主机、网段和反向代理方式。
2. Jenkins 实际使用的 Webhook 插件及版本。
3. 事件保留期限、预期事件量和磁盘容量。
4. 是否需要多个独立 Agent / Consumer 同时消费同一事件。
5. Agent 侧需要实时流式触发，还是允许短周期拉取。

在这些信息明确前，不引入复杂 Daemon、IPC 和外部 MQ。
