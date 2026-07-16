'use client';

import {
  CheckCircleIcon,
  FilmSlateIcon,
  ShieldCheckIcon,
  SparkleIcon,
  UploadSimpleIcon,
  XCircleIcon,
} from '@phosphor-icons/react';
import Link from 'next/link';
import { useRef, useState } from 'react';

import {
  createProjectAndUpload,
  type TargetPlatform,
  type UploadProgress,
  type UploadWorkflowInput,
  type UploadWorkflowResult,
} from '@/lib/upload-workflow';

function FileField({
  accept,
  description,
  icon,
  id,
  label,
  onChange,
  required,
}: {
  accept: string;
  description: string;
  icon: React.ReactNode;
  id: string;
  label: string;
  onChange: (file: File | null) => void;
  required?: boolean;
}) {
  const [fileName, setFileName] = useState<string | null>(null);

  return (
    <div className="rounded-lg border border-border bg-surface p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-md bg-surface-muted text-foreground">
          {icon}
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{label}</p>
          <p className="mt-1 text-sm leading-5 text-foreground-muted">{description}</p>
        </div>
      </div>

      <label
        className="mt-5 flex min-h-28 cursor-pointer flex-col items-center justify-center rounded-md border border-dashed border-border-strong bg-surface-muted px-4 py-5 text-center transition-colors hover:border-accent"
        htmlFor={id}
      >
        <UploadSimpleIcon aria-hidden="true" className="text-accent" size={22} />
        <span className="mt-2 text-sm font-medium">{fileName ?? '选择本地视频文件'}</span>
        <span className="mt-1 text-xs text-foreground-muted">MP4 或 MOV，具体限制由服务端返回</span>
      </label>
      <input
        accept={accept}
        aria-label={label}
        className="sr-only"
        id={id}
        onChange={(event) => {
          const file = event.target.files?.[0] ?? null;
          setFileName(file?.name ?? null);
          onChange(file);
        }}
        required={required}
        type="file"
      />
    </div>
  );
}

type UploadWorkflow = typeof createProjectAndUpload;

const scriptStyles: Array<{
  value: UploadWorkflowInput['project']['scriptStyle'];
  label: string;
}> = [
  { value: 'ENERGETIC', label: '高能解说' },
  { value: 'TACTICAL', label: '战术复盘' },
  { value: 'HUMOROUS', label: '轻松幽默' },
  { value: 'STORYTELLING', label: '叙事推进' },
  { value: 'CONCISE', label: '简洁直接' },
];

const targetPlatforms: Array<{ value: TargetPlatform; label: string }> = [
  { value: 'DOUYIN', label: '抖音' },
  { value: 'KUAISHOU', label: '快手' },
  { value: 'BILIBILI', label: '哔哩哔哩' },
  { value: 'XIAOHONGSHU', label: '小红书' },
  { value: 'WECHAT_CHANNELS', label: '微信视频号' },
];

