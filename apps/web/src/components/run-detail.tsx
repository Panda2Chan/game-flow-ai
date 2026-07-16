'use client';

import {
  ArrowClockwiseIcon,
  CheckCircleIcon,
  ClockIcon,
  DownloadSimpleIcon,
  WarningCircleIcon,
} from '@phosphor-icons/react';
import Image from 'next/image';
import { useCallback, useEffect, useState } from 'react';

export interface RunDetailResponse {
  run: { id: string; status: string };
  stages: Array<{
    id: string;
    stageKey: string;
    status: string;
    error: unknown;
  }>;
  content: {
    openingHook: string;
    narration: string;
    callToAction: string;
    title: string;
  } | null;
  composition: {
    coverGenerated: boolean;
    ctaVisible: boolean;
    hookVisible: boolean;
    subtitleBurnedIn: boolean;
    voiceMixed: boolean;
  } | null;
  cover: {
    downloadUrl: string;
    expiresAt: string;
  } | null;
  output: {
    downloadUrl: string;
    expiresAt: string;
    durationMs?: number;
    width?: number;
    height?: number;
  } | null;
  quality: {
    findings: string[];
    passed: boolean;
  } | null;
  subtitles: {
    cueCount?: number;
  } | null;
}

const stageLabels: Record<string, string> = {
  'probe-and-validate': '媒体校验',
  'generate-promotion-content': '推广文案',
  'render-promotion-video': '视频渲染',
};

const terminalStatuses = new Set(['SUCCEEDED', 'FAILED', 'CANCELLED', 'PARTIALLY_SUCCEEDED']);

function StageIcon({ status }: { status: string }) {
  if (status === 'SUCCEEDED') return <CheckCircleIcon aria-hidden="true" size={19} weight="fill" />;
  if (status === 'FAILED' || status === 'CANCELLED') {
    return <WarningCircleIcon aria-hidden="true" size={19} weight="fill" />;
  }
  return <ClockIcon aria-hidden="true" size={19} />;
}

