'use client';

import { WarningCircleIcon } from '@phosphor-icons/react';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <section className="grid min-h-72 place-items-center rounded-lg border border-danger/35 bg-danger-muted px-5 py-10 text-center">
      <div className="max-w-md">
        <WarningCircleIcon
          aria-hidden="true"
          className="mx-auto text-danger"
          size={30}
          weight="fill"
        />
        <h1 className="mt-4 text-lg font-semibold">工作区加载失败</h1>
        <p className="mt-2 text-sm leading-5 text-foreground-muted">
          当前页面数据未能加载，已填写的本地内容不会被清除。
        </p>
        <button
          className="mt-5 h-10 whitespace-nowrap rounded-md bg-accent px-4 text-sm font-semibold text-accent-foreground active:translate-y-px"
          onClick={reset}
          type="button"
        >
          重新加载
        </button>
      </div>
    </section>
  );
}
