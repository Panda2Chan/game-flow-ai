## 1. 工程与测试基线

- [x] 1.1 创建根 `package.json`、`pnpm-workspace.yaml`、`turbo.json`、`.nvmrc` 和锁文件，统一 `dev`、`build`、`lint`、`typecheck`、`test` 命令；验证全新 clone 可执行 `pnpm install --frozen-lockfile`。
- [x] 1.2 创建 `apps/web`、`apps/api`、`apps/worker-ai`、`apps/worker-media` 目录和最小启动入口；验证四个应用可独立构建和启动。
- [x] 1.3 创建 `packages/contracts`、`packages/db`、`packages/ai`、`packages/media`、`packages/config` 并配置 workspace 引用；验证应用只能通过公开 export 使用共享包。
- [x] 1.4 配置统一 TypeScript、ESLint、格式化和依赖边界规则；先加入会失败的非法跨层引用 fixture，再实现规则使 `pnpm lint` 和 `pnpm typecheck` 通过。
- [x] 1.5 配置 Jest、Testing Library、Supertest 和 Playwright；为每层建立一个通过公开接口验证行为的 tracer test，并验证 `pnpm test`、`pnpm test:integration`、`pnpm test:e2e` 可执行。
- [x] 1.6 编写测试约定，明确每次变更按 RED、GREEN、REFACTOR 垂直循环推进，只在 OpenAI、时间、随机数等系统边界使用 Fake；验证示例测试不依赖私有方法或内部调用次数。
- [x] 1.7 创建 `.env.example` 和 Zod 环境配置，覆盖数据库、Redis、对象存储、Provider、模型、源/参考上传、变体、原创性阈值、重试和保留期；先写缺失及越界配置测试，再实现启动时校验。
- [x] 1.8 创建 CI 基线运行安装、lint、typecheck、单元和集成测试；验证不提供 OpenAI Key 时 CI 不访问外部 AI 服务。

## 2. 本地依赖、契约与数据模型

- [x] 2.1 创建 Docker Compose 的 PostgreSQL、Redis、MinIO 和桶初始化服务；验证从空 volume 启动后所有依赖健康且桶保持私有。
- [x] 2.2 在 `packages/contracts` 先定义 Project、Upload、Pipeline、Stage、Asset、Highlight、Variant、Export 状态与错误的行为测试，再实现 Zod DTO 和 TypeScript 类型。
- [x] 2.3 创建 Project、UploadSession、Asset、ProjectAsset 的 Prisma model、索引和首个迁移；通过 API/Repository 公共接口验证创建、读取、幂等、对象引用及每个 Project 唯一 SOURCE_VIDEO/REFERENCE_VIDEO 角色。
- [x] 2.4 创建 PipelineRun、StageRun、JobDispatch、PipelineEvent 的 Prisma model 和唯一约束；验证非法状态、重复幂等键和重复投递记录被拒绝。
- [x] 2.5 创建 Highlight、Clip、Variant、PlatformPackage、Generation、Export 的 Prisma model；验证时间范围、来源关系和每个 Variant 的独立状态可持久化。
- [x] 2.6 创建 PromptTemplate、PromptVersion 与活动版本关系；验证更新提示词只能创建新版本且历史 Generation 仍可读取旧版本。
- [x] 2.7 建立 Repository 公共接口和真实 PostgreSQL 集成测试；验证内部 Prisma model 重命名不影响通过应用接口表达的行为测试。
- [x] 2.8 增加数据库迁移、种子和测试库重置命令；验证空库迁移、重复 seed 和测试隔离均可重复执行。
- [x] 2.9 创建 ReferenceStyleProfile、ReferenceStyleEvidence、OriginalityAssessment 和权利确认字段；验证画像不可变、确认版本可审计、参考内容字段受限且 assessment 可关联 Variant。
- [x] 2.10 增加严格版本化 PromotionBrief，覆盖 H5 游戏名称、目标人群、目标平台和打开游戏目标；验证 Project API、JSON 持久化、PipelineRun 快照与输入哈希一致，且拒绝未知奖励或效果字段。

