# Jenkins Job 查询

本 Reference 对应以下只读命令：

- `engineer-cli jenkins job get <job-full-name>`
- `engineer-cli jenkins job builds <job-full-name> <count>`

## Job 名称

Jenkins Job 位于文件夹中时，必须传入完整路径，并使用斜杠分隔各级目录，例如 `team/platform/build`。不要省略嵌套文件夹。

如果用户提供 Jenkins Job URL，应保留完整的 `/job/<name>/job/<name>` 路径层级，并转换为 CLI 所需的 Job 完整名称。

## 查询 Job 信息

~~~bash
engineer-cli --json jenkins job get "team/platform/build"
~~~

用于查看 Job 基本信息、构建引用和最近一次/最近成功/最近失败构建信息。具体字段以当前 CLI JSON 响应为准，不要根据 Job 名称猜测分支、参数或运行环境。

## 查询近期构建

~~~bash
engineer-cli --json jenkins job builds "team/platform/build" 10
~~~

数量范围为 1-50。根据返回的构建编号、时间戳、结果和耗时进行对比。构建编号间隔或耗时变化本身不能证明源码变化或回归。

## 结果处理

- 只有统一结果中的 `status == "success"` 时才读取 `data`。
- `building: true` 表示构建仍在运行，`result: null` 不代表失败。
- 缺少 `lastBuild` 表示没有返回构建引用信息，不能编造构建编号。
- 403 可能代表凭证无效或权限不足；保留 CLI 错误分类并同时核对凭证和 Job / Overall 读取权限。
- 找不到 Job 时先核对实例基础 URL、反向代理上下文路径和完整 Job 路径，不要立即断言 Job 已删除。

## 安全边界

本命令只读。不得通过本 Reference 推断或尝试触发、停止、重试或修改 Job。
