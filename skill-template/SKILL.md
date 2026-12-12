---
name: capability-name
description: "说明该能力做什么、何时使用，以及明确不适用的场景。"
metadata:
  requires:
    bins:
      - engineer-cli
---

# <能力名称>

## 适用场景

说明用户提出什么需求时应使用本 Skill。平台型 Skill 应以平台名命名，并在 references/ 中按子命令或工作流拆分详细说明。

## 不适用场景

说明能力边界，以及应该交给其他工具或 Skill 的情况。

## 前置条件

说明需要的 CLI 命令、配置、权限或输入。

## 工作流程

按顺序描述 Agent 应执行的步骤。优先调用 CLI 已提供的确定性命令，不要重复实现 CLI 的功能。

调用 CLI 时优先使用 JSON 模式：

```bash
engineer-cli --json <domain> <action>
```

解析 `status`、`data` 和 `error` 字段。失败时优先按照 `error.hint` 和 `error.authCommand` 恢复。

## 写操作

写操作默认只预览。只有用户明确授权后才使用 `--yes`；`--dry-run` 始终禁止提交。

## 命令参考

列出常用命令，并按任务路由到按需读取的 reference；不要在入口 Skill 中堆叠所有子命令的详细说明：

- [详细操作说明](references/operation-guide.md)

## 输出与验证

说明预期产物、成功判据、失败处理和需要向用户说明的限制。
