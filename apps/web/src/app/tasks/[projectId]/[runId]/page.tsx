import type { Metadata } from 'next';

import { PageHeader } from '@/components/page-header';
import { RunDetail } from '@/components/run-detail';

export const metadata: Metadata = { title: '任务详情' };

export default async function RunDetailPage({
  params,
}: {
  params: Promise<{ projectId: string; runId: string }>;
}) {
  const { projectId, runId } = await params;
  return (
    <>
      <PageHeader description="查看生成阶段、推广文案和最终成片。" title="任务详情" />
      <RunDetail projectId={projectId} runId={runId} />
    </>
  );
}
