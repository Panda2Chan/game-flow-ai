import type { Metadata } from 'next';

import { PageHeader } from '@/components/page-header';
import { UploadForm } from '@/components/upload-form';

export const metadata: Metadata = {
  title: '上传',
};

export default function UploadPage() {
  return (
    <>
      <PageHeader
        description="先上传必需的源游戏录屏，可再添加一段有权使用的借鉴视频。"
        title="上传视频"
      />
      <UploadForm />
    </>
  );
}
