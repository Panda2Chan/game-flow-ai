## ADDED Requirements

### Requirement: 规划受限的内容变体
系统 SHALL 根据通过验证的高光、用户选择的目标时长和脚本风格创建 Variant，并 MUST 强制执行服务端最大变体数量。V1 每个 Variant SHALL 只包含一种脚本和一种配音。

#### Scenario: 规划多个高光与时长
- **WHEN** 用户选择多个高光及 15、30、45 或 60 秒目标时长
- **THEN** 系统只创建不越过源视频边界且不超过最大数量的 Variant
- **THEN** 系统在外部 AI 调用前持久化实际变体计划

#### Scenario: 组合数量超过上限
- **WHEN** 高光、时长和风格组合超过服务端最大变体数
- **THEN** 系统拒绝运行或要求用户缩小选择范围而不静默截断

### Requirement: 生成符合时长约束的脚本
系统 SHALL 为每个 Variant 生成挑战、揭秘、教程、剧情或搞笑中的一种结构化脚本，并 SHALL 校验旁白文本、内容摘要和预计朗读时长。

#### Scenario: 生成有效脚本
- **WHEN** 脚本 Provider 返回符合 Schema 且预计朗读时长位于容差内的内容
- **THEN** 系统保存脚本、风格、来源 Highlight、模型和提示词版本

#### Scenario: 脚本超过目标时长
- **WHEN** 脚本预计朗读时长超过 Variant 目标时长容差
- **THEN** 系统执行有限次数的压缩修订
- **THEN** 仍不满足时仅将该 Variant 的脚本阶段标记为失败

### Requirement: 生成配音资产
系统 SHALL 从已验证脚本生成配音，并 SHALL 使用 FFprobe 记录真实音频时长、格式和校验和。

#### Scenario: 配音成功
- **WHEN** TTS Provider 返回有效音频
- **THEN** 系统保存唯一 Voice Asset 和 Generation 记录
- **THEN** 后续字幕和渲染只引用最终成功的配音版本

#### Scenario: TTS 请求瞬时失败后成功
- **WHEN** TTS Provider 首次返回可重试错误且后续尝试成功
- **THEN** 系统只保留一个活动配音结果且不重复创建有效 Asset

### Requirement: 生成同步字幕
系统 SHALL 基于最终配音生成或对齐字幕时间轴，并 SHALL 输出 SRT 和渲染用 ASS Asset。

#### Scenario: 字幕对齐成功
- **WHEN** 配音 Asset 已完成且对齐结果可用
- **THEN** 字幕片段开始时间和结束时间单调、无重叠、文本非空且不超出音频时长
- **THEN** 系统保存可下载 SRT 和用于合成的 ASS

#### Scenario: 对齐结果越界
- **WHEN** 字幕片段包含负时间、重叠或超出配音时长
- **THEN** 系统执行确定性规范化并拒绝无法修复的结果

### Requirement: 生成平台标题
系统 SHALL 为视频号、抖音、快手、小红书和 B 站分别生成受长度及内容规则约束的标题，并 SHALL 将其关联到 PlatformPackage。

#### Scenario: 生成五个平台标题
- **WHEN** Variant 脚本和内容摘要有效
- **THEN** 系统为五个目标平台各保存一个通过 Schema 与长度校验的标题
- **THEN** 系统不执行任何自动发布动作

### Requirement: 生成确定性 PNG 封面
系统 SHALL 使用真实关键帧或可选图片 Provider 生成背景，并 SHALL 由确定性排版层叠加中文标题后输出 PNG。

#### Scenario: 使用关键帧生成封面
- **WHEN** 图片 Provider 未启用且 Variant 存在有效关键帧
- **THEN** 系统使用关键帧背景、配置化安全区和可用字体生成有效 PNG

#### Scenario: 图片模型背景包含不可用文字
- **WHEN** 图片 Provider 返回的背景包含不可依赖的生成文字
- **THEN** 系统仍由确定性排版层输出最终标题且不把模型文字作为发布标题