export function RunDetailView({ detail }: { detail: RunDetailResponse }) {
  const composition = detail.composition;
  const succeeded =
    detail.run.status === 'SUCCEEDED' &&
    detail.output !== null &&
    detail.cover !== null &&
    detail.quality?.passed === true &&
    composition?.voiceMixed === true &&
    composition.subtitleBurnedIn === true &&
    composition.hookVisible === true &&
    composition.ctaVisible === true &&
    composition.coverGenerated === true;
  const failed = detail.run.status === 'FAILED' || detail.run.status === 'CANCELLED';
  const promotionElements = composition
    ? [
        { label: 'AI 配音', passed: composition.voiceMixed },
        {
          label: '逐句字幕',
          passed: composition.subtitleBurnedIn,
          value:
            typeof detail.subtitles?.cueCount === 'number'
              ? `${detail.subtitles.cueCount} 条`
              : undefined,
        },
        { label: '开头 Hook', passed: composition.hookVisible },
        { label: '结尾 CTA', passed: composition.ctaVisible },
        { label: '推广封面', passed: composition.coverGenerated },
      ]
    : [];

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]">
      <section className="min-w-0">
        <div className="border-b border-border pb-5">
          <h2 className="text-xl font-semibold text-foreground">
            {succeeded ? '推广视频已生成' : failed ? '推广视频生成失败' : '正在生成推广视频'}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-foreground-muted">
            {succeeded
              ? '配音、字幕、Hook、CTA、封面和媒体规格均已通过检查。'
              : failed
                ? '必需推广要素未通过检查，请查看运行阶段和质检结果。'
                : '页面会自动同步媒体校验、推广文案和视频渲染状态。'}
          </p>
        </div>

        {detail.output ? (
          <div className="mt-6 overflow-hidden rounded-lg border border-border bg-zinc-950">
            <video
              aria-label="生成的游戏推广视频"
              className="mx-auto aspect-[9/16] max-h-[calc(100dvh-20rem)] w-auto max-w-full bg-zinc-950 sm:max-h-[68dvh]"
              controls
              playsInline
              preload="metadata"
              src={detail.output.downloadUrl}
            />
          </div>
        ) : (
          <div className="mt-6 grid aspect-video place-items-center rounded-lg border border-dashed border-border-strong bg-surface-muted px-5 text-center">
            <div className="max-w-xs">
              <ClockIcon aria-hidden="true" className="mx-auto text-foreground-muted" size={26} />
              <p className="mt-3 text-sm font-medium">等待成片输出</p>
              <p className="mt-1 text-xs leading-5 text-foreground-muted">
                渲染完成后，视频预览会出现在这里。
              </p>
            </div>
          </div>
        )}

        {detail.output ? (
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <a
              className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground transition-transform active:translate-y-px"
              download
              href={detail.output.downloadUrl}
            >
              <DownloadSimpleIcon aria-hidden="true" size={18} />
              下载 MP4
            </a>
            <span className="text-xs text-foreground-muted">下载地址为短期签名链接</span>
          </div>
        ) : null}
      </section>

      <aside className="min-w-0 space-y-6">
        {detail.cover ? (
          <section>
            <h2 className="text-sm font-semibold text-foreground">推广封面</h2>
            <div className="mt-3 overflow-hidden rounded-lg border border-border bg-zinc-950">
              <Image
                alt="生成的游戏推广封面"
                className="aspect-[9/16] h-auto w-full object-contain"
                height={1_920}
                src={detail.cover.downloadUrl}
                unoptimized
                width={1_080}
              />
            </div>
          </section>
        ) : null}

        {promotionElements.length > 0 ? (
          <section>
            <h2 className="text-sm font-semibold text-foreground">推广要素</h2>
            <div className="mt-3 overflow-hidden rounded-lg border border-border bg-surface">
              {promotionElements.map((item) => (
                <div
                  className="flex min-h-12 items-center gap-3 border-b border-border px-4 last:border-b-0"
                  key={item.label}
                >
                  {item.passed ? (
                    <CheckCircleIcon
                      aria-label="已通过"
                      className="shrink-0 text-accent"
                      size={18}
                      weight="fill"
                    />
                  ) : (
                    <WarningCircleIcon
                      aria-label="未通过"
                      className="shrink-0 text-danger"
                      size={18}
                      weight="fill"
                    />
                  )}
                  <span className="min-w-0 flex-1 text-sm">{item.label}</span>
                  <span className="text-xs text-foreground-muted">
                    {item.value ?? (item.passed ? '已完成' : '缺失')}
                  </span>
                </div>
              ))}
            </div>
            {detail.quality && !detail.quality.passed && detail.quality.findings.length > 0 ? (
              <p className="mt-2 text-xs leading-5 text-danger">
                质检未通过：{detail.quality.findings.join('、')}
              </p>
            ) : null}
          </section>
        ) : null}

        <section>
          <h2 className="text-sm font-semibold text-foreground">运行阶段</h2>
          <div className="mt-3 overflow-hidden rounded-lg border border-border bg-surface">
            {detail.stages.map((stage) => (
              <div
                className="flex min-h-14 items-center gap-3 border-b border-border px-4 last:border-b-0"
                key={stage.id}
              >
                <span
                  className={
                    stage.status === 'SUCCEEDED'
                      ? 'text-accent'
                      : stage.status === 'FAILED'
                        ? 'text-danger'
                        : 'text-foreground-muted'
                  }
                >
                  <StageIcon status={stage.status} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {stageLabels[stage.stageKey] ?? stage.stageKey}
                  </p>
                  <p className="text-xs text-foreground-muted">{stage.status}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        {detail.content ? (
          <section>
            <h2 className="text-sm font-semibold text-foreground">推广内容</h2>
            <dl className="mt-3 space-y-4 rounded-lg border border-border bg-surface p-4 text-sm">
              <div>
                <dt className="text-xs text-foreground-muted">开头钩子</dt>
                <dd className="mt-1 leading-6">{detail.content.openingHook}</dd>
              </div>
              <div>
                <dt className="text-xs text-foreground-muted">配音文案</dt>
                <dd className="mt-1 leading-6">{detail.content.narration}</dd>
              </div>
              <div>
                <dt className="text-xs text-foreground-muted">转化引导</dt>
                <dd className="mt-1 leading-6">{detail.content.callToAction}</dd>
              </div>
            </dl>
          </section>
        ) : null}
      </aside>
    </div>
  );
}

export function RunDetail({ projectId, runId }: { projectId: string; runId: string }) {
  const [detail, setDetail] = useState<RunDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const load = useCallback(
    async (signal: AbortSignal) => {
      const response = await fetch(`/api/v1/projects/${projectId}/runs/${runId}`, {
        cache: 'no-store',
        signal,
      });
      if (!response.ok) throw new Error(`任务状态读取失败（${response.status}）`);
      return (await response.json()) as RunDetailResponse;
    },
    [projectId, runId],
  );

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const poll = async () => {
      try {
        const next = await load(controller.signal);
        setDetail(next);
        setError(null);
        if (!terminalStatuses.has(next.run.status)) timer = setTimeout(() => void poll(), 2_000);
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : '任务状态读取失败');
        }
      }
    };
    void poll();
    return () => {
      controller.abort();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [load, reload]);

  if (error) {
    return (
      <section className="rounded-lg border border-danger/30 bg-danger/5 p-5">
        <div className="flex items-start gap-3">
          <WarningCircleIcon aria-hidden="true" className="mt-0.5 text-danger" size={20} />
          <div>
            <h2 className="text-sm font-semibold">任务状态暂时不可用</h2>
            <p className="mt-1 text-sm text-foreground-muted">{error}</p>
            <button
              className="mt-4 inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface px-3 text-sm font-medium active:translate-y-px"
              onClick={() => setReload((value) => value + 1)}
              type="button"
            >
              <ArrowClockwiseIcon aria-hidden="true" size={17} />
              重试
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (!detail) {
    return (
      <div aria-label="正在读取任务" className="grid gap-4 lg:grid-cols-[1.35fr_0.65fr]">
        <div className="aspect-video animate-pulse rounded-lg bg-surface-muted motion-reduce:animate-none" />
        <div className="h-72 animate-pulse rounded-lg bg-surface-muted motion-reduce:animate-none" />
      </div>
    );
  }

  return <RunDetailView detail={detail} />;
}
