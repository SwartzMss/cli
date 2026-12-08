# 架构说明

## 1. 项目定位

`swartz-cli` 是一个轻量、可安装的命令行工具，为开发者和 AI Agent 提供稳定、可组合的命令能力。

核心原则：

1. CLI 负责确定性的执行能力，不承载 Agent 的推理流程。
2. Skill 负责场景识别、操作策略和多命令工作流，不重复实现 CLI。
3. CLI 与 Skill 分开组织、分开演进，通过命令契约连接。
4. 优先复用 Node.js 内置能力，只有出现明确需求时才增加依赖。
5. 先建立清晰边界，不提前引入插件市场、远程服务或复杂运行时。

## 2. 技术选型

| 层次 | 选择 | 职责 |
| --- | --- | --- |
| 语言 | TypeScript | CLI 和公共工具实现 |
| 运行时 | Node.js 20+ | 执行 CLI |
| 命令解析 | Commander | 参数解析、帮助和命令分发 |
| Skill | Markdown | Agent 使用说明和工作流 |
| 测试 | Node.js Test Runner | 单元测试和进程调用测试 |
| 构建 | TypeScript Compiler | 编译为可分发的 JavaScript |

## 3. 代码目录

```text
src/
├── cli.ts
├── commands/
│   └── register.ts
└── core/
    ├── errors.ts
    ├── output.ts
    └── process/
        └── run-command.ts
```

### CLI 入口

`src/cli.ts` 只负责初始化程序、注册全局选项、装配命令和处理顶层错误，不放具体业务逻辑。

### 命令组织

命令按业务域组织，采用：

```text
swartz <domain> <action> [options]
```

当某个业务域出现实际命令时，再创建对应目录：

```text
src/commands/<domain>/
├── index.ts
├── <action>.ts
└── ...
```

每个命令处理参数、调用 core 或领域实现、输出结构化结果。不要把所有命令堆在入口文件，也不要为了预留未来功能创建空目录。

### Core 公共能力

`src/core/` 只放跨业务域复用的基础能力：

- `errors.ts`：统一错误类型、错误码和退出码。
- `output.ts`：统一 JSON / text 输出契约。
- `process/`：安全调用外部程序的公共封装。

业务特有的规则和 API 调用不放进 core。

## 4. 命令输出契约

默认输出 JSON，必要时可通过 `--format text` 切换为文本。

成功：

```json
{
  "ok": true,
  "data": {}
}
```

失败：

```json
{
  "ok": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable message"
  }
}
```

约束：

- `ok` 是判断成功与否的权威字段。
- 进程退出码为 0 表示成功，非 0 表示失败。
- 错误码应稳定，不应要求 Agent 解析自然语言判断错误类型。
- 诊断信息写入 stderr，业务结果写入 stdout。
- 不输出凭证、Token 或其他敏感信息。

## 5. 外部命令调用

调用系统程序时必须将 executable 与 args 分开传递，默认不启用 shell。不要拼接 shell 命令字符串。

公共进程封装负责：

- 工作目录和环境变量；
- 超时；
- stdout / stderr 捕获；
- 退出码和信号；
- 进程启动失败。

调用方应检查退出码，不把“进程成功启动”误判为“业务执行成功”。

## 6. Skills 目录

```text
skills/
└── <capability-name>/
    ├── SKILL.md
    ├── references/
    ├── scripts/
    └── assets/
```

具体命名和职责见 [Skills 目录规范](../skills/README.md)。

Skill 名称必须体现具体能力。公共规则优先放在 CLI 契约或明确命名的文档中，不为目录完整性创建通用占位 Skill。

## 7. 脚本目录

- 根目录 `scripts/`：仓库构建、检查、测试和发布等工程脚本。
- `skills/<capability-name>/scripts/`：只服务于对应 Skill 的辅助脚本。

两者不能混用。具体规则见 [仓库级脚本规范](../scripts/README.md)。

## 8. 测试与质量门禁

- `npm run typecheck`：TypeScript 类型检查。
- `npm test`：构建并运行 Node.js 测试。
- `npm run check`：执行完整本地检查。

新增命令时至少覆盖参数边界、成功输出、失败输出和退出码。涉及外部进程时覆盖非零退出码、stderr 和超时行为。

## 9. 安装与分发

通过 npm 包分发：

- `bin.swartz` 指向编译后的 CLI 入口；
- `dist/` 包含编译产物；
- `skills/` 和 `skill-template/` 随包分发；
- 目标机器需要 Node.js 20 或更高版本。

当前阶段不把 Skill 编译进 CLI，也不实现 Skill 安装器。待安装、更新和 Agent 适配需求明确后再设计对应命令。
