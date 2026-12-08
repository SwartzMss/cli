# swartz_cli

面向开发者与 AI Agent 的轻量命令行工具。

项目采用 **TypeScript + Node.js**：

- CLI 提供确定性、可组合的命令能力；
- Skills 提供 Agent 的场景识别、操作策略和工作流；
- References 存放按需读取的详细说明；
- Scripts 存放项目维护脚本或 Skill 专属辅助脚本。

## 环境要求

- Node.js 20+
- npm

## 本地开发

```bash
npm install
npm run build
npm run typecheck
npm test
```

## 使用

```bash
# 查看帮助和版本
node dist/cli.js --help
node dist/cli.js --version

# 查看 CLI 运行环境
node dist/cli.js info

# 输出人类可读文本（全局选项放在子命令之前）
node dist/cli.js --format text info
```

本地链接为全局命令：

```bash
npm link
swartz --help
swartz info
```

## 项目结构

```text
src/                 CLI TypeScript 源码
  commands/          按业务域组织命令
  core/              跨业务域基础能力
skills/              Agent Skills
skill-template/      新 Skill 模板
scripts/             仓库级工程脚本
test/                自动化测试
docs/                架构与设计文档
```

目录职责和扩展约定见 [架构说明](docs/architecture.md)。

## 当前阶段

当前版本只建立基础工程、统一输出契约、外部进程调用封装和测试入口；尚未添加具体业务域命令或实际业务 Skill。
