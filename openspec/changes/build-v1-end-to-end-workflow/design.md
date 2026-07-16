## Context

GameFlow AI 的核心业务是为 H5 小游戏的社媒达人推广任务生成转化型视频。V1 必须建立一条真实可运行的媒体生产链路，同时把“让观看者想立即试玩”落成可验证的推广结构，并满足大文件直传、长任务异步执行、动态任务扇出、AI 结果不确定、FFmpeg 资源密集和失败后可恢复等约束。

主要参与者包括内容创作者、前端应用、NestJS API、AI Worker、Media Worker、PostgreSQL、Redis/BullMQ、S3 兼容对象存储和 OpenAI。V1 面向单工作区或受保护的私有部署，不承担公网多租户 SaaS 的身份与权限管理。

设计必须满足八个 capability spec，并遵循 `docs/ui-guidelines.md`。其中 PostgreSQL 是业务状态的唯一事实来源，Redis 仅负责执行调度和短期通知；所有媒体二进制均存放在私有对象存储。

## Goals / Non-Goals

**Goals:**

- 从浏览器上传真实 MP4、MOV，到下载通过质检的 1080 x 1920 MP4、PNG、SRT/ASS 和平台标题。
- 通过版本化 PromotionBrief 固定游戏名称、H5 类目、目标人群、目标平台和打开游戏的转化目标。
- 从源视频证据生成 Hook、玩法/挑战、反馈/回报和 CTA 结构完整的达人推广素材。
- 支持一条可选借鉴视频，将其抽象风格画像用于开头、节奏、旁白、台词结构、文案和画面表达，同时保证生成事实与最终媒体来自源视频。
- 允许 Web、API、AI Worker 和 Media Worker 独立运行、重启和扩缩容。
- 使每个阶段可追踪、幂等、有限重试、可取消，并能从失败阶段继续。
- 使用 Fake AI Provider 在无外部凭证的 CI 和本地环境中稳定跑通完整链路。
- 保留真实 OpenAI Provider，使人工冒烟测试无需修改业务代码。
- 为提示词、模型、AI 用量、媒体参数、阶段状态和产物建立可复现记录。
- 以模块化单体和清晰 package 边界控制 V1 工程复杂度。

**Non-Goals:**

- 不实现自动发布、数据分析、ROI、AI 复盘、计费或配额产品。
- 不实现组织、租户、RBAC、多账号矩阵或用户自助注册。
- 不实现一键 100 版本、复杂 A/B 组合或专业逐帧时间轴编辑器。
- 不引入 Temporal、Kafka、Kubernetes 或独立微服务数据库。
- 不实现智能主体跟踪；V1 采用确定性竖屏布局。
- 不复制借鉴视频的画面、音轨、字幕、逐字台词、标题或独特口号，不克隆参考说话人的声音或身份。
- 不实现多参考视频融合、第三方 URL 抓取、DRM 绕过、水印移除或法律意义上的侵权判断。
- 不把高光分析描述为无需人工检查即可发布的最终判断。
- 不实现真实转化率预测、自动投放、发布归因或达人任务结算，也不把推广就绪检查描述为效果保证。
- 不允许 PromotionBrief 或借鉴视频成为虚构玩法、奖励、收益、榜单、人数、紧迫性或背书的事实来源。

## Decisions

### 1. 使用 TypeScript Monorepo 与四个运行应用

采用 pnpm workspace 和 Turborepo，建立以下边界：

```text
apps/
├── web             # Next.js App Router，页面和客户端交互
├── api             # NestJS REST、SSE、业务状态和编排
├── worker-ai       # OpenAI/Fake Provider 与结构化输出校验
└── worker-media    # FFmpeg、FFprobe、临时文件和媒体质检
packages/
├── contracts       # Zod DTO、队列 payload、事件和错误契约
├── db              # Prisma Schema、迁移、Repository 和事务辅助
├── ai              # Provider 端口、提示词渲染和输出 Schema
├── media           # 时间码、FFmpeg 参数、探测和质检规则
└── config          # 各进程环境变量 Schema 与共享配置
```