## 3. 对象存储与媒体接入

- [x] 3.1 为 StoragePort 编写签名上传、签名下载、HEAD、流读取、删除的合同测试，再实现 MinIO/S3 适配器。
- [x] 3.2 实现 `POST /v1/projects` 与 Project 查询接口；先用 Supertest 描述创建、列表、详情和非法配置行为，再写最小实现。
- [x] 3.3 实现带 `SOURCE_VIDEO` 或 `REFERENCE_VIDEO` 角色的上传会话与分片签名接口，确保 API 不代理媒体字节；验证过期签名、超限文件、同角色冲突和服务端安全对象键。
- [x] 3.4 实现上传完成确认和源 Asset 登记；通过重复确认、冲突确认和对象缺失集成测试验证幂等行为。
- [x] 3.5 实现上传取消和未完成分片清理；验证取消后不启动媒体阶段且 Project 可以重新上传。
- [x] 3.6 建立 Media Worker 的 FFprobe 校验阶段，先准备正常、损坏、伪 MIME、无视频流、无音轨、超限 fixture，再实现扩展名、MIME、文件魔数和媒体探测校验。
- [x] 3.7 验证媒体校验只通过参数数组执行 FFprobe，保存时长、尺寸、帧率、编码、流和工具版本；加入路径遍历与 Shell 字符 fixture 证明不会执行用户输入。
- [x] 3.8 实现参考视频上传、`OWNED/LICENSED/PUBLIC_DOMAIN/OTHER_AUTHORIZED` 权利确认和撤回接口；验证未确认不分析、不产生 AI 费用，重复确认幂等且 V1 不接受第三方 URL。

## 4. 可恢复流水线编排

- [x] 4.1 先通过 PipelineService 公共接口测试 StageRun 合法状态转换、失败阻断、跳过和聚合状态，再实现状态机。
- [x] 4.2 实现 PipelineRun 配置快照和初始 `probe-and-validate` 规划；验证相同启动请求不会创建重复运行。
- [x] 4.3 实现事务性 JobDispatch 写入与 Dispatcher 入队，业务逻辑 job ID 使用 `stageRunId:attempt`，BullMQ 传输 ID 使用其确定性无冒号编码；验证数据库提交后 Redis 暂时失败仍可用相同 ID 补投。
- [x] 4.4 实现共享 WorkerRunner 的条件领取、租约、心跳、取消检查和完成事务；用两个并发 Worker 验证只有一个能提交有效结果。
- [x] 4.5 实现输入哈希，覆盖上游 checksum、stage version、PromptVersion、模型、运行参数、可选 StyleProfileVersion、借鉴维度和原创性规则版本；验证相同输入复用结果，任一输入变化都会产生新执行。
- [ ] 4.6 实现源视频 `preprocess -> analyze-highlights` 与可选参考视频 `preprocess-reference -> extract-style-profile` 的并行分支和汇合点；验证高光不依赖参考事实且合成只在 Clip、Voice、Subtitle 依赖成功后解锁。
- [x] 4.7 实现错误分类、有限指数退避和尝试上限；验证限流可重试、损坏媒体不重试、Schema 持续失败最终停止。
- [ ] 4.8 实现 PipelineRun 取消和协作式 Worker 停止；验证不再规划新阶段、未开始任务取消、成功 Asset 保留且临时文件被清理。
- [ ] 4.9 实现失败 StageRun 局部重跑与下游失效；验证重跑配音会复用脚本和高光，只重建字幕、合成与导出。
- [ ] 4.10 实现 Reconciler 修复未投递、未规划下游、缺失 job 和失去租约的阶段；通过 Redis 清空、Worker 终止和 API 重启故障注入测试验证恢复。
- [ ] 4.11 实现持久化 PipelineEvent 和 SSE `Last-Event-ID` 重放；验证断线重连不漏状态、不重复结果且只发布真实离散进度。
- [ ] 4.12 实现 `PARTIALLY_SUCCEEDED` 聚合；验证一个 Variant 失败不会阻止成功 Variant 预览下载，并允许单独重跑失败分支。
- [ ] 4.13 实现参考引导模式的强依赖与失效规则；验证 StyleProfile 失败不会静默降级，更换参考仅使汇合点及下游失效，标准模式不创建参考阶段。

