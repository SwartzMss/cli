# swartz_cli

面向开发者与 AI Agent 的轻量命令行工具。

项目采用 **TypeScript + Node.js 20+**。CLI、处理层、Service、API 和 Skill 各自承担明确职责；同一条命令同时服务终端用户和 Agent。

## 环境要求

- Node.js 20 或更高版本
- npm

## 本地开发

```bash
npm install
npm run check
```

## 使用

全局选项放在第一个命令域之前：

```bash
# 人类可读输出
node dist/swartz.js system status

# Agent / 脚本使用单行 JSON
node dist/swartz.js --json system status

# 调整 HTTP 请求超时
node dist/swartz.js --timeout 30000 --json system status
```

JSON 模式下，最终结果写入 stdout 且只占一行；进度事件写入 stderr，不会污染管道中的 JSON。

## 架构

```text
src/
├── swartz.ts                 可执行入口
├── cli/
│   ├── index.ts              根命令、全局选项、根钩子
│   ├── commands/              命令域目录与懒加载注册
│   ├── handlers/              参数校验、调用 Service、组织结果
│   └── hooks/                 全局前置检查
├── services/                  跨 API 业务编排
├── api/                       HTTP 客户端、接口和 Zod Schema
├── auth/                      认证提供者接口
├── presenters/                JSON / text 统一输出
└── utils/                      错误、安全策略、进程和运行时工具

skills/                         Agent Skills
skill-template/                 Skill 模板
scripts/                        仓库级工程脚本
test/                           自动化测试
docs/                           架构与调用链说明
```

详细分层、懒加载边界、输出契约和写操作安全策略见 [架构说明](docs/architecture.md)。

## 当前实现边界

当前提供 system status 作为完整调用链示例。该命令读取本机 Node.js 运行时信息，不依赖外部业务服务。通用 HTTP、认证 Provider、Zod 响应校验和写操作预览策略已建立基础能力；具体业务域、真实认证流程、MCP Server 和 SDK 将在对应需求明确后实现。