`contracts` 不依赖任何 app。`ai` 与 `media` 只返回结构化结果，不直接决定业务状态。Worker payload 只携带 ID、stage version、attempt 和 trace context，不携带媒体字节、完整签名 URL 或大段提示词。

选择此方案是为了共享类型和工具链，同时保持 API 与资源密集 Worker 的运行隔离。备选方案是独立微服务仓库或 Next.js 全栈单进程；前者对 V1 运维过重，后者无法可靠承载长任务和 FFmpeg。

### 2. API 采用模块化单体

NestJS API 按领域拆分模块：

```text
ProjectsModule       UploadsModule        AssetsModule
PipelineModule       HighlightsModule     VariantsModule
ReferencesModule     OriginalityModule    PromptsModule
ExportsModule        EventsModule         StorageModule
ObservabilityModule  HealthModule
```

模块通过应用服务和显式端口协作，不跨模块直接访问对方 Prisma model。PipelineModule 负责规划流程，Worker 只执行指定 StageRun，不能自行推断下游业务。

选择模块化单体是因为 V1 只有一个产品边界和一套业务数据。只有出现独立团队发布、明确故障域或单模块吞吐要求时才拆服务。

### 3. PostgreSQL 保存业务事实，BullMQ 只执行任务

核心数据模型：

| 实体 | 关键职责 |
| --- | --- |
| `Project` | 用户可见的一次视频创作项目、PromotionBrief 和聚合状态 |
| `UploadSession` | 分片上传生命周期、对象键和完成信息 |
| `Asset` | 私有对象引用、类型、checksum、媒体元数据和生命周期 |
| `ProjectAsset` | Asset 在 Project 中的 `SOURCE_VIDEO` 或 `REFERENCE_VIDEO` 角色及权利确认 |
| `PipelineRun` | pipeline version、不可变配置快照、取消和聚合状态 |
| `StageRun` | stage key/version、scope、input hash、attempt、租约和错误 |
| `JobDispatch` | 数据库到 BullMQ 的可靠投递记录 |
| `PipelineEvent` | 编排事件和可重放 SSE 事件 |
| `Highlight` | 高光区间、评分、理由、证据和分析来源 |
| `Clip` | 源时间窗口与切片 Asset |
| `Variant` | 目标时长、脚本风格、配音、字幕和画面配置 |
| `PlatformPackage` | 平台标题、封面及最终 Export 引用 |
| `PromptTemplate` / `PromptVersion` | 提示词用途与不可变版本 |
| `Generation` | Provider、模型、提示词、输入哈希、用量和结果 |
| `ReferenceStyleProfile` | 参考素材的不可变抽象风格画像、置信度和分析版本 |
| `ReferenceStyleEvidence` | 风格结论的时间码、抽象描述和置信度，不保存可复用原文 |
| `OriginalityAssessment` | 文本重合、声音来源、Asset lineage 和重写决策 |
| `Export` | 编码预设、质检结果和最终下载 Asset |

`PromotionBrief` 作为 `Project.configJson` 中的严格版本化对象保存，并完整冻结到 `PipelineRun.configSnapshotJson`。V1 字段仅包含 `schemaVersion`、`gameName`、固定 `H5_MINI_GAME` 类目、固定 `OPEN_H5_GAME` 转化目标、`targetAudience` 和 `targetPlatforms`。玩法卖点不由 Brief 自由输入，必须从源视频 evidence 提取。

StageRun 唯一约束使用：

```text
(runId, stageKey, stageVersion, scopeType, scopeId, inputHash, attempt)
```

