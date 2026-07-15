## ADDED Requirements

### Requirement: PostgreSQL 持久化流水线事实
系统 SHALL 在 PostgreSQL 中持久化 PipelineRun、StageRun、配置快照、依赖关系、错误和产物引用。Redis 和 BullMQ MUST NOT 成为业务状态事实来源。

PipelineRun 配置快照 SHALL 完整冻结 Project 的版本化 PromotionBrief，并 SHALL 将其纳入相关阶段输入哈希。

#### Scenario: 启动完整运行
- **WHEN** 已校验 Project 启动生成
- **THEN** 系统创建不可变 PipelineRun 配置快照和初始 StageRun
- **THEN** UI 可在 Redis 不可用时读取最后持久化状态

#### Scenario: 启动 H5 推广运行
- **WHEN** Project 包含有效 PromotionBrief 且源视频已完成上传
- **THEN** PipelineRun 快照完整保存相同 Brief 与目标平台顺序
- **THEN** Project 后续变化不影响当前运行的受众、平台和转化目标

### Requirement: 动态规划阶段依赖
系统 SHALL 按阶段依赖调度媒体接入、分析、Clip、Variant、生成、合成、质检和导出，并 SHALL 在高光结果产生后受限扇出后续任务。

#### Scenario: 分析得到多个高光
- **WHEN** 高光分析成功且变体计划位于上限内
- **THEN** 编排器为每个合法 Clip 和 Variant 创建唯一 StageRun
- **THEN** 合成阶段只在所需 Clip、Voice 和 Subtitle 成功后进入可运行状态

### Requirement: 保证投递与执行幂等
系统 SHALL 使用 `runId + scopeId + stage + stageVersion + inputHash` 形成阶段幂等约束，并 SHALL 使用固定 BullMQ job ID 防止重复入队。

#### Scenario: Worker 完成写库后在确认队列前崩溃
- **WHEN** 相同任务被 BullMQ 再次投递
- **THEN** Worker 识别已成功的相同输入并返回原结果
- **THEN** 系统不重复调用 AI、不重复创建 Asset 且不重复计费

#### Scenario: 并发收到相同阶段任务
- **WHEN** 两个 Worker 同时尝试领取相同 StageRun attempt
- **THEN** 只有一个 Worker 能将阶段从排队状态原子更新为运行状态

### Requirement: 分类失败并有限重试
系统 SHALL 将失败分类为可重试与不可重试，只对超时、限流和暂时网络故障执行配置化有限重试和指数退避。

#### Scenario: OpenAI 返回限流
- **WHEN** AI Provider 返回可重试限流错误
- **THEN** StageRun 进入等待重试状态并记录下一次执行时间
- **THEN** 尝试次数达到上限后阶段进入失败状态

#### Scenario: 媒体格式确定性失败
- **WHEN** FFprobe 确认媒体不可解码
- **THEN** StageRun 立即进入不可重试失败且不消耗后续 AI 费用

### Requirement: 支持取消和安全清理
系统 SHALL 支持取消 PipelineRun，并 SHALL 阻止新阶段入队、取消未开始任务、通知运行中 Worker 在安全检查点停止并清理临时文件。

#### Scenario: 取消运行中流水线
- **WHEN** 用户确认取消仍有排队或运行阶段的 PipelineRun
- **THEN** 系统持久化取消请求并停止规划新阶段
- **THEN** 已成功产物保留，未开始阶段取消，运行阶段最终进入取消或已完成状态

### Requirement: 支持失败阶段重跑
系统 SHALL 允许从指定失败 StageRun 创建新 attempt，并 SHALL 复用未失效的上游结果并重新规划受影响的下游阶段。

#### Scenario: 重新生成失败配音
- **WHEN** 脚本成功而配音失败且用户重跑配音阶段
- **THEN** 系统复用原脚本并重新执行配音、字幕和合成
- **THEN** 系统不重新执行媒体分析或脚本生成

### Requirement: 自动恢复丢失调度
系统 SHALL 使用可靠投递记录和周期 reconciliation 修复已提交但未入队、已完成但未规划下游及失去租约的运行阶段。

#### Scenario: Redis 在阶段入队前不可用
- **WHEN** 数据库已提交待投递 StageRun 但 BullMQ 入队失败
- **THEN** Dispatcher 在 Redis 恢复后使用相同 job ID 完成投递

#### Scenario: Worker 在运行中失去心跳
- **WHEN** StageRun 租约超过配置时间且 Worker 无心跳
- **THEN** reconciler 按错误分类将阶段转为重试或失败而不永久停留在运行状态

### Requirement: 支持部分成功与真实进度事件
系统 SHALL 独立聚合每个 Variant 状态并区分成功、部分成功、失败和取消。系统 SHALL 持久化可重放的阶段事件并通过 SSE 发布真实离散状态。

#### Scenario: 一批变体部分导出失败
- **WHEN** 至少一个 Variant 可下载且至少一个 Variant 最终失败
- **THEN** PipelineRun 状态为部分成功，成功产物保持可用且失败变体可单独重跑

#### Scenario: SSE 客户端断线重连
- **WHEN** 客户端携带最后事件 ID 重新连接
- **THEN** API 从持久化事件补发缺失状态后继续推送实时事件
- **THEN** API 不伪造无法可靠计算的 AI 或 FFmpeg 百分比
