import { render, screen, within } from '@testing-library/react';

import { AppShell } from '@/components/app-shell';

jest.mock('next/navigation', () => ({
  usePathname: () => '/',
}));

describe('AppShell', () => {
  it('提供完整且命名清晰的主导航', () => {
    render(
      <AppShell>
        <p>工作区内容</p>
      </AppShell>,
    );

    const navigation = within(screen.getByRole('navigation', { name: '桌面主导航' }));

    expect(navigation.getByRole('link', { name: '项目' })).toHaveAttribute('href', '/');
    expect(navigation.getByRole('link', { name: '上传' })).toHaveAttribute('href', '/upload');
    expect(navigation.getByRole('link', { name: '任务' })).toHaveAttribute('href', '/tasks');
    expect(navigation.getByRole('link', { name: '模板' })).toHaveAttribute('href', '/templates');
    expect(navigation.getByRole('link', { name: '设置' })).toHaveAttribute('href', '/settings');
  });
});
