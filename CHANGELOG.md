# 变更记录

## 未发布

- 更正总入口 Skill 的 JSON 说明，Agent 可以读取写操作的预览结果。
- GitLab MR 的 Diff、Pipeline 和讨论列表支持通过 `Link` 请求下一页。
- HTTP 读取响应体超时时，幂等请求会自动重试。重试耗尽后会报告 HTTP 超时。
- `--timeout` 超出取值范围或格式错误时，CLI 会在执行请求前返回参数错误。
- 从源码链接运行 `system update` 时，CLI 会提示更新并重新构建源码，或改为安装 npm 包。
- 单个 TRAE Skill 的管理标记为 JSON `null` 时，将该 Skill 标记为冲突，并继续列出其他 Skill。

## 0.1.0

首次公开发布 `@swartzmss/engineer-cli`。

- 支持 GitLab MR 查询，以及 Jenkins Job、构建状态和日志查询。
- 支持 Linux Core Dump 检查和分析，包括带空格或引号的 Core 路径。
- 随包提供 `engineer-cli`、`gitlab` 和 `jenkins` 三个 TRAE Skill，支持安装、更新和卸载。
- 可通过 `system update` 查询 npm 上的最新版本、查看变更记录和安装更新。
