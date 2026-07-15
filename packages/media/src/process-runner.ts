import { spawn, type ChildProcess } from 'node:child_process';

export interface MediaProcessResult {
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stderr: string;
  readonly stdout: string;
}

export interface MediaProcessOptions {
  readonly cwd?: string;
  readonly killGraceMs?: number;
  readonly maxStderrBytes?: number;
  readonly maxStdoutBytes?: number;
  readonly signal?: AbortSignal | undefined;
  readonly timeoutMs?: number;
}

export type MediaProcessErrorCode =
  | 'ABORTED'
  | 'INVALID_INVOCATION'
  | 'NON_ZERO_EXIT'
  | 'OUTPUT_LIMIT_EXCEEDED'
  | 'SPAWN_FAILED'
  | 'TIMED_OUT';

export class MediaProcessError extends Error {
  readonly code: MediaProcessErrorCode;
  readonly exitCode: number | null;
  readonly signal: NodeJS.Signals | null;
  readonly stderr: string;
  readonly stdout: string;
  readonly outputStream: 'stderr' | 'stdout' | null;

  constructor(
    message: string,
    details: MediaProcessResult & {
      readonly code: MediaProcessErrorCode;
      readonly outputStream?: 'stderr' | 'stdout';
    },
  ) {
    super(message);
    this.name = 'MediaProcessError';
    this.code = details.code;
    this.exitCode = details.exitCode;
    this.signal = details.signal;
    this.stderr = details.stderr;
    this.stdout = details.stdout;
    this.outputStream = details.outputStream ?? null;
  }
}

interface TerminationReason {
  readonly code: 'ABORTED' | 'OUTPUT_LIMIT_EXCEEDED' | 'TIMED_OUT';
  readonly message: string;
  readonly outputStream?: 'stderr' | 'stdout';
}

function createBoundedOutput(maxBytes: number) {
  const chunks: Buffer[] = [];
  let bytes = 0;

  return {
    append(chunk: Buffer) {
      const remainingBytes = Math.max(0, maxBytes - bytes);
      if (remainingBytes > 0) {
        chunks.push(chunk.subarray(0, remainingBytes));
        bytes += Math.min(chunk.byteLength, remainingBytes);
      }
      return chunk.byteLength > remainingBytes;
    },
    toString() {
      return Buffer.concat(chunks).toString('utf8');
    },
  };
}

function signalProcess(child: ChildProcess, signal: NodeJS.Signals, processGroupReady: boolean) {
  if (child.exitCode !== null || child.signalCode !== null) return;

  if (processGroupReady && process.platform !== 'win32' && child.pid !== undefined) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // The process may have exited between the state check and the signal.
    }
  }

  child.kill(signal);
}

export function runMediaProcess(
  command: string,
  args: readonly string[],
  options: MediaProcessOptions = {},
): Promise<MediaProcessResult> {
  if (
    typeof command !== 'string' ||
    command.length === 0 ||
    command.includes('\0') ||
    !Array.isArray(args) ||
    args.some((arg) => typeof arg !== 'string' || arg.includes('\0'))
  ) {
    return Promise.reject(
      new MediaProcessError('Media process requires a command and a string argument array.', {
        code: 'INVALID_INVOCATION',
        exitCode: null,
        signal: null,
        stderr: '',
        stdout: '',
      }),
    );
  }

  if (options.signal?.aborted === true) {
    return Promise.reject(
      new MediaProcessError('Media process was aborted before spawn.', {
        code: 'ABORTED',
        exitCode: null,
        signal: null,
        stderr: '',
        stdout: '',
      }),
    );
  }

  return new Promise((resolve, reject) => {
    const child = spawn(command, [...args], {
      cwd: options.cwd,
      detached: process.platform !== 'win32',
      shell: false,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stderr = createBoundedOutput(options.maxStderrBytes ?? 1024 * 1024);
    const stdout = createBoundedOutput(options.maxStdoutBytes ?? 1024 * 1024);
    let terminationReason: TerminationReason | undefined;
    let spawnError: unknown;
    let processGroupReady = false;
    let forceKillTimeout: NodeJS.Timeout | undefined;
    const requestTermination = (reason: TerminationReason) => {
      terminationReason ??= reason;
      signalProcess(child, 'SIGTERM', processGroupReady);
      forceKillTimeout ??= setTimeout(
        () => signalProcess(child, 'SIGKILL', processGroupReady),
        options.killGraceMs ?? 250,
      );
    };
    const timeout = setTimeout(
      () => {
        requestTermination({
          code: 'TIMED_OUT',
          message: 'Media process timed out.',
        });
      },
      options.timeoutMs ?? 5 * 60_000,
    );
    const handleAbort = () => {
      requestTermination({
        code: 'ABORTED',
        message: 'Media process was aborted.',
      });
    };
    options.signal?.addEventListener('abort', handleAbort, { once: true });

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdout.append(chunk)) {
        requestTermination({
          code: 'OUTPUT_LIMIT_EXCEEDED',
          message: 'Media process stdout exceeded its limit.',
          outputStream: 'stdout',
        });
      }
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderr.append(chunk)) {
        requestTermination({
          code: 'OUTPUT_LIMIT_EXCEEDED',
          message: 'Media process stderr exceeded its limit.',
          outputStream: 'stderr',
        });
      }
    });
    child.once('spawn', () => {
      processGroupReady = process.platform !== 'win32';
    });
    child.once('error', (error) => {
      spawnError = error;
    });
    child.once('close', (exitCode, signal) => {
      clearTimeout(timeout);
      if (forceKillTimeout !== undefined) clearTimeout(forceKillTimeout);
      options.signal?.removeEventListener('abort', handleAbort);
      const result = {
        exitCode,
        signal,
        stderr: stderr.toString(),
        stdout: stdout.toString(),
      };

      if (terminationReason !== undefined) {
        reject(
          new MediaProcessError(terminationReason.message, {
            ...result,
            code: terminationReason.code,
            ...(terminationReason.outputStream === undefined
              ? {}
              : { outputStream: terminationReason.outputStream }),
          }),
        );
        return;
      }

      if (spawnError !== undefined) {
        reject(
          new MediaProcessError('Media process could not be spawned.', {
            ...result,
            code: 'SPAWN_FAILED',
          }),
        );
        return;
      }

      if (exitCode !== 0) {
        reject(
          new MediaProcessError(`Media process exited with code ${exitCode}.`, {
            ...result,
            code: 'NON_ZERO_EXIT',
          }),
        );
        return;
      }

      resolve(result);
    });
  });
}
