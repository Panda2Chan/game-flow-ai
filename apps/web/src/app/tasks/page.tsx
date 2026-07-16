import type { Metadata } from 'next';
import { ListChecksIcon } from '@phosphor-icons/react/dist/ssr';

import { PageHeader } from '@/components/page-header';

export const metadata: Metadata = {
  title: '任务',
};

export default function TasksPage() {
  return (
    <>
      <PageHeader description="按阶段查看正在运行、需要恢复和已经完成的创作任务。" title="任务" />
      <section className="grid min-h-64 place-items-center rounded-lg border border-border bg-surface px-5 py-10 text-center">
        <div className="max-w-sm">
          <ListChecksIcon aria-hidden="true" className="mx-auto text-foreground-muted" size={28} />
          <h2 className="mt-4 text-base font-semibold">没有任务</h2>
          <p className="mt-1 text-sm leading-5 text-foreground-muted">
            创建项目后，真实流水线阶段会显示在这里。
          </p>
        </div>
      </section>
    </>
  );
}
