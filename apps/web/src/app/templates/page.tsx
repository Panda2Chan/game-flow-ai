import type { Metadata } from 'next';
import { BracketsCurlyIcon } from '@phosphor-icons/react/dist/ssr';

import { PageHeader } from '@/components/page-header';

export const metadata: Metadata = {
  title: '模板',
};

export default function TemplatesPage() {
  return (
    <>
      <PageHeader description="管理脚本、标题和封面阶段使用的提示词模板。" title="提示词模板" />
      <section className="grid min-h-64 place-items-center rounded-lg border border-border bg-surface px-5 py-10 text-center">
        <div className="max-w-sm">
          <BracketsCurlyIcon
            aria-hidden="true"
            className="mx-auto text-foreground-muted"
            size={28}
          />
          <h2 className="mt-4 text-base font-semibold">还没有自定义模板</h2>
          <p className="mt-1 text-sm leading-5 text-foreground-muted">
            系统模板接入后可在这里验证、测试和回滚版本。
          </p>
        </div>
      </section>
    </>
  );
}
