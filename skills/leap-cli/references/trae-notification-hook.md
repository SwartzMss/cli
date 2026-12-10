# TRAE Notification Hook 接入

## 作用

TRAE 的 \`Notification\` Hook 会在智能体完成当前任务，或等待用户确认、补充信息、文档审阅和浏览器交互时触发。该事件异步执行，不阻塞 Agent 主流程。

leap-cli 提供 \`event ingest --source trae-hook\`，从 stdin 接收 Hook JSON，校验并转换为统一事件记录，最后写入本机事件目录。

这条链路只负责把 TRAE 事件交给 leap-cli：

- 不启动 HTTP Server，不监听 TCP 端口。
- 不启动后台 Daemon，不依赖 IPC。
- 不向企业微信、飞书等外部 IM 推送消息。
- 不向 TRAE 原生通知界面反向注入消息；桌面提醒仍由 TRAE 自己负责。
- Notification Hook 不是通用失败事件。当前支持的通知类型以 TRAE 文档列出的五种为准。

## 配置位置

将配置合并到已有的 Hook 配置文件，不要覆盖用户已经配置的其他 Hook：

| 作用域 | Windows | macOS / Linux |
| --- | --- | --- |
| 全局 | \`%USERPROFILE%/.trae-cn/hooks.json\` | \`~/.trae-cn/hooks.json\` |
| 项目 | \`<workspace>/.trae/hooks.json\` | \`<workspace>/.trae/hooks.json\` |

项目级 Hook 只作用于对应工作区。全局 Hook 对当前用户的工作区生效。

## 配置示例

将以下 \`Notification\` 项合并到现有文件的 \`hooks\` 对象中。如果已有 \`Notification\` 数组，将下面的 Hook 组追加进去，不要替换已有配置。

\`\`\`json
{
  "version": 1,
  "hooks": {
    "Notification": [
      {
        "matcher": "^(idle_prompt|permission_prompt|document_review|ask_user_question|browser_interaction)$",
        "hooks": [
          {
            "type": "command",
            "command": "leap-cli event ingest --source trae-hook",
            "timeout": 10
          }
        ]
      }
    ]
  }
}
\`\`\`

TRAE 默认使用系统 Shell 执行命令。请确保安装 leap-cli 的 npm 全局 bin 目录已经加入 PATH，并且在相同终端中可以执行：

\`\`\`bash
leap-cli --help
\`\`\`

Hook 的 \`timeout\` 单位为秒。Notification 是非阻断事件；TRAE 会忽略 Hook 的 stdout，Hook 的退出码也不会改变 Agent 执行流程。

## 验证

完成配置后，触发一次 TRAE 通知，再执行：

\`\`\`bash
leap-cli event list --limit 20
\`\`\`

也可以通过管道模拟 TRAE 输入：

\`\`\`bash
echo '{"session_id":"demo-session","hook_event_name":"Notification","notification_type":"idle_prompt","message":"智能体已完成任务"}' | leap-cli event ingest --source trae-hook
\`\`\`

## 本地存储与隐私

默认存储目录：

- Windows：\`%USERPROFILE%/.leap-cli/events/\`
- macOS / Linux：\`~/.leap-cli/events/\`

可通过环境变量 \`LEAP_CLI_EVENT_DIR\` 指定其他目录。

每个事件单独保存为 JSON 文件，采用临时文件写入后原子重命名；目录创建权限为 \`0700\`，文件创建权限为 \`0600\`（Windows 权限由父目录 ACL 控制）。

只保存必要字段：会话 ID、通知类型、通知正文、工作目录、工作区根目录、工具调用 ID 和接收时间。不会保存 Hook Payload 中其他未知字段，例如成员邮箱、模型标识、仓库远程地址或分支名。

事件记录保留在本机，当前版本不自动清理。确认不再需要时，可以手动删除事件目录。不要把该目录提交到代码仓库或同步到不受信任的位置。
