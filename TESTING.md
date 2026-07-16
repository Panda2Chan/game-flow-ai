# 测试约定

GameFlow AI 以可运行的垂直切片推进，每个行为变更都遵循
`RED -> GREEN -> REFACTOR`，而不是先批量实现、最后补测试。

## 测试层次

- 单元测试验证纯领域行为、Schema、状态机和参数构建。
- 集成测试通过公开 Repository、HTTP、队列或对象存储接口验证边界。
- E2E 使用 Fake AI 与真实 FFmpeg 跑通用户可见工作流。
- 真实 OpenAI 只在显式提供凭证、预算和开关时执行独立冒烟测试。

默认命令：

```bash
pnpm test:unit
pnpm test:integration
pnpm test:e2e
pnpm test:all
```

## 垂直循环

1. **RED**：先写一个只描述一个可观察行为的失败测试，并确认失败原因正确。
2. **GREEN**：实现让该测试通过的最小生产代码，不提前扩展未要求的能力。
3. **REFACTOR**：保持测试通过，清理重复、命名和边界，然后进入下一个行为。

测试必须调用公共接口，断言状态、返回值、持久化结果、文件或事件等可观察结果。
不要断言私有方法、内部调用次数或实现顺序。

## Fake 与 Mock 边界

只在 OpenAI、时间、随机数、外部网络和其他昂贵或不可控系统边界使用 Fake。
优先使用有状态、符合真实契约的 Fake，而不是把内部协作者全部 mock 掉。
PostgreSQL、Redis、MinIO 和 FFmpeg 的集成行为必须由真实依赖或容器验证。

CI 固定使用 `AI_PROVIDER=fake` 且不注入 `OPENAI_API_KEY`。任何 CI 测试不得访问外部
AI 服务。真实 Provider 验收在隔离 job 或本地显式执行，并记录脱敏用量和模型元数据。

## 稳定性要求

- 测试默认超时不超过 60 秒；E2E 单测试上限 60 秒。
- 时间、随机数和 ID 在测试中必须可注入或固定。
- 媒体 fixture 必须小、可公开提交、带来源说明和固定 checksum。
- 失败时保留 Playwright trace、截图、视频或媒体探测输出，禁止吞掉诊断信息。
- 测试之间不能共享可变数据库、队列、对象键或临时目录状态。
