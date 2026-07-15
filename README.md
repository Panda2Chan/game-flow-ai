# GameFlow AI

GameFlow AI 是一个面向游戏内容创作者的 AI 视频生产工具。用户上传一段游戏录屏后，系统识别高光片段，并生成适合短视频平台发布的竖屏成片、脚本、配音、字幕、封面和标题。

> 当前状态：工程规范初始化阶段。应用代码、依赖和运行脚本尚未生成。

## MVP 范围

- 上传 MP4、MOV 游戏录屏
- 分析画面与音频，识别高光时间段
- 生成 15、30、45、60 秒候选片段
- 生成挑战、揭秘、教程、剧情、搞笑等脚本
- 生成 AI 配音和同步字幕
- 生成 PNG 封面和平台风格标题
- 导出 1080 x 1920、H.264、AAC MP4

第一版不包含自动发布、数据统计、多账号矩阵和 SaaS 权限系统。

## 处理流程

```text
上传源视频
  -> 媒体校验和 FFprobe 探测
  -> 抽帧、场景检测和音频提取
  -> 音频转写与 AI 高光分析
  -> 高光片段切割
  -> 脚本、配音、字幕、标题和封面生成
  -> FFmpeg 合成和自动质检
  -> 导出成片
```

## 技术架构

```text
                      REST + SSE
[Next.js Web] --------------------------> [NestJS API]
      |                                        |
      | 签名直传和下载                          | Prisma
      v                                        v
[S3 / MinIO] <-------------------------- [PostgreSQL]
      ^                                        |
      |                                  Redis / BullMQ
      |                                        |
      +--------------------+-------------------+
                           |
                  +--------+---------+
                  |                  |
             [AI Worker]       [Media Worker]
             OpenAI API        FFmpeg/FFprobe
```

系统采用模块化单体 API 和独立 Worker。PostgreSQL 是业务状态的唯一事实来源，Redis 只承担任务调度和短期状态。视频及中间产物保存在对象存储中，不进入数据库或 Redis。

## 技术栈

| 层级 | 选型 |
| --- | --- |
| Monorepo | TypeScript、pnpm workspace、Turborepo |
| Web | Next.js App Router、Tailwind CSS v4、shadcn/ui |
| Web 数据 | TanStack Query、React Hook Form、Zod |
| API | NestJS、REST、OpenAPI |
| 数据 | PostgreSQL、Prisma |
| 任务 | Redis、BullMQ |
| 媒体 | FFmpeg、FFprobe、S3 兼容对象存储 |
| AI | OpenAI Responses API、Audio API、Image API |
| 测试 | Jest、Testing Library、Supertest、Playwright |

OpenAI 模型 ID 必须通过环境配置注入，不能散落在业务代码中。通用模型不直接接收长视频，视频分析链路使用抽帧、时间码、音频转写和结构化输出。

## 计划目录

```text
apps/
├── web
├── api
├── worker-ai
└── worker-media
packages/
├── contracts
├── db
├── ai
├── media
└── config
docs/
└── ui-guidelines.md
openspec/
├── changes
└── specs
```

应用脚手架建立后，README 将补充实际目录、环境变量模板和可执行命令。

## 核心领域对象

- `Project`：一次源视频创作任务
- `Asset`：源视频、音轨、关键帧、封面、字幕和成片
- `PipelineRun`：一次完整流水线执行及配置快照
- `StageRun`：单阶段状态、重试、错误和耗时
- `Highlight`：高光起止时间、分数和理由
- `Clip`：从源视频切割出的候选片段
- `Variant`：时长、脚本、配音和画面组合
- `PlatformPackage`：面向单个平台的标题、封面和发布元数据
- `Generation`：模型、提示词版本、输入、输出和成本记录
- `Export`：编码配置、质检状态和最终产物

## 开发前提

后续应用开发预计需要：

- Node.js LTS 和 Corepack
- pnpm，版本由根目录 `packageManager` 字段锁定
- Docker 和 Docker Compose
- FFmpeg、FFprobe，或容器化 Media Worker
- PostgreSQL、Redis 和 S3 兼容对象存储
- OpenAI API 凭证

仓库目前没有 `package.json`、`.env.example` 或 Docker Compose 文件，因此暂时不存在可运行的 `pnpm dev` 命令。

## OpenSpec 工作流

OpenSpec 已在仓库中初始化，用于记录功能变更的 proposal、spec、design 和 tasks。

```bash
openspec list --json
```

Codex 对应工作流位于 `.codex/skills/openspec-*`。新功能应先创建 OpenSpec change，确认范围后实现，验证通过后归档。更多说明见 [openspec/README.md](openspec/README.md)。

## CodeGraph

CodeGraph 用于本地代码索引和影响分析。索引数据库属于机器本地缓存，整个 `.codegraph/` 目录已加入 Git 忽略。

首次克隆后执行：

```bash
codegraph init .
codegraph status .
```

代码变化后可执行：

```bash
codegraph sync .
```

## UI 开发规范

UI 统一使用 Tailwind CSS v4 和深度定制的 shadcn/ui。设计语言以清晰、克制、媒体优先为核心，不套用传统后台模板，也不使用默认 AI 紫色渐变或装饰性玻璃效果。

完整规范见 [docs/ui-guidelines.md](docs/ui-guidelines.md)。

## 质量要求

应用脚手架建立后，合并前至少需要通过：

- lint 和 TypeScript 类型检查
- 单元测试与 API 集成测试
- Playwright 核心工作流测试
- 浅色、深色和移动端视觉检查
- 无障碍检查，Critical 和 Serious 问题为零
- FFmpeg 输出格式、时长、音轨、黑帧和静音检查
- BullMQ 任务幂等、重试、取消和断点恢复测试

## 安全原则

- 浏览器通过短期签名 URL 直传和下载媒体
- 上传需校验扩展名、MIME、文件魔数和 FFprobe 结果
- FFmpeg 使用参数数组执行，禁止把用户输入拼接进 Shell
- Worker 使用非 root 用户、受限临时目录和资源上限
- 日志不得包含 API Key、完整签名 URL 或用户媒体内容
- 提示词中的转写和画面文字均按不可信输入处理

## 路线图

第二阶段计划支持 A/B 标题、A/B 封面、多配音、多脚本和批量版本生成。

第三阶段计划支持多平台自动发布、数据分析、ROI 统计和 AI 自动复盘。

## License

Private and proprietary. No license is granted for redistribution or commercial use.
