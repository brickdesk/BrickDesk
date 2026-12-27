# 参与贡献指南

感谢你对 BrickDesk（拼格）的兴趣与贡献！本项目全仓基于 [GNU AGPL-3.0](LICENSE) 协议开源。

## 本地开发流程

1. Fork 本仓库并克隆到本地，基于 `main` 创建新分支：
   ```bash
   git checkout -b feat/your-feature
   ```
2. 安装依赖并启动 Web 开发服务器：
   ```bash
   pnpm install
   pnpm --filter @brickdesk/web dev
   ```
3. 提交改动前，请通过以下校验：
   ```bash
   pnpm typecheck
   pnpm --filter @brickdesk/server test:smoke
   pnpm build
   ```

## 提交规范

建议使用清晰的语义化前缀：
- `feat:` 新功能
- `fix:` Bug 修复
- `docs:` 文档更新
- `style:` 样式或排版调整（不影响业务逻辑）
- `refactor:` 代码重构
- `chore:` 构建、依赖或工具链调整

## Pull Request 检查清单

- 仅包含与本次改动相关的变更，避免无意义的全局格式化。
- 确保未混入 `.env`、`apps/server/wrangler.toml`、`PROJECT_DEV.md`、`dist-release/` 或任何真实密钥 / 个人信息。
- 如涉及数据结构或同步接口变更，请同步更新对应类型定义、迁移脚本与说明文档。
- 提交 PR 代表你同意你的贡献以本项目相同的 **AGPL-3.0** 协议发布。
