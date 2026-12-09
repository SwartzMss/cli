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
- `leap-cli` 是工具级入口 Skill，负责 CLI 定位、命令发现和通用调用约定；它不是承载跨 Skill 公共规则的 `common/shared` Skill，也不负责具体业务工作流。

## Agent 调用约定

- Skill 调用 CLI 时优先使用 `leap-cli --json <domain> <action>`。
- 全局参数必须放在第一个命令域之前。
- Agent 应读取结构化 Envelope 的 `status`、`data` 和 `error.code`。
- 遇到错误时优先遵循 `error.hint` 和 `error.authCommand`，不要通过解析错误文本猜测恢复步骤。
- 写操作必须先预览；只有用户明确授权后才能添加 `--yes`。

Skill 应通过相对路径引用自身的 references、scripts 和 assets，不依赖用户机器上的固定绝对路径。

## 当前 Skills

### leap-cli

- 目录：`skills/leap-cli/`
- 用途：说明 leap-cli 的定位、命令发现方式、全局参数、JSON 输出和通用调用边界；为没有专项业务 Skill 覆盖的基础命令提供使用入口。
- 边界：不重复实现平台 API，不承载 GitLab MR 评审或 Jenkins 构建诊断等业务流程；遇到匹配的专项任务时，优先选择对应的独立业务 Skill。
- 关系：与其他 Skill 是同级关系，不通过跨目录相对路径读取或嵌套调用其他 Skill。由 Agent 自身的 Skill 发现机制选择已安装的专项 Skill。

### gitlab-mr-review

- 目录：`skills/gitlab-mr-review/`
- 用途：读取 GitLab MR 元数据、Diff、Pipeline、审批和讨论，输出有证据的代码评审结论。
- 依赖：`leap-cli` 和 GitLab `read_api` 访问令牌。
- 边界：只读；不创建、批准、合并 MR，不重试 Pipeline。
- 详细入口：[gitlab-mr-review/SKILL.md](gitlab-mr-review/SKILL.md)。

Skills 随 npm 包中的 `skills/` 目录分发，但不会因为安装 CLI 而自动注册到 Agent。安装时需要按目标 Agent 的 Skill 目录规范部署。

### jenkins-build-diagnosis

- 目录：`skills/jenkins-build-diagnosis/`
- 用途：查询 Jenkins Job、最近构建、指定 Build 和 Console Log，给出有日志证据的失败诊断。
- 依赖：`leap-cli` 和 Jenkins 只读账号/API Token。
- 边界：只读；不触发、停止、重试构建，不修改 Job 配置。
- 详细入口：[jenkins-build-diagnosis/SKILL.md](jenkins-build-diagnosis/SKILL.md)。
