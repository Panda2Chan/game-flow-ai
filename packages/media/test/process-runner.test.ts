import { access, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MediaProcessError, runMediaProcess } from '../src';

function isProcessRunning(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

describe('runMediaProcess', () => {
  it('executes a command with an argument array and returns bounded output', async () => {
    const result = await runMediaProcess(process.execPath, [
      '-e',
      "process.stdout.write('ready'); process.stderr.write('note')",
    ]);

    expect(result).toMatchObject({
      exitCode: 0,
      signal: null,
      stderr: 'note',
      stdout: 'ready',
    });
  });

  it('rejects a non-zero exit with observable process diagnostics', async () => {
    await expect(
      runMediaProcess(process.execPath, ['-e', "process.stderr.write('failed'); process.exit(7)"]),
    ).rejects.toMatchObject({
      code: 'NON_ZERO_EXIT',
      exitCode: 7,
      stderr: 'failed',
    });
  });

  it('terminates a process before stdout can exceed its memory budget', async () => {
    const promise = runMediaProcess(
      process.execPath,
      ['-e', "process.stdout.write('x'.repeat(64))"],
      { maxStdoutBytes: 16 },
    );

    await expect(promise).rejects.toMatchObject({
      code: 'OUTPUT_LIMIT_EXCEEDED',
      outputStream: 'stdout',
      stdout: 'x'.repeat(16),
    });
  });

  it('terminates a process before stderr can exceed its memory budget', async () => {
    const promise = runMediaProcess(
      process.execPath,
      ['-e', "process.stderr.write('e'.repeat(64))"],
      { maxStderrBytes: 12 },
    );

    await expect(promise).rejects.toMatchObject({
      code: 'OUTPUT_LIMIT_EXCEEDED',
      outputStream: 'stderr',
      stderr: 'e'.repeat(12),
    });
  });

  it('times out and waits until the child process has exited', async () => {
    let caught: unknown;

    try {
      await runMediaProcess(
        process.execPath,
        ['-e', 'process.stdout.write(String(process.pid)); setTimeout(() => undefined, 800)'],
        { timeoutMs: 200 },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(MediaProcessError);
    if (!(caught instanceof MediaProcessError)) throw caught;

    expect(caught.code).toBe('TIMED_OUT');
    const childPid = Number(caught.stdout);
    expect(childPid).toBeGreaterThan(0);
    expect(isProcessRunning(childPid)).toBe(false);
  });

  it('force kills a timed-out process that ignores graceful termination', async () => {
    const startedAt = Date.now();
    let caught: unknown;

    try {
      await runMediaProcess(
        process.execPath,
        [
          '-e',
          "process.on('SIGTERM', () => undefined); process.stdout.write(String(process.pid)); setTimeout(() => undefined, 1200)",
        ],
        { killGraceMs: 50, timeoutMs: 200 },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(MediaProcessError);
    if (!(caught instanceof MediaProcessError)) throw caught;

    const childPid = Number(caught.stdout);
    expect(caught.code).toBe('TIMED_OUT');
    expect(Date.now() - startedAt).toBeLessThan(700);
    expect(isProcessRunning(childPid)).toBe(false);
  });

  it('aborts a running process and waits for process cleanup', async () => {
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 200);
    let caught: unknown;

    try {
      await runMediaProcess(
        process.execPath,
        ['-e', 'process.stdout.write(String(process.pid)); setTimeout(() => undefined, 1000)'],
        { signal: controller.signal },
      );
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(MediaProcessError);
    if (!(caught instanceof MediaProcessError)) throw caught;

    const childPid = Number(caught.stdout);
    expect(caught.code).toBe('ABORTED');
    expect(childPid).toBeGreaterThan(0);
    expect(isProcessRunning(childPid)).toBe(false);
  });

  it('does not spawn when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    await expect(
      runMediaProcess('this-executable-does-not-exist', [], {
        signal: controller.signal,
      }),
    ).rejects.toMatchObject({ code: 'ABORTED' });
  });

  it('rejects callers that do not provide an argument array', async () => {
    await expect(
      runMediaProcess(process.execPath, '--version' as unknown as readonly string[]),
    ).rejects.toMatchObject({ code: 'INVALID_INVOCATION' });
  });

  it('never interprets a command string through a shell', async () => {
    const testDirectory = await mkdtemp(join(tmpdir(), 'gameflow-shell-test-'));
    const markerPath = join(testDirectory, 'must-not-exist');
    const command = `${process.execPath} -e "require('node:fs').writeFileSync('${markerPath}', 'unsafe')"`;

    try {
      await expect(runMediaProcess(command, [], { timeoutMs: 200 })).rejects.toMatchObject({
        code: 'SPAWN_FAILED',
      });
      await expect(access(markerPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(testDirectory, { force: true, recursive: true });
    }
  });

  it('passes shell metacharacters as a literal argument', async () => {
    const testDirectory = await mkdtemp(join(tmpdir(), 'gameflow-shell-test-'));
    const markerPath = join(testDirectory, 'must-not-exist');
    const literalArgument = `; touch ${markerPath}`;

    try {
      const result = await runMediaProcess(process.execPath, [
        '-e',
        'process.stdout.write(process.argv[1])',
        literalArgument,
      ]);

      expect(result.stdout).toBe(literalArgument);
      await expect(access(markerPath)).rejects.toMatchObject({ code: 'ENOENT' });
    } finally {
      await rm(testDirectory, { force: true, recursive: true });
    }
  });
});
