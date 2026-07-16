import {
  ArrowRightIcon,
  FilmSlateIcon,
  SparkleIcon,
  UploadSimpleIcon,
} from '@phosphor-icons/react/dist/ssr';
import Link from 'next/link';

export function DashboardEmptyState() {
  return (
    <section
      aria-labelledby="empty-heading"
      className="overflow-hidden rounded-lg border border-border bg-surface"
    >
      <div className="grid min-h-72 place-items-center px-5 py-12 text-center sm:px-8">
        <div className="max-w-md">
          <span className="mx-auto grid size-12 place-items-center rounded-lg bg-accent-muted text-accent">
            <FilmSlateIcon aria-hidden="true" size={24} weight="fill" />
          </span>
          <h2 className="mt-5 text-xl font-semibold leading-7" id="empty-heading">
            还没有创作项目
          </h2>
          <p className="mt-2 text-sm leading-5 text-foreground-muted">
            上传一段游戏录屏，工作流会从素材分析开始生成短视频。
          </p>
          <Link
            className="mt-5 inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground transition-transform active:translate-y-px"
            href="/upload"
          >
            <UploadSimpleIcon aria-hidden="true" size={18} weight="bold" />
            上传视频
          </Link>
        </div>
      </div>

      <div className="grid border-t border-border md:grid-cols-2">
        <div className="p-5 md:border-r md:border-border md:p-6">
          <div className="flex items-center justify-between gap-4">
            <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-muted text-foreground">
              <FilmSlateIcon aria-hidden="true" size={19} />
            </span>
            <span className="rounded-full bg-accent-muted px-2 py-0.5 text-xs font-medium text-accent">
              必需
            </span>
          </div>
          <h3 className="mt-4 text-base font-semibold">源游戏录屏</h3>
          <p className="mt-1 text-sm leading-5 text-foreground-muted">
            提供真实游戏内容，所有脚本和画面都以它为创作依据。
          </p>
        </div>

        <div className="border-t border-border p-5 md:border-t-0 md:p-6">
          <div className="flex items-center justify-between gap-4">
            <span className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-muted text-foreground">
              <SparkleIcon aria-hidden="true" size={19} />
            </span>
            <span className="rounded-full bg-surface-muted px-2 py-0.5 text-xs font-medium text-foreground-muted">
              可选
            </span>
          </div>
          <h3 className="mt-4 text-base font-semibold">借鉴视频</h3>
          <p className="mt-1 text-sm leading-5 text-foreground-muted">
            仅提取抽象风格，不复制原画面、原声或原台词。
          </p>
          <Link
            className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
            href="/upload"
          >
            查看上传要求
            <ArrowRightIcon aria-hidden="true" size={15} />
          </Link>
        </div>
      </div>
    </section>
  );
}