## 5. 媒体预处理

- [x] 5.1 在 `packages/media` 为无 Shell 进程运行器编写超时、取消、退出码和清理测试，再实现 FFmpeg/FFprobe 参数数组执行。
- [x] 5.2 实现任务独立临时目录、磁盘预算和 finally 清理；通过强制超时、写入失败和进程终止验证无僵尸进程及大文件残留。
- [x] 5.3 实现代理视频和音频提取阶段；使用真实 FFprobe 验证 Asset checksum、来源、时长、流和重复执行复用。
- [x] 5.4 实现场景变化帧、周期抽帧和统一毫秒时间码；验证关键帧可追溯到源时间轴且抽帧数量受配置上限约束。
- [x] 5.5 实现 VFR、无音轨、极短视频和边界时间码规范化；先写对应 fixture 行为测试，再实现不越界的确定性结果。
- [x] 5.6 建立可公开提交的小型媒体 fixture 集，包括正常横屏、竖屏、无音轨、损坏容器和静音样本；验证 fixture 许可证、大小和 checksum 固定。
- [x] 5.7 实现参考视频开头必采、场景点采样、均匀补充、音频节奏分析和独立临时前缀；验证采样受预算限制且参考帧、音轨、转写不会进入渲染输入。

## 6. AI Provider 与提示词配置

- [x] 6.1 在 `packages/ai` 定义转写、高光、参考风格、脚本、配音、字幕对齐、标题和封面背景端口及结构化 Schema；通过 Provider 合同测试锁定公共行为。
- [x] 6.2 实现确定性 Fake Provider，返回固定高光、StyleProfile、脚本、可解码配音 fixture、字幕、五平台标题和封面背景；验证无网络和无 OpenAI Key 的完整调用。
- [x] 6.3 实现提示词种子、变量验证、新版本、激活、回滚和测试接口，包含参考风格提取与原创化修订提示词；先通过公共 API 测试历史不可变与字段级错误，再实现 UI 所需契约。
- [x] 6.4 实现 OpenAI 转写适配器和长音频分段合并；使用录制响应验证重叠去重、单调时间轴、超时与限流错误映射。
- [x] 6.5 实现 OpenAI Responses 高光适配器，输入时间码帧、转写和媒体摘要；验证 Schema 拒绝、越界候选、有限结构修复和 PromptVersion 记录。
- [x] 6.6 实现 OpenAI 脚本、TTS、标题和可选图片背景适配器；验证模型 ID 配置化、响应格式、用量记录和错误分类。
- [x] 6.7 实现 Generation 审计和成本护栏，记录原始计量单位并限制帧数、音频量、调用并发和重试；验证缺少价格配置时成本为未知而非伪造值。
- [x] 6.8 加固源/参考转写、OCR、文件名和画面文字的不可信输入边界；使用提示词注入 fixture 验证系统约束和结构校验不会被覆盖。
- [x] 6.9 定义 allowlist StyleProfile Schema 并实现 ReferenceStyleAnalysisProvider；验证只接受开头、节奏、旁白韵律、结构和视觉抽象字段，拒绝完整台词、人物身份、声纹、Logo、水印和音乐指纹。
- [x] 6.10 实现参考生成输入隔离器；通过合同测试证明 Script、Title、Speech、Cover、Render 只能读取 StyleProfile 与源 evidence，不能读取参考原始帧、音频、完整转写或 OCR。

## 7. 高光、脚本与内容变体

