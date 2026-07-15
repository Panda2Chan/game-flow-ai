# OpenSpec

此目录保存 GameFlow AI 的功能规格和变更记录。

```text
openspec/
├── changes/          # 进行中的变更及其 proposal、spec、design、tasks
│   └── archive/      # 已完成并归档的变更
└── specs/            # 当前生效的能力规格
```

当前尚未创建业务变更。新功能开发应先创建 change，明确需求、设计和任务，再进入实现阶段。

```bash
openspec list --json
```

OpenSpec 为 Codex 生成的本地工作流位于仓库根目录 `.codex/skills/openspec-*`。
