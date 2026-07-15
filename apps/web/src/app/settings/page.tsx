import type { Metadata } from 'next';

import { PageHeader } from '@/components/page-header';

export const metadata: Metadata = {
  title: '设置',
};

const settingGroups = [
  { title: 'AI', description: '模型、调用预算和结构化输出策略' },
  { title: '媒体', description: '默认时长、画幅、字幕和混音设置' },
  { title: '存储', description: '对象存储、保留期限和清理策略' },
] as const;

export default function SettingsPage() {
  return (
    <>
      <PageHeader description="集中管理服务连接和默认生成参数。" title="设置" />
      <section
        aria-label="设置分组"
        className="overflow-hidden rounded-lg border border-border bg-surface"
      >
        {settingGroups.map((group, index) => (
          <div
            className={`grid gap-1 px-5 py-5 sm:grid-cols-[160px_minmax(0,1fr)] sm:gap-6 sm:px-6 ${
              index > 0 ? 'border-t border-border' : ''
            }`}
            key={group.title}
          >
            <h2 className="text-sm font-semibold">{group.title}</h2>
            <p className="text-sm leading-5 text-foreground-muted">{group.description}</p>
          </div>
        ))}
      </section>
    </>
  );
}
