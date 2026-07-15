import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { UploadForm } from '@/components/upload-form';
import { createProjectAndUpload } from '@/lib/upload-workflow';

describe('UploadForm', () => {
  it('为源视频和借鉴视频提供独立且可访问的文件输入', () => {
    render(<UploadForm />);

    expect(screen.getByLabelText('选择源游戏录屏')).toBeRequired();
    expect(screen.getByLabelText('选择借鉴视频（可选）')).not.toBeRequired();
    expect(screen.getByRole('textbox', { name: '游戏名称' })).toBeRequired();
    expect(screen.getByRole('textbox', { name: '目标受众' })).toBeRequired();
    expect(screen.getByRole('checkbox', { name: '抖音' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /确认拥有借鉴视频的使用权/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '创建并上传' })).toBeDisabled();
  });

  it('提交项目配置和本地源视频，并展示真实上传进度后的完成状态', async () => {
    const user = userEvent.setup();
    const runWorkflow: typeof createProjectAndUpload = jest.fn(async (_input, options) => {
      options.onProgress({
        role: 'SOURCE_VIDEO',
        uploadedBytes: 8,
        totalBytes: 8,
      });
      return { projectId: 'project-1', runId: 'run-1', sourceAssetId: 'asset-1' };
    });
    render(<UploadForm runWorkflow={runWorkflow} />);

    await user.type(screen.getByRole('textbox', { name: '项目名称' }), '赛季集锦');
    await user.type(screen.getByRole('textbox', { name: '游戏名称' }), '合成大作战');
    await user.type(
      screen.getByRole('textbox', { name: '目标受众' }),
      '喜欢轻量合成玩法的休闲玩家',
    );
    await user.click(screen.getByRole('checkbox', { name: '抖音' }));
    await user.upload(
      screen.getByLabelText('选择源游戏录屏'),
      new File(['12345678'], 'source.mp4', { type: 'video/mp4' }),
    );
    fireEvent.submit(screen.getByRole('form', { name: '视频上传表单' }));

    expect(await screen.findByRole('status')).toHaveTextContent('视频已安全上传，等待媒体校验');
    expect(runWorkflow).toHaveBeenCalledWith(
      expect.objectContaining({
        project: expect.objectContaining({
          name: '赛季集锦',
          promotionBrief: {
            schemaVersion: '1',
            gameName: '合成大作战',
            gameCategory: 'H5_MINI_GAME',
            conversionObjective: 'OPEN_H5_GAME',
            targetAudience: '喜欢轻量合成玩法的休闲玩家',
            targetPlatforms: ['DOUYIN'],
          },
        }),
        source: expect.objectContaining({ name: 'source.mp4' }),
      }),
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
});