- [x] 7.1 实现转写 StageRun 和无音轨跳过行为；验证长音频分段、时间轴合并和跳过后仍进入视觉分析。
- [x] 7.2 实现高光 StageRun 与候选规范化；验证评分排序、越界拒绝、重叠合并、数量上限和“未发现高光”结果。
- [x] 7.3 实现目标时长与高光窗口的 Variant 规划；验证 15、30、45、60 秒边界、短源视频降级和超过上限时明确拒绝。
- [x] 7.4 实现脚本 StageRun 与朗读时长预算；验证五种脚本风格、有限压缩修订和单 Variant 失败隔离。
- [x] 7.5 实现配音 StageRun 并用 FFprobe 记录真实音频；验证瞬时重试后只有一个活动 Voice Asset。
- [x] 7.6 实现字幕对齐 StageRun，输出 SRT 和 ASS；验证片段时间单调、无重叠、文本非空且不超出最终配音时长。
- [x] 7.7 实现五个平台标题 StageRun 和 PlatformPackage；验证每个平台长度规则、Schema 以及同一视频不重复渲染。
- [ ] 7.8 实现封面背景选择和确定性中文标题排版；验证 PNG 尺寸、色彩空间、安全区、长标题换行及无图片 Provider 降级。
- [x] 7.9 实现 `build-reference-guided-plan`，将源 Highlight/evidence 与用户确认的 StyleProfile 维度组合为脚本和文案约束；验证开头、节奏、台词结构和文案借鉴不迁移参考事实。
- [x] 7.10 实现版本化 OriginalityAssessment，执行 NFKC、连续片段、中文 n-gram、最长公共子串、整句和白名单检查；验证首次超限只重写一次，仍超限时在 TTS 前阻断 Variant。
- [x] 7.11 实现 VoiceStylePresetResolver，将语速、能量、停顿、重音和情绪映射到受控 voice catalog；验证 SpeechProvider 无法接收参考音频、speaker embedding 或真人身份。
- [ ] 7.12 实现 H5 推广时刻排序、`HOOK -> BUILD -> PAYOFF -> CTA` 转化叙事和 ClaimEvidence 检查；验证玩法、奖励、难度和结果主张均引用源 evidence，误导性表达在 TTS 前阻断。
- [x] 7.13 将真实 TTS 接入当前 V1 垂直链路，持久化 Voice 与 Subtitle 对象并使用 FFprobe 实际时长重新对齐字幕；验证 StageRun JSON 不包含媒体二进制且 TTS 失败不会回退为源视频原声。

## 8. 视频合成、质检与导出

- [x] 8.1 实现不越界 Clip 窗口和真实 FFmpeg 切割；验证靠近开头、结尾、完全重复窗口和实际时长记录。
- [x] 8.2 实现横屏模糊背景填充与竖屏安全缩放；使用像素和 FFprobe 断言验证 1080 x 1920、无拉伸且主要画面完整。
- [x] 8.3 实现原声降噪量、配音混合、响度控制和 ASS 字幕烧录；验证有原声、无音轨和长字幕场景均产生有效 AAC 音轨与安全区字幕。
- [x] 8.4 实现 H.264、AAC、yuv420p、faststart 编码预设；验证 FFmpeg 参数固定、工具版本记录和同配置语义一致。
- [x] 8.5 实现自动质检，覆盖可解码、尺寸、编码、时长、音轨、像素格式、黑帧、静音和字幕范围；先准备失败 fixture，再阻止不合格 Export 下载。
- [ ] 8.6 实现 Export 与短期签名下载接口；验证只有通过质检且属于目标 Project 的 MP4、PNG、SRT、ASS 可下载。
- [ ] 8.7 实现部分失败后的合成或质检单阶段重跑；验证不重复脚本、配音和已成功媒体处理。
- [ ] 8.8 实现 Export Asset lineage 硬校验；验证 Clip、Voice、Subtitle、Cover 和 MP4 只能派生自源视频及批准资产，任何 REFERENCE_VIDEO 衍生物都会阻断下载。
- [x] 8.9 实现不依赖 FFmpeg 文本滤镜的 Hook、逐句字幕与 CTA 透明 PNG 图层，并通过 `overlay` 与 `fade` 合成基础动效；验证宿主缺少 `ass/subtitles/drawtext` 时仍有可见文字，图层失败时 StageRun 失败。
- [x] 8.10 将确定性中文封面接入当前 V1 垂直链路并上传 1080 x 1920 PNG；验证长标题换行、安全区、色彩空间和源帧降级。
- [x] 8.11 将 Voice、字幕、Hook、CTA、封面和媒体质检设为 `downloadEligible` 的联合成功门槛；验证任一缺失时运行不会被标记为推广成片成功。

