---
name: capability-name
description: "说明该能力做什么、何时使用，以及明确不适用的场景。"
metadata:
  requires:
    bins:
      - swartz
---

# <能力名称>

## 适用场景

说明用户提出什么需求时应使用本 Skill。

## 不适用场景

说明能力边界，以及应该交给其他工具或 Skill 的情况。

## 前置条件

说明需要的 CLI 命令、配置、权限或输入。

## 工作流程

按顺序描述 Agent 应执行的步骤。优先调用 CLI 已提供的确定性命令，不要重复实现 CLI 的功能。

## 命令参考

列出常用命令，并链接到按需读取的 reference：

- [详细操作说明](references/operation-guide.md)

## 输出与验证

说明预期产物、成功判据、失败处理和需要向用户说明的限制。
