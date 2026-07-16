# GameFlow AI

GameFlow AI 是面向游戏内容创作者的视频生产工作台。用户上传源游戏录屏后，可选上传
一段有权使用的借鉴视频；系统只提取开头、节奏、旁白、台词结构、文案表达和抽象
视觉方向，并基于源视频事实生成原创脚本、配音、字幕、封面、平台标题和竖屏成片。

当前正在执行 OpenSpec `build-v1-end-to-end-workflow`。上传控制面、可靠投递、媒体预处理、
真实 OpenAI 适配、AI 内容阶段、原创性检查、视频合成核心和响应式上传工作台已经可运行；
本地最小黄金路径已经接通队列、任务详情和签名下载。完整的参考视频 StyleProfile 分支、
多变体、正式 Asset/Export 数据模型和完整可恢复 DAG 仍以 OpenSpec 未勾选任务为准。

## 核心边界

- 所有画面、事实和时间点只能来自源视频。
- 借鉴视频只产出 allowlist `StyleProfile`，原画面、原声、完整转写和 OCR 不进入生成或渲染。
- 未确认权利、权利已撤回、要求真人声纹或原创性检查失败时，在产生后续费用前阻断。
- PostgreSQL 是业务事实来源；Redis/BullMQ 只负责投递，MinIO 保存私有媒体对象。
- Fake AI 只用于自动化测试和本地确定性验证。Acceptance 和 Production 强制使用真实 OpenAI。

## 技术栈

- Monorepo：TypeScript、pnpm 10.26.2、Turborepo
- Web：Next.js 16 App Router、React 19、Tailwind CSS v4、Geist、Phosphor Icons
- API：NestJS 11、Zod、Prisma 6、PostgreSQL 17
- Worker：Redis 7、BullMQ 5、数据库租约和心跳
- 媒体：FFmpeg、FFprobe、MinIO/S3
- AI：OpenAI Responses、Transcription、Speech、Image API，模型 ID 全部由环境变量注入
- 测试：Jest、Testing Library、Supertest、Playwright、axe、真实 FFmpeg/MinIO/Redis/PostgreSQL

## 目录

```text
apps/
├── web                 # 创作者工作台
├── api                 # REST、上传、Pipeline、Prompt 控制面
├── worker-ai           # AI 内容阶段与成本审计
└── worker-media        # 媒体 Worker 运行入口
packages/
├── ai                  # Provider 端口、Fake 和 OpenAI 适配器
├── config              # Zod 环境配置
├── contracts           # 公共 DTO 与状态契约
├── db                  # Prisma、Repository、迁移与租约
├── media               # FFmpeg/FFprobe、预处理、合成与 QA
├── observability       # 上下文传播与日志脱敏
├── storage             # MinIO/S3 端口
└── worker-runtime      # 共享 WorkerRunner
infra/                  # Compose、镜像和媒体 smoke
openspec/               # 规格和正在执行的变更
```

## 本地启动

前提：Node `22.22.x`、pnpm `10.26.2`、Docker Desktop。宿主 FFmpeg 仅用于本地媒体
测试；带 libass 和中文字体的固定版本位于 Media Worker 镜像。

```bash
nvm use
corepack enable
corepack prepare pnpm@10.26.2 --activate
pnpm install --frozen-lockfile

cp .env.example .env
docker compose -f infra/compose.yaml up -d

set -a
source .env
set +a
pnpm --filter @gameflow/db db:migrate
pnpm dev
```

当前可本地验证的单源流程：

```text
上传源视频
  -> FFprobe 媒体校验
  -> Fake AI 或 OpenAI Responses 推广文案
  -> OpenAI TTS 或本地中文配音降级
  -> 按真实配音时长生成 SRT/ASS 和逐句 PNG 字幕
  -> FFmpeg 合成 Hook、字幕、CTA、配音和基础淡入淡出
  -> 生成 1080 x 1920 PNG 封面并执行组合完整性与媒体质检
  -> 私有 MinIO 对象和任务详情页短期签名下载
```

上传完成后，页面会跳转到 `/tasks/:projectId/:runId` 并自动轮询三个运行阶段。宿主
FFmpeg 不需要 `subtitles`、`ass` 或 `drawtext` 滤镜：Media Worker 使用 Sharp 和系统中文
字体预渲染透明 PNG，再通过 `overlay` 与 `fade` 合成。配音、字幕、Hook、CTA、封面或
媒体规格任一缺失时 StageRun 失败，不会输出无字幕的“成功”成片。

本地地址：

- Web：`http://127.0.0.1:3000`
- API liveness：`http://127.0.0.1:3001/health`
- MinIO API：`http://127.0.0.1:9000`
- MinIO Console：`http://127.0.0.1:9001`

`.env.example` 默认 `AI_PROVIDER=fake`，便于没有密钥时开发控制面。真实 AI 使用：

```bash
export AI_PROVIDER=openai
export OPENAI_API_KEY='your-key'
export OPENAI_BASE_URL='https://your-openai-compatible-endpoint/v1'
export OPENAI_MAX_COST_USD_PER_RUN=3
```

