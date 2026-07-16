import { createMediaWorkerHealthProbe, type MediaDependencyProbePort } from './health';

describe('Media worker health probe', () => {
  it('ffprobe/libass/临时目录缺失时 readiness=false，liveness 仍为 true', async () => {
    const dependencies: MediaDependencyProbePort = {
      commandAvailable: jest.fn(async (command) => command === 'ffmpeg'),
      libassAvailable: jest.fn().mockResolvedValue(false),
      directoryWritable: jest.fn().mockResolvedValue(false),
    };
    const probe = createMediaWorkerHealthProbe({
      dependencies,
      tempDirectory: '/private/worker-tmp',
    });

    expect(probe.getLiveness()).toEqual({ service: 'worker-media', live: true });
    await expect(probe.getReadiness()).resolves.toEqual({
      service: 'worker-media',
      ready: false,
      checks: {
        ffmpeg: true,
        ffprobe: false,
        libass: false,
        tempDirectory: false,
      },
    });
  });

  it('所有媒体依赖可用时 readiness=true', async () => {
    const dependencies: MediaDependencyProbePort = {
      commandAvailable: jest.fn().mockResolvedValue(true),
      libassAvailable: jest.fn().mockResolvedValue(true),
      directoryWritable: jest.fn().mockResolvedValue(true),
    };

    await expect(
      createMediaWorkerHealthProbe({ dependencies, tempDirectory: '/tmp' }).getReadiness(),
    ).resolves.toMatchObject({ ready: true });
  });
});
