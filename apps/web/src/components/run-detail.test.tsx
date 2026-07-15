import { render, screen } from '@testing-library/react';

import { RunDetailView, type RunDetailResponse } from './run-detail';

describe('RunDetailView', () => {
  it('shows the generated promotion copy and eligible video download', () => {
    const detail: RunDetailResponse = {
      run: { id: 'run-1', status: 'SUCCEEDED' },
      stages: [
        { id: '1', stageKey: 'probe-and-validate', status: 'SUCCEEDED', error: null },
        { id: '2', stageKey: 'generate-promotion-content', status: 'SUCCEEDED', error: null },
        { id: '3', stageKey: 'render-promotion-video', status: 'SUCCEEDED', error: null },
      ],
      content: {
        openingHook: '合成大作战：这一关你能过吗？',
        narration: '抓住合成时机，完成逆转。',
        callToAction: '打开合成大作战，立即试玩。',
        title: '最后一秒，这波反击怎么做到的？',
      },
      output: {
        downloadUrl: 'http://127.0.0.1:9000/signed-preview',
        expiresAt: '2030-01-01T00:15:00.000Z',
      },
    };

    render(<RunDetailView detail={detail} />);

    expect(screen.getByText('推广视频已生成')).toBeInTheDocument();
    expect(screen.getByText(detail.content!.openingHook)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /下载 MP4/ })).toHaveAttribute(
      'href',
      detail.output!.downloadUrl,
    );
  });
});
