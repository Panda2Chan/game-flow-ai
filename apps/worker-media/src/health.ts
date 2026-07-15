import { constants } from 'node:fs';
import { access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';

const execFileAsync = promisify(execFile);

export interface MediaDependencyProbePort {
  commandAvailable(command: 'ffmpeg' | 'ffprobe'): Promise<boolean>;
  libassAvailable(): Promise<boolean>;
  directoryWritable(path: string): Promise<boolean>;
}

export interface MediaWorkerHealthProbeOptions {
  dependencies?: MediaDependencyProbePort;
  tempDirectory?: string;
}

const systemDependencies: MediaDependencyProbePort = {
  async commandAvailable(command) {
    try {
      await execFileAsync(command, ['-version'], { timeout: 3_000 });
      return true;
    } catch {
      return false;
    }
  },
  async libassAvailable() {
    try {
      const result = await execFileAsync('ffmpeg', ['-filters'], { timeout: 3_000 });
      return /\b(?:ass|subtitles)\b/iu.test(`${result.stdout}\n${result.stderr}`);
    } catch {
      return false;
    }
  },
  async directoryWritable(path) {
    try {
      await access(path, constants.W_OK);
      return true;
    } catch {
      return false;
    }
  },
};

export const createMediaWorkerHealthProbe = (options: MediaWorkerHealthProbeOptions = {}) => {
  const dependencies = options.dependencies ?? systemDependencies;
  const tempDirectory = options.tempDirectory ?? process.env.TMPDIR ?? tmpdir();
  return {
    getLiveness: () => ({ service: 'worker-media' as const, live: true as const }),
    async getReadiness() {
      const [ffmpeg, ffprobe, libass, tempDirectoryReady] = await Promise.all([
        dependencies.commandAvailable('ffmpeg'),
        dependencies.commandAvailable('ffprobe'),
        dependencies.libassAvailable(),
        dependencies.directoryWritable(tempDirectory),
      ]);
      const checks = { ffmpeg, ffprobe, libass, tempDirectory: tempDirectoryReady };
      return {
        service: 'worker-media' as const,
        ready: Object.values(checks).every(Boolean),
        checks,
      };
    },
  };
};