## 9. 创作者工作台

- [ ] 9.1 按 `docs/ui-guidelines.md` 创建 Tailwind CSS v4、定制 shadcn/ui、Geist、Phosphor 图标、语义令牌和浅深主题；验证主题对比度和组件不保留默认视觉。
- [x] 9.2 实现响应式应用壳、单行桌面导航和移动端导航；使用 Playwright 验证 375 x 812、768 x 1024、1440 x 900 无溢出遮挡。
- [ ] 9.3 实现 Dashboard 与 Task List 的空、加载、错误、取消、部分成功和成功状态；验证搜索、状态过滤、排序和稳定行高。
- [ ] 9.4 实现 Upload 页面的必需源视频与可选借鉴视频直传区域；验证角色区分、服务端限制、真实字节进度、权利确认、取消、刷新恢复和键盘路径。
- [ ] 9.5 实现 Task Detail 的视频预览、阶段视图、高光和 Variant 面板；验证 REST 快照、SSE 更新、断线恢复、取消和失败阶段重跑。
- [ ] 9.6 实现脚本、配音、字幕、封面和平台标题的完整异步状态；验证 Skeleton 尺寸接近最终内容且错误包含恢复动作。
- [ ] 9.7 实现 Export 页面，展示质检、规格、封面、字幕、平台标题和下载；验证未通过质检时禁用下载并保持预览尺寸稳定。
- [ ] 9.8 实现 Prompt Templates 与 Settings 最小闭环；验证提示词版本、变量错误、预览、回滚和运行配置快照不被历史修改影响。
- [x] 9.9 完成键盘、焦点、Tooltip、`aria-label`、reduced motion 和表单语义；验证 axe 无 Critical 或 Serious 问题。
- [x] 9.10 执行 UI 文案与设计预检，清除营销空话、AI 紫色、卡片嵌套、伪进度、按钮换行和非语义装饰；保存三视口双主题截图作为验证产物。
- [ ] 9.11 实现 StyleProfile 摘要、置信度、证据时间段、借鉴维度选择、已支持/不支持特征和 OriginalityAssessment 界面；验证失败时提供重试、替换或显式标准模式且不使用“完全复刻”表述。
- [ ] 9.12 实现 PromotionBrief、推广叙事和达人任务交付检查界面；验证用户可确认 H5 游戏、受众、目标平台、Hook、CTA 和主张 evidence，且页面不展示转化率保证。
- [x] 9.13 在当前 Task Detail 展示封面、旁白、字幕、组合完整性和质检摘要；验证缺失必需推广要素时显示失败原因与恢复动作而不是“生成成功”。

## 10. 可观测性、安全与生命周期

- [ ] 10.1 实现结构化日志与 `requestId/projectId/runId/stageRunId/jobId` 传播；通过一次注入失败验证可从 Export 追溯到具体 Worker 阶段。
- [x] 10.2 实现日志脱敏，覆盖 API Key、访问密钥、签名 query、媒体内容和完整不可信 AI 输入；验证自动 secret-pattern 测试无泄露。
- [x] 10.3 实现 API、AI Worker、Media Worker 的 liveness 与 readiness；验证依赖、模型配置或 FFmpeg 缺失时 readiness 失败但不泄露秘密。
- [ ] 10.4 加固 CORS、请求大小、速率、对象键、私有桶、非 root Worker、临时目录和资源上限；通过路径穿越、命令注入和超限请求测试。
- [ ] 10.5 实现源/参考 Asset 保留期、失败临时文件清理和可重入过期扫描；验证引用中的共享 Asset 不会被误删且部分删除失败可恢复。
- [ ] 10.6 为远程部署增加私有网络或反向代理认证检查，禁止匿名公网暴露控制面；验证缺少保护配置时生产 readiness 失败。
- [ ] 10.7 实现参考素材短 TTL、授权撤回和内容最小化清理；验证完整转写/OCR/帧按期删除，只保留不可逆指纹及非内容审计元数据，撤回后不能启动新运行。

