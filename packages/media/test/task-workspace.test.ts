import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { createTaskWorkspace, withTaskWorkspace } from '../src';

function isProcessRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('task workspace', () => {
  it('isolates concurrent tasks and removes both directories after success', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-workspaces-'));
    const taskDirectories: string[] = [];

    try {
      await Promise.all([
        withTaskWorkspace({ maxBytes: 1024, rootDirectory }, async (workspace) => {
          taskDirectories.push(workspace.directory);
          await expect(access(workspace.directory)).resolves.toBeUndefined();
        }),
        withTaskWorkspace({ maxBytes: 1024, rootDirectory }, async (workspace) => {
          taskDirectories.push(workspace.directory);
          await expect(access(workspace.directory)).resolves.toBeUndefined();
        }),
      ]);

      expect(new Set(taskDirectories)).toHaveProperty('size', 2);
      for (const directory of taskDirectories) {
        await expect(access(directory)).rejects.toMatchObject({ code: 'ENOENT' });
      }
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('removes the task directory when task work throws', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-workspaces-'));
    const taskFailure = new Error('media write failed');
    let taskDirectory = '';

    try {
      await expect(
        withTaskWorkspace({ maxBytes: 1024, rootDirectory }, async (workspace) => {
          taskDirectory = workspace.directory;
          throw taskFailure;
        }),
      ).rejects.toBe(taskFailure);
      await expect(access(taskDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('allows cleanup to be called repeatedly', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-workspaces-'));

    try {
      const workspace = await createTaskWorkspace({
        maxBytes: 1024,
        rootDirectory,
      });

      await workspace.cleanup();
      await expect(workspace.cleanup()).resolves.toBeUndefined();
      await expect(access(workspace.directory)).rejects.toMatchObject({
        code: 'ENOENT',
      });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('allocates unique server-generated file paths inside the task directory', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-workspaces-'));

    try {
      const workspace = await createTaskWorkspace({
        maxBytes: 1024,
        rootDirectory,
      });
      const firstPath = workspace.allocateFilePath('.mp4');
      const secondPath = workspace.allocateFilePath('.mp4');

      expect(dirname(firstPath)).toBe(workspace.directory);
      expect(basename(firstPath)).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.mp4$/,
      );
      expect(secondPath).not.toBe(firstPath);
      await workspace.cleanup();
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('rejects path traversal and shell characters in file extensions', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-workspaces-'));

    try {
      const workspace = await createTaskWorkspace({
        maxBytes: 1024,
        rootDirectory,
      });

      expect(() => workspace.allocateFilePath('../escape.mp4')).toThrow(
        'Media file extension is invalid.',
      );
      expect(() => workspace.allocateFilePath('.mp4;touch unsafe')).toThrow(
        'Media file extension is invalid.',
      );
      await workspace.cleanup();
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('rejects a write before it can exceed the task disk budget', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-workspaces-'));
    let taskDirectory = '';

    try {
      await withTaskWorkspace({ maxBytes: 8, rootDirectory }, async (workspace) => {
        taskDirectory = workspace.directory;
        await workspace.writeFile(Buffer.alloc(8), '.bin');

        await expect(workspace.writeFile(Buffer.alloc(1), '.bin')).rejects.toMatchObject({
          actualBytes: 9,
          code: 'DISK_BUDGET_EXCEEDED',
          maxBytes: 8,
        });
        await expect(workspace.measureUsage()).resolves.toBe(8);
      });
      await expect(access(taskDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('terminates a process that exceeds disk budget and removes its files', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-workspaces-'));
    let taskDirectory = '';

    try {
      await expect(
        withTaskWorkspace(
          {
            budgetCheckIntervalMs: 10,
            maxBytes: 1024,
            rootDirectory,
          },
          async (workspace) => {
            taskDirectory = workspace.directory;
            const pidPath = workspace.allocateFilePath('.txt');
            const outputPath = workspace.allocateFilePath('.bin');
            let caught: unknown;

            try {
              await workspace.runProcess(
                process.execPath,
                [
                  '-e',
                  "const fs = require('node:fs'); const [pidPath, outputPath] = process.argv.slice(1); fs.writeFileSync(pidPath, String(process.pid)); const chunk = Buffer.alloc(512); setInterval(() => fs.appendFileSync(outputPath, chunk), 5)",
                  pidPath,
                  outputPath,
                ],
                { timeoutMs: 2000 },
              );
            } catch (error) {
              caught = error;
            }

            expect(caught).toMatchObject({ code: 'DISK_BUDGET_EXCEEDED' });
            const childPid = Number(await readFile(pidPath, 'utf8'));
            expect(childPid).toBeGreaterThan(0);
            expect(isProcessRunning(childPid)).toBe(false);
            throw caught;
          },
        ),
      ).rejects.toMatchObject({ code: 'DISK_BUDGET_EXCEEDED' });
      await expect(access(taskDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });

  it('removes the task directory after a forced process timeout', async () => {
    const rootDirectory = await mkdtemp(join(tmpdir(), 'gameflow-workspaces-'));
    let taskDirectory = '';

    try {
      await expect(
        withTaskWorkspace({ maxBytes: 1024, rootDirectory }, async (workspace) => {
          taskDirectory = workspace.directory;
          let caught: unknown;

          try {
            await workspace.runProcess(
              process.execPath,
              [
                '-e',
                'process.stdout.write(String(process.pid)); setTimeout(() => undefined, 1000)',
              ],
              { timeoutMs: 200 },
            );
          } catch (error) {
            caught = error;
          }

          expect(caught).toMatchObject({ code: 'TIMED_OUT' });
          if (!(caught instanceof Error) || !('stdout' in caught)) throw caught;
          const childPid = Number(caught.stdout);
          expect(childPid).toBeGreaterThan(0);
          expect(isProcessRunning(childPid)).toBe(false);
          throw caught;
        }),
      ).rejects.toMatchObject({ code: 'TIMED_OUT' });
      await expect(access(taskDirectory)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(rootDirectory, { force: true, recursive: true });
    }
  });
});
