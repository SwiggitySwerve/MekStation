/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { SectionId } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';

import * as carrier from '../gallery/catapultCarrier';
import { reviewStock } from '../reviewStock';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('../gallery/catapultCarrier', () => {
  const real = jest.requireActual('../gallery/catapultCarrier');
  return {
    ...real,
    prepareCatapultCarrier: jest.fn(real.prepareCatapultCarrier),
  };
});

const id = 'catapult-cplt-k2';
const root = mkdtempSync(join(tmpdir(), 'mek-review-stock-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

it.each(['k2', 'k3', 'k5', 'h2'])(
  'selects the exact %s print, its own sockets and its own stock roster',
  async (suffix) => {
    const design = 'catapult-cplt-' + suffix;
    const prepare = jest
      .mocked(carrier.prepareCatapultCarrier)
      .mockClear()
      .mockRejectedValueOnce(new Error('Captured recipe'));
    await expect(
      reviewStock(['--variant', design, '--out', root]),
    ).rejects.toThrow('Captured recipe');
    const [[recipe, asset, stock]] = prepare.mock.calls;
    expect([recipe.id, asset.id, asset.designId, stock]).toEqual(
      Array(4).fill(design),
    );
    expect(recipe.reviewed).toEqual({
      board: asset.board.sha256,
      studio: asset.studio.sha256,
    });
  },
);

it('never silently selects a default, a different design or reviewed stock', async () => {
  for (const bad of ['unknown', 'catapult-cplt-c1', 'catapult-cplt-c1b']) {
    await expect(
      reviewStock(['--variant', bad, '--out', root]),
    ).rejects.toThrow(bad);
  }
  const args = ['--variant', id, '--out', root];
  for (const invalid of [[], ['--variant', id], [...args, '--publish']]) {
    await expect(reviewStock(invalid)).rejects.toThrow();
  }
  for (const extra of [
    ['--out', root],
    ['--variant', id],
    ['--check', '--check'],
  ]) {
    await expect(reviewStock([...args, ...extra])).rejects.toThrow(
      'Repeated option ' + extra[0],
    );
  }
  await expect(
    reviewStock(['--out', root, '--variant', 'jenner-jr7-d']),
  ).rejects.toThrow(/jenner-jr7-d/);
});

itWithModels(
  'rejects intact stock geometry after a cut even when the placement list is correct',
  async () => {
    const actual = jest.requireActual<typeof carrier>(
      '../gallery/catapultCarrier',
    );
    jest
      .mocked(carrier.prepareCatapultCarrier)
      .mockImplementationOnce(async (...args) => {
        const fit = await actual.prepareCatapultCarrier(...args);
        const studio = fit.levels.studio;
        return {
          ...fit,
          levels: {
            ...fit.levels,
            studio: {
              ...studio,
              assemble(loss = []) {
                const result = studio.assemble(loss);
                return loss[0] === SectionId.LEFT_UPPER_ARM
                  ? { ...result, surfaces: studio.stock.surfaces }
                  : result;
              },
            },
          },
        };
      });
    await expect(
      reviewStock(['--variant', id, '--out', join(root, 'bad-arm')]),
    ).rejects.toThrow(/studio invalid damaged geometry.*left-upper-arm/);
  },
  300_000,
);

itWithModels(
  'probes mixed replacement hardware on the K5 missile bays and drops only the lost side',
  async () => {
    const out = join(root, 'K5');
    const variant = 'catapult-cplt-k5';
    await reviewStock(['--out', out, '--variant', variant]);
    const report = JSON.parse(
      readFileSync(join(out, 'candidates', variant + '.json'), 'utf8'),
    );
    for (const level of LEVELS) {
      const { swap, surviving, issues } = report.levels[level];
      expect(issues).toEqual([]);
      expect(swap).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            hardpointId: 'left-pod',
            style: 'missile.lrm.s3.r20',
          }),
          expect.objectContaining({
            hardpointId: 'right-pod',
            style: 'laser.s3',
          }),
        ]),
      );
      expect(surviving).toEqual([
        expect.objectContaining({
          hardpointId: 'right-pod',
          style: 'laser.s3',
        }),
      ]);
    }
  },
  300_000,
);

itWithModels(
  'replays both original K2 pods, a swap and torso loss without changing C1',
  async () => {
    const out = join(root, 'K2'),
      args = ['--out', out, '--variant', id];
    await reviewStock(args);
    const record = JSON.parse(
      readFileSync(join(out, 'candidates', id + '.json'), 'utf8'),
    );
    expect(record).toMatchObject({ stockId: id, modelId: id, approved: false });
    expect(record.registration).toHaveLength(6);
    expect(record.registration.every((s: { issue?: string }) => !s.issue)).toBe(
      true,
    );
    for (const level of LEVELS) {
      const row = record.levels[level];
      expect(row.issues).toEqual([]);
      expect(row.placements).toHaveLength(6);
      expect(row.pieces).toHaveLength(6);
      expect(row.cuts.length).toBeGreaterThanOrEqual(7);
      expect(row.swap.map((x: { style: string }) => x.style)).not.toContain(
        'ppc.s2',
      );
      expect(row.swap).toHaveLength(2);
      expect(row.surviving).toHaveLength(1);
      expect(row.surviving[0].hardpointId).toBe('right-pod');
      const image = readFileSync(
        join(out, 'sheets', id + '.' + level + '.png'),
      );
      expect(image.readUInt32BE(16)).toBe(1500);
      expect(image.readUInt32BE(20)).toBe(680);
    }
  },
  300_000,
);
