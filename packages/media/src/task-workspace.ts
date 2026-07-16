import { randomUUID } from 'node:crypto';
import { lstat, mkdir, mkdtemp, readdir, rm, writeFile as writeFileToDisk } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import {
  runMediaProcess,
  type MediaProcessOptions,
  type MediaProcessResult,
} from './process-runner';

export interface TaskWorkspaceOptions {
  readonly budgetCheckIntervalMs?: number;
  readonly maxBytes: number;
  readonly rootDirectory: string;
}

export interface TaskWorkspace {
  readonly directory: string;
  allocateFilePath(extension?: string): string;
  cleanup(): Promise<void>;
  measureUsage(): Promise<number>;
  runProcess(
    command: string,
    args: readonly string[],
    options?: Omit<MediaProcessOptions, 'cwd'>,
  ): Promise<MediaProcessResult>;
  writeFile(data: string | Uint8Array, extension?: string): Promise<string>;
}

export class TaskWorkspaceError extends Error {
  readonly actualBytes: number;
  readonly code = 'DISK_BUDGET_EXCEEDED';
  readonly maxBytes: number;

  constructor(maxBytes: number, actualBytes: number) {
    super(`Task workspace would use ${actualBytes} bytes, above ${maxBytes}.`);
    this.name = 'TaskWorkspaceError';
    this.actualBytes = actualBytes;
    this.maxBytes = maxBytes;
  }
}

async function measureDirectoryUsage(directory: string): Promise<number> {
  const entries = await readdir(directory, { withFileTypes: true });
  let totalBytes = 0;

  for (const entry of entries) {
    const entryPath = join(directory, entry.name);
    if (entry.isDirectory()) {
      totalBytes += await measureDirectoryUsage(entryPath);
    } else {
      totalBytes += (await lstat(entryPath)).size;
    }
  }

  return totalBytes;
}

export async function createTaskWorkspace(options: TaskWorkspaceOptions): Promise<TaskWorkspace> {
  const rootDirectory = resolve(options.rootDirectory);
  if (!Number.isSafeInteger(options.maxBytes) || options.maxBytes <= 0) {
    throw new RangeError('Task workspace maxBytes must be a positive integer.');
  }
  const budgetCheckIntervalMs = options.budgetCheckIntervalMs ?? 100;
  if (!Number.isSafeInteger(budgetCheckIntervalMs) || budgetCheckIntervalMs <= 0) {
    throw new RangeError('budgetCheckIntervalMs must be a positive integer.');
  }
  await mkdir(rootDirectory, { recursive: true });
  const directory = await mkdtemp(join(rootDirectory, 'gameflow-task-'));
  let budgetQueue = Promise.resolve();

  function withinBudgetLock<T>(operation: () => Promise<T>): Promise<T> {
    const result = budgetQueue.then(operation, operation);
    budgetQueue = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  function allocateFilePath(extension = '') {
    if (extension !== '' && !/^\.[a-z0-9]{1,10}$/i.test(extension)) {
      throw new TypeError('Media file extension is invalid.');
    }

    return join(directory, `${randomUUID()}${extension.toLowerCase()}`);
  }

  async function assertWithinBudget() {
    const actualBytes = await measureDirectoryUsage(directory);
    if (actualBytes > options.maxBytes) {
      throw new TaskWorkspaceError(options.maxBytes, actualBytes);
    }
    return actualBytes;
  }

  return {
    directory,
    allocateFilePath,
    async cleanup() {
      await rm(directory, { force: true, recursive: true });
    },
    async measureUsage() {
      return measureDirectoryUsage(directory);
    },
    async runProcess(command, args, processOptions = {}) {
      const budgetAbortController = new AbortController();
      let budgetError: TaskWorkspaceError | undefined;
      let budgetMonitorError: unknown;
      let budgetMonitorFailed = false;
      let budgetCheck = Promise.resolve();
      let checkInProgress = false;

      const handleCallerAbort = () => budgetAbortController.abort();
      if (processOptions.signal?.aborted === true) {
        budgetAbortController.abort();
      } else {
        processOptions.signal?.addEventListener('abort', handleCallerAbort, {
          once: true,
        });
      }

      const checkBudget = () => {
        if (checkInProgress || budgetError !== undefined) return;
        checkInProgress = true;
        budgetCheck = assertWithinBudget()
          .then(() => undefined)
          .catch((error: unknown) => {
            budgetMonitorFailed = true;
            if (error instanceof TaskWorkspaceError) {
              budgetError = error;
            } else {
              budgetMonitorError = error;
            }
            budgetAbortController.abort();
          })
          .finally(() => {
            checkInProgress = false;
          });
      };
      const budgetTimer = setInterval(checkBudget, budgetCheckIntervalMs);
      const throwBudgetMonitorError = () => {
        if (budgetError !== undefined) throw budgetError;
        if (budgetMonitorFailed) throw budgetMonitorError;
      };

      try {
        const result = await runMediaProcess(command, args, {
          ...processOptions,
          cwd: directory,
          signal: budgetAbortController.signal,
        });
        await budgetCheck;
        throwBudgetMonitorError();
        await assertWithinBudget();
        return result;
      } catch (error) {
        await budgetCheck;
        throwBudgetMonitorError();
        await assertWithinBudget();
        throw error;
      } finally {
        clearInterval(budgetTimer);
        processOptions.signal?.removeEventListener('abort', handleCallerAbort);
      }
    },
    async writeFile(data, extension = '') {
      return withinBudgetLock(async () => {
        const buffer = typeof data === 'string' ? Buffer.from(data) : Buffer.from(data);
        const currentBytes = await measureDirectoryUsage(directory);
        const actualBytes = currentBytes + buffer.byteLength;
        if (actualBytes > options.maxBytes) {
          throw new TaskWorkspaceError(options.maxBytes, actualBytes);
        }

        const filePath = allocateFilePath(extension);
        await writeFileToDisk(filePath, buffer, { flag: 'wx' });
        return filePath;
      });
    },
  };
}

export async function withTaskWorkspace<T>(
  options: TaskWorkspaceOptions,
  work: (workspace: TaskWorkspace) => Promise<T>,
): Promise<T> {
  const workspace = await createTaskWorkspace(options);

  try {
    return await work(workspace);
  } finally {
    await workspace.cleanup();
  }
}