function ProgressRow({ label, progress }: { label: string; progress: UploadProgress | undefined }) {
  const percent = progress
    ? Math.min(100, Math.round((progress.uploadedBytes / progress.totalBytes) * 100))
    : 0;

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3 text-xs">
        <span className="font-medium text-foreground">{label}</span>
        <span className="tabular-nums text-foreground-muted">{percent}%</span>
      </div>
      <div
        aria-label={`${label}上传进度`}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={percent}
        className="h-1.5 overflow-hidden rounded-full bg-surface-muted"
        role="progressbar"
      >
        <div className="h-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function UploadForm({
  runWorkflow = createProjectAndUpload,
}: {
  runWorkflow?: UploadWorkflow;
}) {
  const [projectName, setProjectName] = useState('');
  const [gameName, setGameName] = useState('');
  const [targetAudience, setTargetAudience] = useState('');
  const [selectedPlatforms, setSelectedPlatforms] = useState<TargetPlatform[]>([]);
  const [targetDuration, setTargetDuration] = useState(30);
  const [scriptStyle, setScriptStyle] =
    useState<UploadWorkflowInput['project']['scriptStyle']>('ENERGETIC');
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [referenceFile, setReferenceFile] = useState<File | null>(null);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);
  const [rightsBasis, setRightsBasis] =
    useState<NonNullable<UploadWorkflowInput['referenceRightsBasis']>>('OWNED');
  const [status, setStatus] = useState<
    'IDLE' | 'UPLOADING' | 'CANCELLING' | 'CANCELLED' | 'FAILED' | 'SUCCEEDED'
  >('IDLE');
  const [progress, setProgress] = useState<Partial<Record<UploadProgress['role'], UploadProgress>>>(
    {},
  );
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<UploadWorkflowResult | null>(null);
  const abortController = useRef<AbortController | null>(null);
  const canContinue =
    projectName.trim().length > 0 &&
    gameName.trim().length > 0 &&
    targetAudience.trim().length > 0 &&
    selectedPlatforms.length > 0 &&
    sourceFile !== null &&
    (referenceFile === null || rightsConfirmed) &&
    status !== 'UPLOADING' &&
    status !== 'CANCELLING';

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canContinue || sourceFile === null) return;

    const controller = new AbortController();
    abortController.current = controller;
    setStatus('UPLOADING');
    setErrorMessage(null);
    setResult(null);
    setProgress({});

    try {
      const uploadInput: UploadWorkflowInput = {
        ...(referenceFile ? { reference: referenceFile, referenceRightsBasis: rightsBasis } : {}),
        project: {
          name: projectName.trim(),
          targetDurationsSeconds: [targetDuration],
          scriptStyle,
          maxVariants: 1,
          promotionBrief: {
            schemaVersion: '1',
            gameName: gameName.trim(),
            gameCategory: 'H5_MINI_GAME',
            conversionObjective: 'OPEN_H5_GAME',
            targetAudience: targetAudience.trim(),
            targetPlatforms: selectedPlatforms,
          },
        },
        source: sourceFile,
      };
      const uploadResult = await runWorkflow(uploadInput, {
        signal: controller.signal,
        onProgress: (nextProgress) =>
          setProgress((current) => ({ ...current, [nextProgress.role]: nextProgress })),
      });
      setResult(uploadResult);
      setStatus('SUCCEEDED');
    } catch (error) {
      if (controller.signal.aborted) {
        setStatus('CANCELLED');
      } else {
        setStatus('FAILED');
        setErrorMessage(error instanceof Error ? error.message : '上传失败，请重试。');
      }
    } finally {
      abortController.current = null;
    }
  }

  function cancel() {
    setStatus('CANCELLING');
    abortController.current?.abort();
  }

  return (
    <form aria-label="视频上传表单" className="grid gap-6" onSubmit={submit}>
      <fieldset
        className="grid gap-4 border-b border-border pb-6 md:grid-cols-[minmax(0,1fr)_180px_220px]"
        disabled={status === 'UPLOADING' || status === 'CANCELLING'}
      >
        <legend className="sr-only">项目配置</legend>
        <label className="grid gap-1.5 text-sm font-medium">
          项目名称
          <input
            autoComplete="off"
            className="h-10 min-w-0 rounded-md border border-border bg-surface px-3 font-normal outline-none placeholder:text-foreground-muted focus:border-accent"
            maxLength={80}
            onChange={(event) => setProjectName(event.target.value)}
            placeholder="例如：赛季高光集锦"
            required
            value={projectName}
          />
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          目标时长
          <select
            className="h-10 rounded-md border border-border bg-surface px-3 font-normal outline-none focus:border-accent"
            onChange={(event) => setTargetDuration(Number(event.target.value))}
            value={targetDuration}
          >
            {[15, 30, 45, 60].map((seconds) => (
              <option key={seconds} value={seconds}>
                {seconds} 秒
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1.5 text-sm font-medium">
          文案风格
          <select
            className="h-10 rounded-md border border-border bg-surface px-3 font-normal outline-none focus:border-accent"
            onChange={(event) =>
              setScriptStyle(event.target.value as UploadWorkflowInput['project']['scriptStyle'])
            }
            value={scriptStyle}
          >
            {scriptStyles.map((style) => (
              <option key={style.value} value={style.value}>
                {style.label}
              </option>
            ))}
          </select>
        </label>
      </fieldset>

      <fieldset
        className="grid gap-4 border-b border-border pb-6"
        disabled={status === 'UPLOADING' || status === 'CANCELLING'}
      >
        <legend className="mb-3 text-sm font-semibold text-foreground">推广任务</legend>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
          <label className="grid gap-1.5 text-sm font-medium">
            游戏名称
            <input
              autoComplete="off"
              className="h-10 min-w-0 rounded-md border border-border bg-surface px-3 font-normal outline-none placeholder:text-foreground-muted focus:border-accent"
              maxLength={80}
              onChange={(event) => setGameName(event.target.value)}
              placeholder="例如：合成大作战"
              required
              value={gameName}
            />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            目标受众
            <input
              autoComplete="off"
              className="h-10 min-w-0 rounded-md border border-border bg-surface px-3 font-normal outline-none placeholder:text-foreground-muted focus:border-accent"
              maxLength={160}
              onChange={(event) => setTargetAudience(event.target.value)}
              placeholder="例如：喜欢轻量合成玩法的休闲玩家"
              required
              value={targetAudience}
            />
          </label>
        </div>
        <div aria-labelledby="target-platforms-label" role="group">
          <p className="text-sm font-medium" id="target-platforms-label">
            目标平台（至少一项）
          </p>
          <div className="mt-2 grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {targetPlatforms.map((platform) => (
              <label
                className="flex min-h-10 cursor-pointer items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm transition-colors has-checked:border-accent has-checked:bg-accent-muted"
                key={platform.value}
              >
                <input
                  checked={selectedPlatforms.includes(platform.value)}
                  className="size-4 shrink-0 rounded border-border accent-[var(--accent)]"
                  onChange={(event) =>
                    setSelectedPlatforms((current) =>
                      event.target.checked
                        ? [...current, platform.value]
                        : current.filter((value) => value !== platform.value),
                    )
                  }
                  type="checkbox"
                />
                <span className="min-w-0 leading-5">{platform.label}</span>
              </label>
            ))}
          </div>
        </div>
      </fieldset>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.08fr)_minmax(0,0.92fr)]">
        <FileField
          accept="video/mp4,video/quicktime,.mp4,.mov"
          description="必需。创作内容、时间点和画面证据全部来自这段素材。"
          icon={<FilmSlateIcon aria-hidden="true" size={21} weight="fill" />}
          id="source-video"
          label="选择源游戏录屏"
          onChange={setSourceFile}
          required
        />
        <FileField
          accept="video/mp4,video/quicktime,.mp4,.mov"
          description="可选。用于学习节奏、开头结构、表达方式和抽象视觉特征。"
          icon={<SparkleIcon aria-hidden="true" size={21} weight="fill" />}
          id="reference-video"
          label="选择借鉴视频（可选）"
          onChange={(file) => {
            setReferenceFile(file);
            if (file === null) setRightsConfirmed(false);
          }}
        />
      </div>

      <div className="grid gap-4 border-t border-border pt-6 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_180px] sm:items-start">
          <label className="flex cursor-pointer items-start gap-3 text-sm leading-5">
            <input
              checked={rightsConfirmed}
              className="mt-0.5 size-4 rounded border-border text-accent accent-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50"
              disabled={referenceFile === null || status === 'UPLOADING'}
              onChange={(event) => setRightsConfirmed(event.target.checked)}
              type="checkbox"
            />
            <span>
              <span className="flex items-center gap-1.5 font-medium text-foreground">
                <ShieldCheckIcon aria-hidden="true" size={17} />
                确认拥有借鉴视频的使用权
              </span>
              <span className="mt-1 block text-foreground-muted">
                使用借鉴视频时必须确认自有、已授权或属于公共领域。
              </span>
            </span>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            权利依据
            <select
              className="h-10 rounded-md border border-border bg-surface px-3 font-normal outline-none focus:border-accent disabled:opacity-50"
              disabled={referenceFile === null || status === 'UPLOADING'}
              onChange={(event) =>
                setRightsBasis(
                  event.target.value as NonNullable<UploadWorkflowInput['referenceRightsBasis']>,
                )
              }
              value={rightsBasis}
            >
              <option value="OWNED">自有素材</option>
              <option value="LICENSED">已获授权</option>
              <option value="PUBLIC_DOMAIN">公共领域</option>
              <option value="OTHER_AUTHORIZED">其他合法授权</option>
            </select>
          </label>
        </div>

        {status === 'UPLOADING' || status === 'CANCELLING' ? (
          <button
            className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-md border border-border bg-surface px-4 text-sm font-semibold text-danger enabled:active:translate-y-px disabled:opacity-50"
            disabled={status === 'CANCELLING'}
            onClick={cancel}
            type="button"
          >
            <XCircleIcon aria-hidden="true" size={18} />
            {status === 'CANCELLING' ? '正在取消' : '取消上传'}
          </button>
        ) : (
          <button
            className="h-10 whitespace-nowrap rounded-md bg-accent px-5 text-sm font-semibold text-accent-foreground transition-transform enabled:active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45"
            disabled={!canContinue}
            type="submit"
          >
            创建并上传
          </button>
        )}
      </div>

      {(status === 'UPLOADING' || status === 'CANCELLING') && (
        <section
          aria-label="上传进度"
          aria-live="polite"
          className="grid gap-4 border-t border-border pt-6"
        >
          <ProgressRow label="源视频" progress={progress.SOURCE_VIDEO} />
          {referenceFile && <ProgressRow label="借鉴视频" progress={progress.REFERENCE_VIDEO} />}
        </section>
      )}

      {status === 'FAILED' && (
        <div
          className="flex items-start gap-3 rounded-md border border-danger bg-danger-muted p-4 text-sm text-danger"
          role="alert"
        >
          <XCircleIcon aria-hidden="true" className="mt-0.5 shrink-0" size={18} />
          <span>{errorMessage}</span>
        </div>
      )}

      {status === 'CANCELLED' && (
        <p className="text-sm text-foreground-muted" role="status">
          上传已取消，可以调整文件后重新开始。
        </p>
      )}

      {status === 'SUCCEEDED' && result && (
        <div
          className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-accent bg-accent-muted p-4 text-sm"
          role="status"
        >
          <span className="flex items-center gap-2 font-medium text-foreground">
            <CheckCircleIcon aria-hidden="true" className="text-accent" size={19} weight="fill" />
            视频已安全上传，等待媒体校验
          </span>
          <Link
            className="font-semibold text-accent hover:underline"
            href={`/tasks/${result.projectId}/${result.runId}`}
          >
            查看任务
          </Link>
        </div>
      )}
    </form>
  );
}