### 使用本地 ccSwitch

不需要把 Key 写入项目 `.env`。以下命令从 ccSwitch 当前 Codex Provider 读取 Key、Base URL
和 Responses 模型，仅注入启动的子进程：

```bash
pnpm dev:ccswitch
pnpm test:openai:ccswitch
```

脚本不会打印或持久化 Key，应用本身也不直接依赖 ccSwitch 数据库。当前本地 ccSwitch
Provider 已验证 Responses 结构化生成可用，但 Audio Speech 路由返回 HTML 而不是 MP3。
macOS 本地开发会在音频无法通过 FFprobe 时使用 `say` 生成中文 WAV，并在 Generation
元数据中记录 `speechProvider=macos-say` 与 `speechFallbackUsed=true`。Linux/容器不提供
该本地降级，Speech 不可用时明确失败；生产环境应配置真正支持 Audio Speech API 的端点。

`NODE_ENV=production` 时配置校验会拒绝 Fake Provider，并要求真实 Key 和受保护控制面。
容器部署时 `S3_ENDPOINT` 使用服务端内网地址，`S3_PUBLIC_ENDPOINT` 必须设置为浏览器可访问的
上传域名；本地 Compose 默认使用 `http://127.0.0.1:9000`。

## 容器环境

测试 profile 使用 Fake AI，但数据库、队列、对象存储和 FFmpeg 都是真实服务：

```bash
docker compose \
  -f infra/compose.yaml \
  -f infra/compose.test.yaml \
  --profile test up --build

docker compose \
  -f infra/compose.yaml \
  -f infra/compose.test.yaml \
  --profile media-smoke run --build --rm media-smoke
```

Acceptance profile 强制真实 OpenAI：

```bash
OPENAI_API_KEY='your-key' OPENAI_BASE_URL='https://your-endpoint/v1' docker compose \
  -f infra/compose.yaml \
  -f infra/compose.acceptance.yaml \
  --profile acceptance up --build
```

## 测试

```bash
pnpm format
pnpm lint
pnpm typecheck
pnpm build
pnpm test:unit
pnpm test:integration
pnpm test:e2e
```

真实边界集成测试使用独立测试数据库，并通过显式开关启用：

```bash
export TEST_DATABASE_URL='postgresql://gameflow:gameflow-local@localhost:5432/gameflow_upload_test'
export MINIO_TEST_ENABLED=true
export RUN_REDIS_INTEGRATION_TESTS=1
export RUN_RELIABLE_DISPATCH_INTEGRATION=1
export RUN_UPLOAD_PERSISTENCE_INTEGRATION=1
export RUN_PIPELINE_INTEGRATION=1
pnpm test:integration
```

真实 OpenAI smoke 默认跳过，只有同时提供 Key、模型和显式开关时才运行：

```bash
OPENAI_SMOKE_ENABLED=true pnpm --filter @gameflow/ai test:integration
```

CI 固定 `AI_PROVIDER=fake` 且不注入 OpenAI Key，因此不会访问外部 AI 服务。

## 上传与借鉴流程

1. `POST /v1/projects` 幂等创建项目。
2. `POST /v1/projects/:id/uploads` 分别创建 `SOURCE_VIDEO` 和可选 `REFERENCE_VIDEO` 会话。
3. 浏览器通过签名 URL 直接上传分片，API 不代理媒体字节。
4. API 通过对象 HEAD、声明大小和完成指纹登记 Asset。
5. 参考素材确认 `OWNED/LICENSED/PUBLIC_DOMAIN/OTHER_AUTHORIZED` 后才能分析。
6. `POST /v1/projects/:id/runs` 冻结配置并事务性创建首个 StageRun 和 JobDispatch。
7. `GET /v1/projects/:projectId/runs/:runId` 返回阶段快照、推广文案和合格成片的短期下载地址。

## 恢复与清理

- Redis 暂时失败：可靠 Dispatcher 从 PostgreSQL `JobDispatch` 使用同一逻辑 ID 补投。
- API 重启：数据库驱动的 Coordinator 会幂等补建最小黄金路径的下游阶段。
- Worker 终止：租约过期后其他 Worker 可接管；旧 Worker 的完成提交会被条件更新拒绝。
- 上传取消：API 中止未完成 multipart；已完成 Asset 不会被误删。
- 临时媒体：每个任务使用独立目录并在 `finally` 清理；容器使用受限 tmpfs。

停止本地服务但保留数据：

```bash
docker compose -f infra/compose.yaml down
```

`docker compose ... down -v` 会永久删除本地 PostgreSQL、Redis 和 MinIO volume，执行前应确认
数据不再需要。

## OpenSpec 与 CodeGraph

```bash
openspec validate build-v1-end-to-end-workflow --strict
openspec instructions apply --change build-v1-end-to-end-workflow --json

codegraph status .
codegraph sync .
```

`.codegraph/` 是本机索引缓存，已加入 Git 忽略。

## License

Private and proprietary. No license is granted for redistribution or commercial use.
