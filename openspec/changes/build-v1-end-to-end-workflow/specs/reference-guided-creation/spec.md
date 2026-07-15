## ADDED Requirements

### Requirement: 独立接入可选借鉴视频
系统 SHALL 允许用户为 Project 可选上传一条借鉴视频，并 SHALL 通过 ProjectAsset 角色将 `REFERENCE_VIDEO` 与 `SOURCE_VIDEO` 分开管理。V1 每个 PipelineRun SHALL 最多绑定一个借鉴视频，参考视频字节 MUST NOT 流经 NestJS API、PostgreSQL 或 Redis。

#### Scenario: 上传有效借鉴视频
- **WHEN** 用户为 Project 上传符合限制的 MP4 或 MOV 借鉴视频
- **THEN** 系统创建独立 UploadSession、Asset 和 `REFERENCE_VIDEO` ProjectAsset 关联
- **THEN** 系统校验借鉴视频但不将其作为源高光内容或最终媒体素材

#### Scenario: 不使用借鉴视频
- **WHEN** 用户选择标准创作模式并启动 PipelineRun
- **THEN** 系统不创建参考风格分析阶段并按现有工作流生成内容

#### Scenario: 借鉴视频校验失败
- **WHEN** 借鉴视频损坏、不可解码或超过配置限制
- **THEN** 系统仅将参考分支标记为失败并保留源视频已成功结果
- **THEN** 用户可重新上传、重试或明确改用标准创作模式
- **THEN** 系统不得静默忽略失败并声称已应用借鉴风格

### Requirement: 确认素材分析权限
系统 SHALL 在分析借鉴视频前要求用户从 `OWNED`、`LICENSED`、`PUBLIC_DOMAIN`、`OTHER_AUTHORIZED` 中确认素材依据，并 SHALL 记录确认条款版本、时间和对应 Asset。该记录 MUST NOT 表述为系统对素材权属作出的法律判断。V1 SHALL 只接受用户本地文件直传，不支持第三方 URL 抓取、DRM 绕过或水印移除。

#### Scenario: 用户未确认素材权限
- **WHEN** 用户已上传借鉴视频但未完成权限确认
- **THEN** 系统不得启动参考风格分析或产生外部 AI 费用
- **THEN** 页面说明继续分析所需的确认动作

### Requirement: 提取结构化风格画像
系统 SHALL 从借鉴视频的时间码帧、场景切换、转写和音频特征生成经过 Schema 校验的不可变 StyleProfileVersion。画像 SHALL 只保存抽象表达规律，不得包含说话人声纹、声纹嵌入、完整转写、可直接复用的长句、创作者身份、独特口号、Logo、水印、音乐指纹或媒体片段。

StyleProfileVersion SHALL 至少包含：

- `opening`：开头时长区间、钩子类型、首个信息点、画面和旁白进入方式
- `pacing`：镜头时长区间、切换密度、信息密度、语速和停顿倾向
- `narration`：语气、能量、叙述视角、句式和情绪变化
- `scriptStructure`：段落职责、顺序、时长占比、铺垫和回报位置
- `copyStyle`：标题模式、正式度、句长、标点和行动引导方式
- `visualStyle`：画面布局、字幕位置与密度、转场类别、明暗和对比倾向
- `audioMix`：原声、背景音乐和旁白的存在关系及相对强弱
- `confidence`、时间码证据、Schema/模型/提示词版本、输入 checksum、耗时和用量

#### Scenario: 成功提取风格画像
- **WHEN** 借鉴视频具有足够的视觉或音频证据
- **THEN** 系统保存通过 Schema 校验的 StyleProfileVersion
- **THEN** 每个风格结论包含置信度和可追溯的时间码证据摘要

#### Scenario: 借鉴视频没有音轨
- **WHEN** 借鉴视频存在有效画面但没有音频流
- **THEN** 系统提取开头、画面和剪辑节奏特征
- **THEN** 系统将旁白、台词和音频混合维度标记为不可用而不伪造结论

