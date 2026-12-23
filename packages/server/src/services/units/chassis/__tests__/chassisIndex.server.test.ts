/**
 * @spec openspec/specs/battlemech-chassis-index/spec.md
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadChassisIndex } from '../chassisIndex.server';

function catalog(models: readonly string[]): string {
  return JSON.stringify({
    version: '1',
    generatedAt: '2026-09-10',
    totalUnits: models.length,
    units: models.map((model) => ({
      id: `probe-${model.toLowerCase()}`,
      chassis: 'Probe',
      model,
      tonnage: 50,
      techBase: 'INNER_SPHERE',
      year: 3025,
    })),
  });
}

describe('loadChassisIndex', () => {
  let root: string;
  let file: string;
  let cwd: jest.SpyInstance;

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'chassis-index-'));
    const folder = join(root, 'public', 'data', 'units', 'battlemechs');
    mkdirSync(folder, { recursive: true });
    file = join(folder, 'index.json');
    cwd = jest.spyOn(process, 'cwd').mockReturnValue(root);
  });

  afterEach(() => {
    cwd.mockRestore();
    rmSync(root, { recursive: true, force: true });
  });

  it('builds once per file version and reads a changed file again', async () => {
    writeFileSync(file, catalog(['A']));
    const first = await loadChassisIndex();
    expect(await loadChassisIndex()).toBe(first);

    writeFileSync(file, catalog(['A', 'B']));
    const second = await loadChassisIndex();
    expect(second.totalVariants).toBe(2);
    expect(await loadChassisIndex()).toBe(second);
  });

  it('reports a bad or missing file, then recovers', async () => {
    await expect(loadChassisIndex()).rejects.toThrow();
    writeFileSync(file, '{');
    await expect(loadChassisIndex()).rejects.toThrow();
    writeFileSync(file, catalog(['A']));
    expect((await loadChassisIndex()).totalVariants).toBe(1);
  });
});