## 11. 容器、CI 与运行文档

- [x] 11.1 为 Web、API、AI Worker、Media Worker 创建可复现多阶段镜像；验证运行镜像不含开发依赖且 Worker 使用非 root 用户。
- [x] 11.2 固定 Media Worker 的 FFmpeg、FFprobe 和中文字体版本；验证容器内切割、字幕和封面中文渲染 smoke test。
- [x] 11.3 创建 test 与 acceptance Compose profile：test 使用 Fake AI，acceptance 和 production 必须显式配置真实 OpenAI；验证一条命令从空 volume 启动测试验收环境，并拒绝生产环境回退到 Fake。
- [ ] 11.4 更新 README，记录实际安装、环境变量、迁移、MinIO、启动、测试、真实 Provider、恢复和清理命令；由干净 clone 按文档完成验收。
- [x] 11.5 完善 CI，缓存依赖并运行 lint、typecheck、单元、集成、Fake AI E2E、axe 和媒体质检；验证所有命令设置合理超时且失败能输出诊断产物。

## 12. 端到端与故障恢复验收

- [ ] 12.1 先编写失败的 Playwright 黄金路径，再使用 Fake AI 和真实 FFmpeg 实现“上传 -> 分析 -> 高光 -> 脚本 -> 配音 -> 字幕 -> 封面 -> 标题 -> 合成 -> 质检 -> 下载”通过。
- [ ] 12.2 对下载产物执行 FFprobe、PNG 和 SRT/ASS 断言；验证 MP4 为 1080 x 1920、H.264、AAC、yuv420p、可解码且标题包含五个平台结果。
- [ ] 12.3 在 preprocess、OpenAI、compose 阶段分别终止 Worker，并模拟重复 job、Redis 清空和 API 重启；验证无重复计费、无重复 Asset、无永久 RUNNING。
- [ ] 12.4 验证用户取消、失败阶段重跑和部分成功；确认成功 Variant 可下载，失败 Variant 可恢复，上游成功阶段不重复执行。
- [ ] 12.5 在显式提供 OpenAI Key 和预算上限时执行一条真实 Provider 冒烟测试；保存脱敏运行报告和 Generation 元数据，不提交媒体、密钥或完整提示词输入。
- [ ] 12.6 运行最终质量门禁：安装、构建、lint、typecheck、单元、集成、E2E、三视口、双主题、键盘、axe、reduced motion 和媒体质检全部通过。
- [ ] 12.7 完成非开发者演示验收，确认从上传到下载可独立操作，任一失败均有原因和恢复动作，并在通过后启用 `PIPELINE_V1_ENABLED`。
- [ ] 12.8 增加“源视频 + 借鉴视频 -> StyleProfile -> 用户确认维度 -> 原创生成 -> OriginalityAssessment -> 导出”Fake AI E2E；验证最终画面与音频 lineage 不含参考 Asset。
- [ ] 12.9 增加权利未确认、无音轨、低置信度、提示词注入、照抄台词、请求真人声音、原创化失败和授权撤回矩阵测试；验证每种场景明确拒绝或可解释降级。
- [ ] 12.10 增加 H5 达人推广黄金路径和误导性内容矩阵；验证 PromotionBrief 冻结、前 3 秒 Hook、玩法/挑战/回报/CTA 结构、目标平台推广包以及虚假奖励、收益、榜单、人数、紧迫性和背书拒绝行为。
