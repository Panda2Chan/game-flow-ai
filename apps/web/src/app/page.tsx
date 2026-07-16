import { DashboardEmptyState } from '@/components/dashboard-empty-state';
import { PageHeader } from '@/components/page-header';

export default function DashboardPage() {
  return (
    <>
      <PageHeader description="查看创作项目、处理状态和需要恢复的阶段。" title="项目" />
      <DashboardEmptyState />
    </>
  );
}
