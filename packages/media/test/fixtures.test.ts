import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

interface FixtureManifest {
  readonly files: ReadonlyArray<{
    readonly bytes: number;
    readonly name: string;
    readonly sha256: string;
  }>;
  readonly generatedWith: string;
  readonly license: string;
}

const fixturesDirectory = join(__dirname, 'fixtures');

describe('media fixtures', () => {
  it('keeps licensed fixture bytes and checksums deterministic', async () => {
    const manifest = JSON.parse(
      await readFile(join(fixturesDirectory, 'manifest.json'), 'utf8'),
    ) as FixtureManifest;
    const license = await readFile(join(fixturesDirectory, 'LICENSE.md'), 'utf8');

    expect(manifest.license).toBe('CC0-1.0');
    expect(manifest.generatedWith).toContain('lavfi');
    expect(license).toContain('CC0 1.0 Universal');
    expect(manifest.files).toHaveLength(13);

    for (const fixture of manifest.files) {
      const filePath = join(fixturesDirectory, fixture.name);
      const bytes = await readFile(filePath);

      expect((await stat(filePath)).size).toBe(fixture.bytes);
      expect(fixture.bytes).toBeLessThan(64 * 1024);
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(fixture.sha256);
    }
  });
});