PipelineRun 状态包括 `PENDING`、`RUNNING`、`PARTIALLY_SUCCEEDED`、`SUCCEEDED`、`FAILED`、`CANCELLED`。StageRun 状态包括 `PENDING`、`QUEUED`、`RUNNING`、`RETRY_WAIT`、`SUCCEEDED`、`FAILED`、`CANCELLED`、`SKIPPED`。

Redis 丢失后，Dispatcher 和 Reconciler 能从 PostgreSQL 重建待执行任务。备选方案是直接把 BullMQ job 状态映射为业务状态，但队列清理、Redis 故障或重复投递会导致不可恢复和重复计费，因此不采用。

### 4. 使用可靠投递与数据库事件驱动编排

API 或 Planner 在一个数据库事务中写入 StageRun、JobDispatch 和 PipelineEvent。Dispatcher 使用固定 job ID 将 JobDispatch 投递到 BullMQ，成功后标记已投递。投递器并发领取记录时使用数据库锁避免重复工作。

Worker 执行流程：

1. 通过条件更新领取 `QUEUED` 或到期 `RETRY_WAIT` 的 StageRun。
2. 下载所需 Asset 到任务独立临时目录。
3. 在外部调用和 FFmpeg 启动前后检查取消状态与租约。
4. 执行 Provider 或媒体函数，校验结构化结果。
5. 在一个事务中写入 Asset、Generation、StageRun 结果和 PipelineEvent。
6. 最终清理临时目录，由 Planner 根据成功事件规划下游阶段。

Reconciler 周期扫描以下异常：

- JobDispatch 已提交但未成功入队。
- StageRun 已成功但下游尚未规划。
- StageRun 已排队但没有有效 job。
- StageRun 处于运行状态但租约和心跳已超时。

此方案比只监听 BullMQ QueueEvents 多一层数据库记录，但可以覆盖 API、Worker 或 Redis 在任意边界崩溃的情况。

### 5. 使用动态且有上限的流水线 DAG

```text
显式启动 PipelineRun
  ├── SOURCE_VIDEO
  │    -> probe-source -> preprocess-source
  │    -> transcribe-source + sample-source-frames
  │    -> analyze-highlights
  │
  └── optional REFERENCE_VIDEO
       -> verify-rights -> probe-reference -> preprocess-reference
       -> transcribe-reference + sample-reference-frames + analyze-rhythm
       -> extract-reference-style-profile

analyze-highlights + optional StyleProfileVersion
  -> rank-promotion-moments
  -> build-reference-guided-plan
  -> build-promotion-narrative
  -> plan-variants
       └── per Highlight / Variant
            ├── cut-clip
            └── generate-script -> originality-check
                 ├── synthesize-voice -> align-subtitles ┐
                 ├── generate-platform-titles            ├── finalize-package
                 └── select/generate-cover -> render-cover│
            cut-clip + voice + subtitles -> compose -> quality-check
            -> claim-evidence-check -> asset-lineage-check
            -> promotion-package-check -> downloadable-export
```

高光分析完成前不能预建完整 BullMQ Flow，因为候选数量未知。Planner 在每个边界根据数据库结果动态创建下一批 StageRun，并在创建前执行高光数、目标时长、脚本风格和最大 Variant 数限制。

源视频与借鉴视频可并行校验和预处理。`analyze-highlights` 不依赖借鉴视频，避免参考事实污染源内容识别。`build-reference-guided-plan` 是双分支唯一汇合点，只接收源 Highlight、源 evidence ID、不可变 StyleProfileVersion 和用户确认维度。

当用户选择参考引导模式时，StyleProfile 失败不得静默降级。用户必须显式重试、替换借鉴视频或创建不使用参考视频的新 PipelineRun。V1 每个 PipelineRun 最多绑定一个 StyleProfileVersion。

用户上传时填写 PromotionBrief，并选择目标时长与脚本风格。UI 在上传确认后调用 `POST /v1/projects/:projectId/runs` 启动运行，避免仅完成上传就产生不可撤销的 AI 费用。PromotionBrief 只影响受众、平台和 CTA 方向，不得覆盖源视频事实。

