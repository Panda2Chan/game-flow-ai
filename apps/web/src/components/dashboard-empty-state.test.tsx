import { render, screen } from '@testing-library/react';

import { DashboardEmptyState } from '@/components/dashboard-empty-state';

describe('DashboardEmptyState', () => {
  it('只展示一个开始上传的主操作，并说明两种视频角色', () => {
    render(<DashboardEmptyState />);

    expect(screen.getByRole('heading', { name: '还没有创作项目' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: '上传视频' })).toHaveLength(1);
    expect(screen.getByText('源游戏录屏')).toBeInTheDocument();
    expect(screen.getByText('必需')).toBeInTheDocument();
    expect(screen.getByText('借鉴视频')).toBeInTheDocument();
    expect(screen.getByText('可选')).toBeInTheDocument();
    expect(screen.getByText('仅提取抽象风格，不复制原画面、原声或原台词。')).toBeInTheDocument();
  });
});
