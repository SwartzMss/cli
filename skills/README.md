# Skills 目录规范

每个 Skill 使用一个有明确业务或能力含义的目录名：

```text
skills/
└── <capability-name>/
    ├── SKILL.md
    ├── references/
    ├── scripts/
    └── assets/
```

## 目录职责

- `SKILL.md`：Skill 唯一入口，说明适用场景、触发条件、边界和工作流程。
- `references/`：存放按需读取的详细说明、操作步骤和领域知识。
- `scripts/`：存放只服务于当前 Skill 的可执行辅助脚本。
- `assets/`：存放模板、图片等静态资源。

后三个目录均为可选项。没有实际内容时不要创建空目录。

## 命名规则

- 使用小写 kebab-case，例如 `repository-inspection`。
- 目录名表达具体业务或能力，不使用 `shared`、`common`、`example`、`misc` 等无法说明职责的名称。
- 不同 Skill 之间确实存在公共规则时，先判断是否应沉淀为 CLI 的公共行为或单独的规范文档，不要为了复用而强行创建一个通用 Skill。

## 职责边界

- CLI 实现确定性的命令能力。
- Skill 指导 Agent 何时、为何以及如何组合 CLI 命令。
- Reference 承载条件触发的详细知识。
- Skill 脚本只补充 CLI 尚未提供、且确实需要脚本完成的辅助处理；不要复制一份 CLI 已有的命令实现。

## Agent 调用约定

- Skill 调用 CLI 时优先使用 `leap-cli --json <domain> <action>`。
- 全局参数必须放在第一个命令域之前。
- Agent 应读取结构化 Envelope 的 `status`、`data` 和 `error.code`。
- 遇到错误时优先遵循 `error.hint` 和 `error.authCommand`，不要通过解析错误文本猜测恢复步骤。
- 写操作必须先预览；只有用户明确授权后才能添加 `--yes`。

Skill 应通过相对路径引用自身的 references、scripts 和 assets，不依赖用户机器上的固定绝对路径。