V1 每个 Variant 只生成一种脚本、配音和封面。五个平台标题属于 PlatformPackage 元数据，不会触发五次相同视频渲染。

### 6. 阶段幂等、重试、取消和局部重跑

阶段输入哈希覆盖上游 Asset checksum、运行配置、prompt version、model ID、stage version 和相关参数。参考引导阶段还覆盖借鉴 Asset checksum、StyleProfileVersion、借鉴维度和 OriginalityAssessment 规则版本。相同输入且已有成功 StageRun 时直接复用结果。

业务逻辑 job ID 使用 `stageRunId:attempt` 并持久化在 JobDispatch 与队列 payload 中。
BullMQ 5 不接受包含冒号的自定义 job ID，因此传输层使用该逻辑 ID 的确定性、无冒号编码；
Dispatcher 重投必须得到相同传输 ID。Worker 领取、完成和失败均使用条件更新，防止两个
Worker 同时提交有效结果。

错误分类：

| 类型 | 示例 | 行为 |
| --- | --- | --- |
| 暂时错误 | 超时、限流、网络、对象存储暂时不可用 | 有限指数退避重试 |
| 输入错误 | 损坏媒体、越界时间码、缺失必需 Asset | 不重试，返回恢复动作 |
| Provider 输出错误 | Schema 不匹配、空结果 | 有限结构修复，随后失败 |
| 系统错误 | 磁盘不足、配置错误、工具缺失 | 失败并触发运维告警 |
| 取消 | 用户取消、上游被取消 | 协作式停止并清理 |

取消采用协作式机制。API 写入 `cancelRequestedAt`，阻止规划新阶段并取消未开始 job；运行中 Worker 在安全检查点停止。已经成功的 Asset 保留。

局部重跑为失败 StageRun 创建新 attempt，并使受影响下游结果失效。未变化且成功的上游结果继续复用，历史 attempt 不覆盖。

### 7. 大文件走数据面直传

REST API 只负责控制面：创建 Project、上传会话、运行、查询、取消、重试、提示词和下载授权。浏览器使用签名 URL 直接与私有 S3/MinIO 交互。

主要接口：

```text
POST   /v1/projects
       body.promotionBrief = required H5 campaign context
GET    /v1/projects
GET    /v1/projects/:projectId

POST   /v1/projects/:projectId/uploads
       body.role = SOURCE_VIDEO | REFERENCE_VIDEO
POST   /v1/uploads/:uploadId/parts/:partNumber
POST   /v1/uploads/:uploadId/complete
DELETE /v1/uploads/:uploadId
DELETE /v1/projects/:projectId/reference

POST   /v1/projects/:projectId/runs
       body.referenceGuidance = optional profileId + dimensions
GET    /v1/runs/:runId
POST   /v1/runs/:runId/cancel
POST   /v1/stage-runs/:stageRunId/retry
GET    /v1/runs/:runId/events

GET    /v1/runs/:runId/highlights
GET    /v1/runs/:runId/variants
GET    /v1/runs/:runId/reference-style-profile
GET    /v1/variants/:variantId
GET    /v1/variants/:variantId/originality-assessment
POST   /v1/assets/:assetId/download-url

GET    /v1/prompt-templates
POST   /v1/prompt-templates/:templateId/versions
POST   /v1/prompt-versions/:versionId/test
POST   /v1/prompt-versions/:versionId/activate
```

SSE 只传事件 ID、run ID、stage、scope、状态、时间和结果摘要。PipelineEvent 使用单调递增 ID，客户端通过 `Last-Event-ID` 重连，API 先从 PostgreSQL 重放再订阅实时唤醒。

备选方案是 WebSocket 或频繁轮询。V1 主要是服务端单向状态更新，SSE 更简单；REST 快照仍作为重连和最终一致性来源。

### 8. OpenAI 通过可替换 Provider 接入

