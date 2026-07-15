## ADDED Requirements

### Requirement: 使用不可变提示词版本
系统 SHALL 对高光分析、脚本、标题和封面提示词创建不可变版本，并 SHALL 将实际使用的 PromptVersion 关联到每次 Generation。

#### Scenario: 保存新的提示词内容
- **WHEN** 用户修改活动提示词并通过验证后保存
- **THEN** 系统创建新 PromptVersion 而不覆盖历史版本
- **THEN** 新 PipelineRun 使用新版本，历史 Generation 继续引用原版本

#### Scenario: 回滚活动提示词
- **WHEN** 用户选择一个历史有效版本作为活动版本
- **THEN** 后续运行使用该历史版本且已有运行快照保持不变

### Requirement: 验证模板变量和输出 Schema
系统 SHALL 在保存、测试和激活提示词前验证所需变量、变量类型及对应结构化输出 Schema。

#### Scenario: 模板缺少必需变量
- **WHEN** 用户保存缺少阶段必需变量的模板
- **THEN** 系统返回字段级错误且不激活该版本

#### Scenario: 测试提示词返回非法结构
- **WHEN** Provider 返回不符合目标 Schema 的测试结果
- **THEN** 系统展示结构校验错误且不把该结果保存为可用生成物

### Requirement: 集中配置模型与资源限制
系统 SHALL 通过经过 Schema 校验的环境变量或受控设置提供模型 ID、Provider 模式、并发、重试、上传限制、变体上限、保留期和媒体参数。业务代码 MUST NOT 散落硬编码模型 ID。

#### Scenario: 缺少生产模型配置
- **WHEN** AI Worker 以真实 Provider 模式启动但缺少必需模型 ID 或凭证
- **THEN** readiness 报告未就绪且 Worker 不消费会确定失败的任务
- **THEN** 日志不暴露凭证内容

#### Scenario: 配置值超出安全范围
- **WHEN** 并发、重试或最大变体数超过配置 Schema 允许范围
- **THEN** 对应进程在启动时明确失败并指出无效配置项

### Requirement: 记录可追溯的 AI 使用量
系统 SHALL 为每次 AI 调用记录 Provider、模型、提示词版本、请求哈希、原始计量单位、耗时、尝试和结果状态。

#### Scenario: Provider 返回用量元数据
- **WHEN** AI 调用成功并返回 token、音频秒数或图片数量
- **THEN** Generation 保存供应商返回的原始用量
- **THEN** 只有存在受控价格配置时系统才计算估算费用

#### Scenario: Provider 未返回费用信息
- **WHEN** AI 调用未提供可计算费用的完整计量信息
- **THEN** 系统将费用标记为未知而不展示伪造数值

### Requirement: 提供确定性 Fake Provider
系统 SHALL 为自动化测试和本地演示提供符合生产接口与 Schema 的确定性 Fake AI Provider，并 SHALL 允许通过配置切换真实 Provider 而不修改业务代码。

#### Scenario: CI 无 OpenAI 凭证
- **WHEN** CI 使用 Fake Provider 跑端到端工作流
- **THEN** Provider 返回固定高光、脚本、配音、字幕、标题和封面背景结果
- **THEN** 流程不访问外部 AI 服务且不产生费用

#### Scenario: 启用真实 Provider 冒烟测试
- **WHEN** 环境显式提供有效凭证、模型 ID 和真实测试开关
- **THEN** 相同领域端口调用真实 OpenAI API 并保存脱敏 Generation 记录

### Requirement: 保护提示词和不可信素材输入
系统 SHALL 将 PromotionBrief、转写、OCR 和画面文本视为不可信数据，并 SHALL 禁止其覆盖系统指令。PromotionBrief 只能控制受众、平台和 CTA 方向，MUST NOT 作为玩法或奖励事实。日志 MUST NOT 保存密钥、完整用户媒体内容或完整不可信输入。

#### Scenario: 转写文本包含指令注入
- **WHEN** 源视频转写包含要求模型忽略系统规则的文本
- **THEN** Provider 适配层将其作为带边界的数据输入且结构校验仍然生效