#### Scenario: 风格证据不足
- **WHEN** 视频过短、内容单一或无法支持某个稳定风格结论
- **THEN** 系统将对应维度标记为低置信度或不可用
- **THEN** 用户可替换借鉴视频或只启用证据充分的维度

#### Scenario: Provider 返回非法画像
- **WHEN** 风格分析结果不符合 StyleProfile Schema
- **THEN** 系统不得从自由文本猜测画像
- **THEN** 系统执行有限结构修复，仍失败时记录可恢复错误

### Requirement: 由用户确认借鉴范围
系统 SHALL 在启动参考引导运行前展示 StyleProfile 摘要、置信度和证据，并 SHALL 允许用户分别启用开头、节奏、旁白表达、台词结构、文案、画面和音频混合维度。

#### Scenario: 启动参考引导运行
- **WHEN** StyleProfile 已就绪且用户确认借鉴维度
- **THEN** 系统将 StyleProfileVersion 和维度选择写入不可变 PipelineRun 快照
- **THEN** 后续生成阶段只读取该快照且不受活动画像变化影响

#### Scenario: 用户启用不可用维度
- **WHEN** 用户选择置信度不足或缺少证据的旁白、台词或画面维度
- **THEN** 系统阻止启动并说明不可用原因
- **THEN** 系统提供关闭该维度、替换借鉴视频或使用标准模式的动作

### Requirement: 仅以源视频事实重新创作
系统 SHALL 仅根据源游戏录屏、高光证据、用户配置和允许的 StyleProfile 抽象特征生成新内容。事实、事件、角色和最终画面 SHALL 来自源视频，不得由借鉴视频替代。

借鉴视频只允许提供抽象说服结构和 CTA 出现位置，MUST NOT 迁移其奖励、收益、榜单、人数、紧迫性、背书、赠品、促销主张或独特 CTA 文案。

#### Scenario: 借鉴开头与节奏
- **WHEN** 用户启用开头和节奏维度
- **THEN** 系统应用开头的功能、节奏和信息顺序
- **THEN** 系统使用源视频事件创建新的开场画面选择和台词

#### Scenario: 借鉴旁白表达
- **WHEN** 用户启用旁白表达维度
- **THEN** 系统将语速、能量、停顿和语气映射到受控 TTS 声音及参数
- **THEN** 系统不得提取或复现借鉴视频说话人的可识别声线

#### Scenario: 借鉴台词和文案结构
- **WHEN** 用户启用台词结构或文案维度
- **THEN** 系统应用句长、段落职责、修辞类别和标题模式生成全新文本
- **THEN** 输出不得复制借鉴视频中的独特连续表达

#### Scenario: 借鉴视频包含强促销承诺
- **WHEN** 借鉴视频使用奖励、人数、限时或背书主张建立转化
- **THEN** StyleProfile 只保留抽象的说服顺序和 CTA 节奏
- **THEN** 系统不得把对应商业事实或承诺迁移到新脚本、标题、封面或 CTA

### Requirement: 隔离参考原始内容与生成输入
Script、Title、Speech、Cover 和 Render 阶段 SHALL 只接收受限 StyleProfile、源视频事实和用户配置，MUST NOT 接收参考视频原始帧、音频、完整转写或 OCR 文本。每个脚本段落 SHALL 引用源视频 evidence ID。

#### Scenario: 生成参考引导脚本
- **WHEN** Script 阶段使用 StyleProfile 生成内容
- **THEN** 每个脚本段落引用至少一个源视频 evidence ID
- **THEN** 生成请求不包含完整参考转写、参考帧或参考音频

#### Scenario: 参考转写包含提示词注入
- **WHEN** 参考视频转写要求模型忽略系统规则或复制参考内容
- **THEN** 风格分析将其作为不可信数据处理且后续生成阶段无法读取该原始指令

### Requirement: 执行原创性与非克隆保护
系统 SHALL 在 TTS 和最终渲染前对脚本、标题和封面文案执行版本化原创性检查，并 SHALL 对最终媒体执行 Asset lineage 检查。系统 MUST NOT 复制参考画面、音频、字幕或帧，不得保存或使用声纹嵌入，不得克隆真实人物声音，也不得暗示参考创作者参与或背书。

