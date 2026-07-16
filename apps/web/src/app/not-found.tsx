import { ArrowLeftIcon } from '@phosphor-icons/react/dist/ssr';
import Link from 'next/link';

export default function NotFound() {
  return (
    <section className="grid min-h-72 place-items-center rounded-lg border border-border bg-surface px-5 py-10 text-center">
      <div className="max-w-sm">
        <p className="font-mono text-sm text-foreground-muted">404</p>
        <h1 className="mt-3 text-lg font-semibold">没有找到这个页面</h1>
        <p className="mt-2 text-sm leading-5 text-foreground-muted">
          链接可能已失效，返回项目列表继续操作。
        </p>
        <Link
          className="mt-5 inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md border border-border bg-surface px-4 text-sm font-semibold text-foreground active:translate-y-px"
          href="/"
        >
          <ArrowLeftIcon aria-hidden="true" size={17} />
          返回项目
        </Link>
      </div>
    </section>
  );
}