`packages/ai` 定义以下端口：

```text
TranscriptionProvider
HighlightAnalysisProvider
ScriptProvider
SpeechProvider
SubtitleAlignmentProvider
TitleProvider
CoverBackgroundProvider
ReferenceStyleAnalysisProvider
```

真实实现分别使用 OpenAI Responses、Audio 和 Image 能力。模型 ID、超时和重试均从配置注入，不出现在业务代码。所有文本和时间码结果通过 Zod/JSON Schema 验证，转写、OCR 和画面文字作为带边界的不可信数据输入。

高光分析不直接上传长视频。Media Worker 先生成带源时间码的场景帧、周期帧和音轨，AI Worker 使用转写、帧和媒体摘要生成结构化 Highlight。

Fake Provider 返回符合相同 Schema 的确定性 fixture。Fake Speech 返回可解码的短音频 Asset 和已知时间轴，使真实 FFmpeg 仍能完成合成和质检。真实 OpenAI 测试只在显式开关和凭证存在时运行。

PromotionBrief 作为结构化、不可信的创作约束进入 Highlight、Script、Title 和 Cover 输入。它可以改变候选排序、叙述对象和平台表达，但不能提供玩法事实。生成脚本必须形成 `HOOK -> BUILD -> PAYOFF -> CTA`，其中玩法、奖励、难度和结果主张必须引用源 evidence ID；缺少证据时删除主张而不是补写想象内容。

选择 Provider 端口而不是在业务服务中直接调用 SDK，是为了控制测试成本、供应商变化和结构化输出失败。

#### Reference-guided generation

风格提取阶段可以读取参考视频的受控采样帧、临时转写、场景信息和音频节奏。它输出 allowlist Schema 的 ReferenceStyleProfile，至少包含 `opening`、`pacing`、`narration`、`scriptStructure`、`copyStyle`、`visualStyle`、`audioMix`、`confidence` 和 provenance。

画像使用枚举、范围、比例和抽象描述，不保存完整台词、可识别口号、创作者身份、声纹、Logo、水印或音乐指纹。Script、Title、Speech、Cover 和 Render 阶段不能读取参考视频原始帧、音频、完整转写或 OCR，只读取 StyleProfile 与源视频 evidence。每个脚本 beat 必须引用源 evidence ID。

旁白借鉴只提取语速、能量、停顿、重音和情绪方向，由 VoiceStylePresetResolver 映射到受控 `voiceCatalogId`、speed 和 instructions。SpeechProvider 不接受参考音频、speaker embedding 或人物身份，V1 不提供声音克隆。

原创性检查在 TTS 与渲染前执行：

1. 对生成脚本、开头、标题和封面文案执行 Unicode NFKC、大小写、空白与标点规范化。
2. 检查长连续片段、中文字符 n-gram、最长公共子串和独特整句重合。
3. 对同时来自源视频的必要游戏名称和事实短语应用受控白名单。
4. 首次超过配置阈值时执行一次只使用抽象 StyleProfile 的原创化修订。
5. 修订后仍超限则 Variant 失败，不继续 TTS 与渲染。
6. 语义相似度只作为可解释风险信号，确定性重合与 lineage 规则负责硬阻断。

最终 Export 执行 Asset lineage 检查。Clip、Voice、Cover、Subtitle 和 Export 的二进制祖先只能来自 SOURCE_VIDEO、批准的 TTS、字体和生成背景，任何 REFERENCE_VIDEO 或其临时派生 Asset 出现都直接阻断下载。

### 9. 媒体处理使用固定模板和隔离 Worker

Media Worker 镜像固定 FFmpeg、FFprobe 和中文字体版本。Node.js 使用 `spawn(command, args)` 或等价无 Shell API 执行参数数组，用户输入不能进入命令字符串。

