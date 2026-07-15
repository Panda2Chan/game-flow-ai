## Why

GameFlow AI 当前只有工程与设计规范，尚未具备可运行的产品链路。V1 需要建立一个可本地部署、可观察、可恢复的端到端工作流，让创作者能够从上传真实游戏录屏开始，最终得到可预览和下载的竖屏短视频产物。

## What Changes

- 建立 TypeScript Monorepo 工程基线，包含 Web、API、AI Worker、Media Worker 和共享包。
- 支持创建视频项目，并通过签名 URL 将 MP4、MOV 直传到 S3 兼容对象存储。
- 支持为项目可选上传一条借鉴视频，提取开头结构、叙事节奏、旁白表达、台词结构、平台文案和剪辑密度等抽象风格画像。
- 使用 FFprobe 校验媒体，提取代理视频、时间码关键帧和音轨，并通过音频转写与视觉模型识别高光区间。
- 按用户选择的目标时长、脚本风格和可选借鉴维度生成原创内容变体，包括脚本、配音、同步字幕、平台标题和 PNG 封面。
- 使用 FFmpeg 切片、混音、烧录字幕并输出 1080 x 1920、H.264、AAC MP4，同时执行机器可判定的媒体质检。
- 使用 PostgreSQL 持久化项目、资产、流水线和生成记录，使用 Redis 与 BullMQ 调度可恢复的异步任务。
- 提供 Dashboard、Upload、Task List、Task Detail、Export、Prompt Templates 和 Settings 页面，并通过 REST 与 SSE 展示真实任务状态。
- 提供本地 Docker Compose 环境、结构化日志、健康检查、失败重试、取消、清理策略和核心自动化测试。

### Goals

- 用户能够在一个工作流中完成“上传源视频 -> AI 分析 -> 内容生成 -> 视频渲染 -> 预览下载”。
- 用户可以上传借鉴视频并选择要借鉴的开头、节奏、旁白、台词、文案和画面表达维度，同时保证成片事实和素材仍来自源视频。
- 任意 Worker 重启后，已成功阶段不重复执行，失败阶段可重试，项目状态可从 PostgreSQL 恢复。
- V1 对真实 MP4、MOV 输入和 OpenAI API 调用可运行，同时允许测试环境使用确定性 Fake Provider。
- 所有 AI 调用、提示词版本、媒体参数、耗时和失败原因可追溯。

### Non-goals

- 不实现抖音、快手、小红书、B 站或视频号的自动发布。
- 不实现播放量、ROI、投放数据和 AI 自动复盘。
- 不实现组织、租户、RBAC、多账号矩阵或计费系统。
- 不实现一键生成 100 个版本、复杂 A/B 实验或 GPU 自托管模型。
- 不复制借鉴视频画面、原声、字幕、独特台词或标题，不克隆参考说话人的声音或身份。
- 不实现多条借鉴视频融合、逐镜头复刻或法律意义上的侵权判定。
- 不承诺任意游戏类型的高光识别达到无需人工预览即可发布的准确率。

### User Value

- 将多工具、多步骤的视频加工过程收敛到一个可追踪任务中。
- 将用户喜欢的借鉴视频转成可解释、可选择、可复现的风格约束，而不是要求用户手工描述创作方法。
- 失败时只重跑受影响阶段，减少等待时间、重复 AI 费用和重复渲染。
- 同一份成片可以配套多个平台标题和封面元数据，避免无意义的重复视频编码。

### Acceptance Criteria

- 在标准本地环境中，用户可以上传一段受支持的测试视频并获得至少一个通过质检的竖屏 MP4、PNG 封面、字幕和平台标题。
- 用户可选上传一条借鉴视频，查看结构化风格画像，确认借鉴维度，并得到通过原创性与 Asset lineage 检查的参考引导产物。
- Task Detail 能展示所有阶段的真实状态、日志摘要、生成产物和失败恢复入口。
- 输出视频可被 FFprobe 验证为 1080 x 1920、H.264、AAC，且不存在超出允许阈值的黑帧或静音异常。
- 自动化测试覆盖签名上传、媒体校验、动态任务扇出、幂等重试、取消、AI 结构化输出校验和最终导出。
- `.env.example`、Docker Compose 和 README 中的实际命令能够启动依赖并跑通确定性演示流程。

### Risks

- 高光分析质量依赖游戏类型、画面信息与源音频，必须通过标注样本评估并保留人工预览。
- 一个源视频会扇出多个 AI 和 FFmpeg 任务，必须限制视频时长、变体数量、并发、临时磁盘和项目预算。
- OpenAI 能力、速率限制和费用可能变化，模型 ID 必须配置化，Provider 必须可替换和可模拟。
- 大文件与不可信媒体会影响存储、CPU 和安全，必须直传对象存储并在隔离 Worker 中校验处理。
- 借鉴创作存在文本复制、参考素材误用和声音身份模仿风险，必须隔离原始参考内容、限制 TTS 为受控声音并在合成前执行原创性检查。

## Capabilities

### New Capabilities

- `media-ingestion`: 创建视频项目、签名直传、上传完成确认、媒体校验和资产登记。
- `highlight-analysis`: 提取时间码画面与音频转写，生成经过结构校验的高光候选区间。
- `content-variants`: 为高光片段生成脚本、配音、同步字幕、平台标题和封面内容变体。
- `video-rendering`: 切割片段、适配竖屏、混音、字幕合成、封面输出、成片质检和下载。
- `pipeline-operations`: 编排动态异步流水线，持久化状态，并支持进度、幂等、重试、取消和恢复。
- `creator-workbench`: 提供上传、任务管理、任务详情、结果预览和导出的响应式 Web 工作台。
- `prompt-configuration`: 管理版本化提示词和生成默认配置，并保证历史任务可复现。
- `reference-guided-creation`: 上传可选借鉴视频，提取结构化风格画像，并在原创性与非克隆约束下引导新内容生成。

### Modified Capabilities

无。当前主规格目录尚无业务 capability。

## Impact

- 新增 `apps/web`、`apps/api`、`apps/worker-ai`、`apps/worker-media` 和共享 packages。
- 新增 PostgreSQL Schema、Prisma migrations、Redis/BullMQ 队列、S3 兼容对象存储及 FFmpeg 运行环境。
- 新增 REST/OpenAPI 接口、SSE 进度通道、对象存储签名上传和下载流程。
- 新增 OpenAI Responses、Audio、Image Provider 适配层，AI 调用量和成本随视频时长与变体数量增长。
- 新增 ProjectAsset 角色、ReferenceStyleProfile、OriginalityAssessment、参考分析分支、借鉴维度选择和原创性重写阶段。
- 新增媒体临时文件、代理文件、中间资产和导出文件的存储占用与生命周期管理。
- 新增 Docker Compose、本地 Fake Provider、日志、健康检查、测试夹具和 CI 质量门禁。