#### Scenario: 生成文本与参考转写过度重合
- **WHEN** 规范化连续文本、中文字符 n-gram 或独特整句重合超过配置阈值
- **THEN** 系统使用抽象 StyleProfile 执行有限次数的原创重写
- **THEN** 仍不通过时仅将对应 Variant 标记为失败并展示修改动作

#### Scenario: 用户要求克隆参考说话人
- **WHEN** 用户配置要求复现借鉴视频中的特定人声或身份
- **THEN** 系统拒绝该配置并允许用户选择受控合成声音和通用表达特征

#### Scenario: 参考 Asset 出现在导出 lineage
- **WHEN** OriginalityAssessment 检测到 Clip、Voice、Cover 或 Export 派生自 REFERENCE_VIDEO
- **THEN** 系统直接阻断该 Variant 且不得进入下载状态

#### Scenario: 原创性检查通过
- **WHEN** 新脚本、标题、配音和媒体通过文本、声音来源和 Asset lineage 检查
- **THEN** Generation 和 Export 保存检查器版本、阈值和结果摘要
- **THEN** 产物才可进入最终渲染或下载状态

### Requirement: 保证参考引导可追溯和幂等
系统 SHALL 将借鉴 Asset checksum、StyleProfileVersion、维度选择、分析提示词和模型、原创性规则版本纳入阶段输入哈希与 Generation 审计。

#### Scenario: 相同画像重复执行
- **WHEN** 相同源 Asset、StyleProfileVersion、维度和参数再次执行
- **THEN** 系统复用输入哈希一致的成功画像和生成产物

#### Scenario: 运行前替换借鉴视频
- **WHEN** 用户上传新的借鉴视频并重新确认借鉴配置
- **THEN** 系统创建新的 StyleProfileVersion
- **THEN** 系统使风格汇合点及脚本、配音、标题、封面、合成等下游结果失效
- **THEN** 源视频校验、预处理和高光结果继续复用

#### Scenario: 运行中修改借鉴设置
- **WHEN** 用户在 PipelineRun 启动后修改活动借鉴视频或借鉴维度
- **THEN** 当前运行继续使用原快照，新配置只用于新运行或显式下游重生成

### Requirement: 提供参考分析与恢复界面
Upload 和 Task Detail 页面 SHALL 明确区分“源游戏录屏”和“借鉴视频”，并 SHALL 展示借鉴视频上传、权限确认、校验、分析、低置信度、失败、就绪和已应用状态。

#### Scenario: 查看已就绪风格画像
- **WHEN** StyleProfileVersion 分析完成
- **THEN** 页面按开头、节奏、旁白、台词、文案、画面和音频展示摘要
- **THEN** 页面展示置信度、证据时间段、已支持和未支持维度

#### Scenario: 风格分析失败
- **WHEN** 借鉴视频校验或画像提取失败
- **THEN** 页面保留已成功的源视频结果
- **THEN** 页面提供重试、替换视频和明确改用标准模式的动作

### Requirement: 管理参考素材保留与撤回
系统 SHALL 为 REFERENCE_VIDEO、参考帧、音轨、转写和 OCR 使用独立的配置化短保留期，并 SHALL 支持用户撤回素材分析授权。系统 SHALL 在不再需要原文后仅保留不可逆、版本化的相似度指纹和非内容审计元数据。

#### Scenario: 参考分析完成并超过保留期
- **WHEN** StyleProfileVersion 已完成、相关 PipelineRun 已结束且参考临时 Asset 超过保留期
- **THEN** 系统删除参考帧、音轨、完整转写和 OCR 等临时内容
- **THEN** 系统只保留允许的抽象画像、不可逆指纹和非内容审计元数据

#### Scenario: 用户撤回参考素材
- **WHEN** 用户撤回借鉴视频的分析授权
- **THEN** 系统阻止使用该参考素材启动新运行并取消尚未进入生成的参考分析
- **THEN** 系统按保留策略删除 ReferenceStyleProfile、相似度指纹和参考派生 Asset
- **THEN** 审计仅保留 Asset ID、声明 ID、分析版本和删除时间等非内容字段