每个任务使用独立临时目录，并设置进程超时、CPU/内存并发、磁盘预算和 finally 清理。输入输出通过对象存储流式读取或受控落盘，Asset 记录 checksum、参数、工具版本和来源关系。

参考视频使用独立临时前缀和更短保留期。StyleProfile 生成后，参考帧、音轨、完整转写和 OCR 在相关运行结束且超过保留期时删除，只保留抽象画像、不可逆相似度指纹和非内容审计元数据。参考 Asset 永远不能传入渲染器。

V1 竖屏默认使用模糊背景填充和原始横屏完整居中，避免裁掉游戏 HUD。竖屏源视频按比例缩放或安全裁切。智能主体跟踪留到后续版本。

最终编码固定为：

```text
1080 x 1920
H.264 video
AAC audio
yuv420p
faststart
```

旁白与原声按配置混音，ASS 字幕烧录于安全区。质检检查可解码、分辨率、编码、时长、音轨、像素格式、黑帧和静音阈值。只有质检通过的 Export 才能下载。

封面优先使用关键帧或图片 Provider 背景，再由确定性图像排版叠加中文标题，避免依赖图片模型绘制准确文字。

本地开发不能假设宿主 FFmpeg 编译了 `ass`、`subtitles` 或 `drawtext`。Hook、逐句字幕、CTA 和封面中文文字由 Media Worker 使用固定字体预渲染为 PNG，FFmpeg 只负责 `overlay`、`fade` 和时间轴合成；容器内 libass 仍作为正式 ASS 产物和附加验证能力。缺少任一必需文字层时 StageRun 失败，不允许静默降级为纯录屏。

当前可本地验收的 V1 垂直链路保持三个 StageRun：`probe-and-validate@1 -> generate-promotion-content@2 -> render-promotion-video@2`。AI Stage 先生成脚本，再合成真实 Voice Asset、探测实际音频时长、对齐字幕并生成平台标题；媒体二进制写入私有对象存储，StageRun JSON 只传对象描述符。Media Stage 读取源视频、Voice 和字幕，输出 MP4、PNG 封面、质检摘要和组合完整性摘要。完整 Variant DAG 仍由任务 4.6 承担，本垂直链路不伪造 Variant、Asset 或 Export 数据库记录。

推广成片的成功门槛为：Voice 已混入、字幕已烧录、前 3 秒 Hook 可见、结尾 CTA 可见、PNG 封面存在、标准媒体质检通过。以上任一条件缺失时不得返回 `downloadEligible: true`，API 和 Web 也不得展示“生成成功”。

### 10. Web 使用服务端布局与客户端交互岛

Next.js App Router 负责应用壳、路由和服务端布局。上传器、播放器、SSE 状态、表单和需要 Motion 的组件作为小型 Client leaf。

TanStack Query 管理 REST 快照。SSE 事件只更新或失效对应 run、stage、variant 和 export cache。React Hook Form 与 Zod 管理上传配置、提示词和设置。

页面实现必须遵循 `docs/ui-guidelines.md`：

- Tailwind CSS v4 与深度定制 shadcn/ui。
- Geist 与 Geist Mono，单一绿色强调色，浅色和深色双主题。
- 无营销 Hero、无卡片嵌套、不伪造进度。
- 视频、缩略图、时间轴、工具栏和状态区域使用稳定尺寸。
- 所有异步区域覆盖 Loading、Empty、Error、Success、Disabled、Cancelled。
- Upload 明确区分必需的源游戏录屏与可选借鉴视频，显示“仅提取抽象风格，不复制原画面、原声或原台词”的用途说明和权利确认。
- Upload 要求填写 H5 游戏名称、目标人群和目标平台，并明确“玩法卖点从源视频识别，不生成虚假奖励或效果承诺”。
- Task Detail 展示 StyleProfile 摘要、置信度、证据时间段、已应用和不支持的维度，以及 OriginalityAssessment 的可解释结果。
- Task Detail 与 Export 展示推广叙事结构、主张 evidence、CTA 和推广就绪检查结果。
- 375 x 812、768 x 1024、1440 x 900 明确适配。
- 核心流程可仅用键盘完成，并支持 reduced motion。

### 11. 结构化日志、健康检查和数据保护

所有服务使用结构化日志并传播 `requestId`、`projectId`、`runId`、`stageRunId` 和 `jobId`。记录阶段耗时、重试、队列深度、AI 原始用量和媒体处理耗时，不记录 API Key、完整签名 URL、用户媒体内容或完整不可信模型输入。

健康检查区分 liveness 与 readiness。API readiness 检查 PostgreSQL、Redis 和对象存储；Worker readiness 检查自身依赖、Provider 配置和 FFmpeg/FFprobe 可执行性。

上传对象先进入隔离前缀，完成扩展名、MIME、文件魔数和 FFprobe 校验后才能进入流水线。对象键由服务端生成，存储桶默认私有。

参考视频只接受本地文件直传，不提供第三方 URL 抓取、DRM 绕过或水印移除。风格分析开始前保存 `OWNED`、`LICENSED`、`PUBLIC_DOMAIN` 或 `OTHER_AUTHORIZED` 权利确认类别、条款版本和时间。撤回后停止新运行并清理参考派生内容，审计只保留非内容元数据。

V1 不实现应用级多用户权限。远程部署 MUST 位于受保护的私有网络或反向代理认证之后，不允许匿名暴露控制面 API。

### 12. 测试策略以确定性黄金路径为核心

- 单元测试覆盖状态机、DAG 规划、输入哈希、时间码、重试分类、Schema 和 FFmpeg 参数构建。
- 集成测试覆盖 Prisma 事务、JobDispatch 去重、BullMQ 重投、MinIO 分片上传、SSE 重放和 Repository。
- Worker 测试使用小型固定视频、无音轨视频、损坏容器、VFR 和静音 fixture。
- 参考引导测试覆盖无音轨、低置信度、权利未确认、提示词注入、文本照抄、真人声音请求、撤回和 lineage 违规。
- Playwright 黄金路径使用 Fake AI 与真实 FFmpeg，从上传到下载 MP4、PNG、SRT/ASS 和标题。
- H5 推广黄金路径验证 PromotionBrief 快照、Hook/CTA、玩法主张 evidence 和误导性内容拒绝矩阵。
- 故障注入覆盖 Worker 终止、重复 job、Redis 清空、API 重启、取消和局部重跑。
- 真实 OpenAI 冒烟测试默认关闭，只在提供显式凭证和预算限制时运行。
- UI 检查覆盖三种视口、双主题、键盘、axe 和所有异步状态。

选择 Fake AI 加真实媒体处理，是为了让 CI 稳定验证最复杂的编排和 FFmpeg 链路，同时把供应商波动隔离到独立冒烟测试。

### 13. V1 使用 Docker Compose 部署基线

本地与 V1 演示使用 Docker Compose 启动 Web、API、AI Worker、Media Worker、PostgreSQL、Redis 和 MinIO。应用镜像使用多阶段构建，Worker 以非 root 用户运行，Media Worker 固定 FFmpeg 与字体。

生产可以替换为托管 PostgreSQL、Redis 和对象存储，但应用接口与本地一致。V1 不要求 Kubernetes。数据库迁移由单独命令执行，不能由多个 API 实例竞争执行。

## Risks / Trade-offs

- **高光质量随游戏类型变化**：使用时间码帧、转写和标注样本评估，保留候选理由和人工预览。
- **AI 调用和 Variant 组合造成费用失控**：执行服务端硬上限、运行前计划、Provider 并发限制、原始用量记录和显式真实测试开关。
- **长视频耗尽 Worker 临时磁盘**：流式传输、任务独立目录、磁盘预算、成功失败统一清理及对象生命周期策略。
- **重复任务导致重复计费或重复资产**：输入哈希、数据库唯一约束、固定 job ID、条件状态更新和成功结果复用。
- **Redis 故障丢失任务**：JobDispatch、PipelineEvent 和 Reconciler 从 PostgreSQL 恢复。
- **Worker 崩溃留下永久 RUNNING**：阶段租约、心跳和超时 reconciliation。
- **TTS 时长与片段不匹配**：脚本字数预算、真实音频探测、有限压缩修订和明确失败状态。
- **SSE 断线漏状态**：持久化事件、Last-Event-ID 重放和 REST 快照校准。
- **模糊背景布局视觉冲击有限**：V1 优先保证 HUD 完整和确定性，后续再评估智能主体跟踪。
- **参考文本被直接复制**：生成阶段不接收完整参考转写，在 TTS 前执行确定性文本重合检查和一次原创化修订。
- **声音身份被模仿**：只映射抽象韵律到受控 TTS voice，禁止参考音频和 speaker embedding 进入 SpeechProvider。
- **参考媒体误入最终成片**：渲染器只接受 SOURCE_VIDEO lineage，Export 前执行独立 lineage 硬校验。
- **参考分析增加费用与时延**：双分支并行、StyleProfile 输入哈希缓存、开头必采加分层抽帧，并在外部调用前执行预算限制。
- **用户误解“原创性通过”含义**：UI 只展示产品风险检查结果，不表述为法律保证或绝对不侵权。
- **转化目标诱发夸大主张**：Brief 不接收自由玩法事实，生成事实只来自源 evidence，并通过确定性 claim-evidence-check 拒绝虚假奖励、收益、背书和紧迫性。
- **BullMQ 编排需要自建可靠投递层**：增加少量数据库模型和后台轮询，换取可恢复性；出现跨天审批或复杂补偿时再迁移 Temporal。
- **无应用级身份系统限制部署范围**：V1 仅允许受保护私有部署，公网 SaaS 必须先创建独立身份与权限 change。

## Migration Plan

该项目为 greenfield，无存量数据迁移。实施与发布顺序如下：

1. 建立 Monorepo、统一工具链、Docker Compose 和配置校验。
2. 建立 Prisma 数据模型、首个迁移、对象存储端口和健康检查。
3. 先实现 Fake AI 加真实 FFmpeg 的最小黄金路径，验证控制面与数据面。
4. 加入可靠投递、阶段状态机、重试、取消、租约和 reconciliation。
5. 实现真实 OpenAI Provider、提示词版本和用量记录。
6. 实现参考视频角色、StyleProfile、原创性检查和双分支汇合的垂直切片。
7. 按 `docs/ui-guidelines.md` 实现上传、参考画像、任务、详情和导出工作台。
8. 完成故障注入、安全加固、资源限制、日志脱敏和端到端验收。
9. 使用 `PIPELINE_V1_ENABLED` 控制 V1 入口，验收通过后在私有环境启用。

回滚时关闭 V1 入口并停止 Worker 消费，保留 PostgreSQL 和对象存储数据用于诊断。首批迁移保持可向前兼容；如需回退应用版本，先执行备份，不自动执行破坏性数据库回滚。未完成 JobDispatch 可在恢复版本后继续处理或由运维显式取消。

## Open Questions

- 生产默认的最大上传体积和最大视频时长需要在实现配置任务中最终确认。
- 默认高光数、默认目标时长和 `MAX_VARIANTS_PER_RUN` 的产品值需要通过首批样本基准确定；建议初始最大值为 8。
- 原始视频、中间 Asset 和最终 Export 的默认保留期限需要在远程部署前确认。
- 真实 OpenAI 冒烟测试是否作为 V1 发布门禁，取决于可用凭证与费用预算。
- 参考视频、临时转写和相似度指纹的生产默认保留期需要在部署前确认。
- 若 V1 需要从私有环境开放到公网，必须先确定反向代理认证方案或新增单工作区身份 capability。
