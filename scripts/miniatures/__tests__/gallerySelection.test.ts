/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { ChassisSource } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from '../gallery/types';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { prepareBody } from '../gallery/prepare';
import { pairedRemovals } from '../gallery/registration';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import {
  completeRemoval,
  preferPrint,
  selectGalleryPrint,
} from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { fitVariantAttachment } from '../gallery/variantAttachment';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.mock('../gallery/measure', () => ({ measureLevel: jest.fn() }));
jest.mock('../gallery/variantAttachment', () => {
  const real = jest.requireActual<
    typeof import('../gallery/variantAttachment')
  >('../gallery/variantAttachment');
  return {
    ...real,
    fitVariantAttachment: jest.fn(real.fitVariantAttachment),
  };
});
jest.mock('../gallery/inputs', () => {
  const real =
    jest.requireActual<typeof import('../gallery/inputs')>('../gallery/inputs');
  return { ...real, readGalleryLevel: jest.fn(real.readGalleryLevel) };
});
jest.mock('../gallery/rosters', () => {
  const real =
    jest.requireActual<typeof import('../gallery/rosters')>(
      '../gallery/rosters',
    );
  return { ...real, readGalleryRoster: jest.fn(real.readGalleryRoster) };
});
jest.mock('../gallery/strip', () => {
  const real =
    jest.requireActual<typeof import('../gallery/strip')>('../gallery/strip');
  return { ...real, stripGalleryWeapons: jest.fn(real.stripGalleryWeapons) };
});

function root(x: number, location = L.LEFT_ARM, rear = false): IRemoval {
  return {
    location,
    kind: 'shell',
    rear,
    center: [x, 0, 4],
    width: 2,
    height: 2,
    removedTriangles: 42,
    capTriangles: 0,
  };
}
describe('gallery print selection', () => {
  it('requires a labeled and confirmed empty roster to count a print with nothing to strip', () => {
    const empty = {
      modelId: 'cargo',
      identified: true,
      requested: 0,
      paired: 0,
      issues: 0,
    };
    const known = { ...empty, unarmed: true };
    expect(completeRemoval(empty)).toBe(false);
    expect(completeRemoval(known)).toBe(true);
    expect(completeRemoval({ ...known, identified: false })).toBe(false);
    expect(completeRemoval({ ...known, issues: 1 })).toBe(false);
    expect(preferPrint(known, { ...empty, requested: 3, paired: 2 })).toBe(
      true,
    );
  });
  itWithModels(
    'retains the intact artist surfaces of a maker-labeled, manifest-confirmed empty Celerity',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['celerity-clr-02-x-d']);
      const rosters = new Map();
      for (const id of job.body.variantIds)
        rosters.set(id, await readGalleryRoster(id, MechConfiguration.QUAD));
      const pick = selectGalleryPrint(job, recipes, rosters, directory);
      expect(pick.score).toMatchObject({
        identified: true,
        unarmed: true,
        requested: 0,
        paired: 0,
        issues: 0,
      });
      expect(job.body.emptyRosterIds).toContain(pick.stockId);
      expect(pick.asset.designId).toBe(pick.stockId);
      expect(pick.stockId).not.toBe('celerity-clr-05-x');
      for (const { original, strip } of [pick.studio, pick.board]) {
        expect(strip.surfaces).toBe(original);
        expect(strip.warnings).toEqual([]);
      }
    },
    60000,
  );
  it('will not pair a barrel or a different rack with a nearby launcher', () => {
    const rack = { ...root(-10), openings: 9 };
    expect(pairedRemovals([rack], [root(-10)]).size).toBe(0);
    expect(pairedRemovals([rack], [{ ...rack, openings: 6 }]).size).toBe(0);
    expect(pairedRemovals([rack], [{ ...root(-10.1), openings: 9 }]).size).toBe(
      1,
    );
  });
  it('pairs removal positions one-to-one across detail levels, respecting location, facing, scale and repetitions', () => {
    const a = [root(-10), root(-5)];
    expect(pairedRemovals(a, [root(-5.1), root(-9.85)]).size).toBe(2);
    expect(pairedRemovals(a, [root(-5), root(-4.95)]).size).toBe(1);
    expect(
      pairedRemovals(a, [root(-5, L.RIGHT_ARM), root(-10, L.LEFT_ARM, true)])
        .size,
    ).toBe(0);
    expect(pairedRemovals(a, [root(-15), root(-4.9)]).size).toBe(1);
  });
  it('prefers a complete identified alternate over partial or ambiguous removal, keeping the default on ties', () => {
    const first = {
      modelId: 'default',
      requested: 4,
      paired: 3,
      identified: true,
      issues: 1,
    };
    const second = {
      ...first,
      modelId: 'known',
      requested: 2,
      paired: 2,
      issues: 0,
    };
    expect(preferPrint(second, first)).toBe(true);
    expect(preferPrint({ ...second, modelId: 'other' }, second)).toBe(false);
    expect(preferPrint({ ...first, paired: 4 }, second)).toBe(false);
    expect(
      preferPrint(
        { ...first, paired: 4, identified: false, issues: 0 },
        second,
      ),
    ).toBe(false);
    expect(preferPrint({ ...second, requested: 0, paired: 0 }, first)).toBe(
      false,
    );
  });
  it('prefers a labeled partial removal over an unidentified apparent match', () => {
    const first = {
      modelId: 'unknown',
      requested: 3,
      paired: 3,
      identified: false,
      issues: 0,
    };
    expect(
      preferPrint(
        { ...first, modelId: 'known', identified: true, paired: 1, issues: 1 },
        first,
      ),
    ).toBe(true);
  });
});

describe('fitting the available artist appearances', () => {
  const first = 'catapult-ii-cplt-l7',
    second = 'catapult-ii-cplt-l7l';
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([first]);
  const laser = {
    instanceId: 'laser',
    name: 'Medium Laser',
    equipmentId: 'medium-laser',
    location: L.LEFT_ARM,
    isRearMounted: false,
  };
  const roster = { loadout: [laser], warnings: [], unresolved: [] };
  const read = jest.mocked(readGalleryLevel);
  const fit = jest.mocked(measureLevel);
  const strip = jest.mocked(stripGalleryWeapons);
  const complete = { surfaces: [], removals: [root(-5)], warnings: [] };
  function partialAlternative() {
    strip
      .mockReturnValueOnce(complete)
      .mockReturnValueOnce(complete)
      .mockReturnValue({
        surfaces: [],
        removals: [],
        warnings: ['fused:laser'],
      });
  }
  const run = () => prepareBody(job, recipes, directory, false);
  it.each([
    ['more wells on the print', [28, 20], 1],
    ['two claims on the same bay', [20, 20], 1],
    ['two separate compatible banks', [20, 5], 2],
  ] as const)(
    'keeps measured removals distinct from the matching stock count for %s',
    (_case, openings, expected) => {
      const asset = { ...job.asset, designId: undefined };
      strip.mockReturnValue({
        ...complete,
        removals: openings.map((n, i) => ({
          ...root(-5 - i * 3),
          openings: n,
        })),
      });
      const loadout = [20, 5].map((n) => ({
        ...laser,
        name: 'LRM ' + n,
        equipmentId: 'lrm-' + n,
        instanceId: 'rack-' + n,
      }));
      const pick = selectGalleryPrint(
        { body: { ...job.body, models: [asset] }, asset },
        recipes,
        new Map([[first, { ...roster, loadout }]]),
        directory,
      );
      expect(pick.score).toMatchObject({
        identified: false,
        requested: 2,
        paired: expected,
      });
      expect(pick.studio.paired.map((r) => r.openings)).toEqual(openings);
      expect(pick.board.paired.map((r) => r.openings)).toEqual(openings);
      expect(completeRemoval(pick.score)).toBe(false);
    },
  );
  const failures = new Map<string, string[]>();
  beforeEach(() => {
    failures.clear();
    jest.mocked(readGalleryRoster).mockResolvedValue(roster);
    read.mockClear().mockReturnValue([]);
    strip.mockReturnValue(complete);
    fit
      .mockClear()
      .mockImplementation(
        async ({ asset, geometry, loadouts }, level, { strip }) => {
          const reasons =
            level === MountLevel.Board ? (failures.get(asset.id) ?? []) : [];
          const errors = (prefix: string) =>
            reasons.filter((r) => r.startsWith(prefix));
          return {
            surfaces: strip.surfaces,
            record: {
              input: asset[level],
              surfaceHash: asset.sourceHash,
              table: {
                version: 1,
                source: ChassisSource.GALLERY_CANDIDATE,
                configuration: geometry.configuration,
                chassisId: asset.id,
                sections: geometry.sections,
                joints: [],
                hardpoints: [],
              },
              removals: strip.removals,
              warnings: strip.warnings,
              repairs: [],
              moved: [],
              adjustedCuts: [],
              issues: errors('table:'),
              probeIssues: errors('probe:'),
              customIssues: errors('custom:'),
              sectionIssues: errors('cut:'),
              registrationIssues: errors('seat-collar:'),
              customLoadout: [],
              stockPlacements: [],
              damage: { omittedSections: [], lost: [], surviving: [] },
            },
            stockIssues: loadouts.map((_, i) => [
              ...errors('stock:' + i),
              ...(i ? errors('missing:') : []),
            ]),
            stockBacks: loadouts.map(() => []),
            unsuited: [],
            customPlacements: [],
            png: undefined,
          };
        },
      );
  });
  afterAll(() => {
    read.mockImplementation(
      jest.requireActual('../gallery/inputs').readGalleryLevel,
    );
    jest
      .mocked(readGalleryRoster)
      .mockImplementation(
        jest.requireActual('../gallery/rosters').readGalleryRoster,
      );
    jest
      .mocked(stripGalleryWeapons)
      .mockImplementation(
        jest.requireActual('../gallery/strip').stripGalleryWeapons,
      );
  });
  it.each([
    'seat-collar:left-arm',
    'cut:open',
    'probe:blocked',
    'custom:floating',
    'table:invalid',
    'stock:1',
  ])(
    'retries a complete removal after a board %s failure, retaining its evidence',
    async (issue) => {
      failures.set(first, [issue]);
      const { record, row } = await run();
      expect(record.modelId).toBe(second);
      expect(record.defaultModel).toBe(first);
      expect(record.sourceHash).toBe(job.body.models[1].sourceHash);
      expect(record.approved).toBe(false);
      expect(record.checks.geometry).toBe(true);
      expect(row).toMatchObject({
        stockId: second,
        modelId: second,
        clear: 2,
        issues: [],
      });
      expect(record.considered).toMatchObject([
        {
          modelId: first,
          paired: 1,
          fit: {
            geometry: false,
            issues: [
              issue.startsWith('stock:')
                ? second + ':board:' + issue
                : 'board:' + issue,
            ],
          },
        },
        { modelId: second, paired: 1, fit: { geometry: true, issues: [] } },
      ]);
      expect(
        fit.mock.calls.map(([input, level]) => [input.asset.id, level]),
      ).toEqual([
        [first, 'studio'],
        [first, 'board'],
        [second, 'studio'],
        [second, 'board'],
      ]);
    },
  );
  it.each([
    ['studio', ['studio', 'studio', 'board']],
    ['board', ['studio', 'board', 'studio', 'board']],
  ])(
    'measures both levels again without the lens a %s gun hovers at',
    async (at, order) => {
      const plain = fit.getMockImplementation()!;
      fit.mockImplementation(async (input, level, ...rest) => ({
        ...(await plain(input, level, ...rest)),
        unsuited:
          level === at && !input.lensless?.includes('chest') ? ['chest'] : [],
      }));
      expect((await run()).record.modelId).toBe(first);
      expect(fit.mock.calls.map(([, level]) => level)).toEqual(order);
      const passes = fit.mock.calls.map(([input]) => input.lensless);
      expect(passes.slice(0, -2).flat()).toEqual([]);
      expect(passes.slice(-2)).toEqual([['chest'], ['chest']]);
    },
  );
  it('stops where a gun hovers although it passed over the lens', async () => {
    const plain = fit.getMockImplementation()!;
    fit.mockImplementation(async (...args) => ({
      ...(await plain(...args)),
      unsuited: ['chest'],
    }));
    await expect(run()).rejects.toThrow('chest is unsuited without a lens');
    expect(fit).toHaveBeenCalledTimes(2);
  });
  it('records the hanging guns of each level, but for those a fitting holds', async () => {
    const hangs = (level: MountLevel) =>
      ['chest', 'pod', 'arm'].map((seat, i) => ({
        gun: ['laser', 'rack', 'blade'][i],
        seat,
        gap: level === MountLevel.Studio ? 1 : 2,
        open: false,
      }));
    const plain = fit.getMockImplementation()!;
    fit.mockImplementation(async (input, level, ...rest) => ({
      ...(await plain(input, level, ...rest)),
      stockBacks: input.loadouts.map(() => hangs(level)),
    }));
    // The second variant's fitting holds one of them by seat, one by gun.
    const status = rosterStatus(roster, false);
    jest
      .mocked(fitVariantAttachment)
      .mockReturnValueOnce(undefined)
      .mockReturnValueOnce({
        roster,
        status,
        studio: [],
        board: [],
        own: ['pod', 'blade'],
        evidence: {},
      });
    const { variants } = (await run()).record;
    const [studio, board] = [MountLevel.Studio, MountLevel.Board].map(hangs);
    expect(variants.map((v) => v.hanging)).toEqual([
      { studio, board },
      { studio: studio.slice(0, 1), board: board.slice(0, 1) },
    ]);
    expect(variants.every((v) => v.clear)).toBe(true);
  });
  it('stops at a passing default and skips retries for unresolved equipment alone', async () => {
    expect((await run()).record.checks.geometry).toBe(true);
    expect(read).toHaveBeenCalledTimes(2);
    read.mockClear();
    jest
      .mocked(readGalleryRoster)
      .mockResolvedValueOnce(roster)
      .mockResolvedValueOnce({
        ...roster,
        warnings: ['missing-style:sword', 'unknown-facing:laser-2'],
        unresolved: ['laser-2'],
      });
    const { row, record } = await run();
    expect(record.checks.geometry).toBe(false);
    expect(row.clear).toBe(1);
    expect(record.variants[1].unresolved).toEqual(['laser-2']);
    expect(record.considered).toHaveLength(1);
    expect(read).toHaveBeenCalledTimes(2);
  });
  it('tries the default first, skips unlabeled prints, and stops at the first clear alternative', async () => {
    failures.set(first, ['cut:open']);
    const [original, alternate] = job.body.models;
    const unmarked = { ...original, id: 'unmarked', designId: undefined };
    const later = { ...original, id: 'after-pass' };
    const models = [unmarked, alternate, original, later];
    const { record } = await prepareBody(
      { ...job, body: { ...job.body, models } },
      recipes,
      directory,
      false,
    );
    expect(record.modelId).toBe(second);
    expect(read.mock.calls.map(([asset]) => asset.id)).toEqual([
      first,
      first,
      second,
      second,
    ]);
    expect(record.considered.map((s) => s.modelId)).toEqual([first, second]);
  });
  it('measures only the best partial when none pair and retains the other removal scores', async () => {
    const unmarked = { ...job.asset, designId: undefined };
    const models = [unmarked, job.body.models[1]];
    partialAlternative();
    const { record } = await prepareBody(
      { body: { ...job.body, models }, asset: unmarked },
      recipes,
      directory,
      false,
    );
    expect(record.modelId).toBe(second);
    expect(record.considered).toMatchObject([
      { modelId: first, identified: false, paired: 1 },
      {
        modelId: second,
        identified: true,
        paired: 0,
        fit: { geometry: false },
      },
    ]);
    expect(record.checks.removals).toBe(false);
    expect(record.review).toContain('strip-paired:0/1');
    expect(fit).toHaveBeenCalledTimes(2);
  });
  it('scores a partial alternative after a failed fully stripped fit without fitting it', async () => {
    failures.set(first, ['cut:open']);
    partialAlternative();
    const { record } = await run();
    expect(record.modelId).toBe(first);
    expect(record.considered).toMatchObject([
      { modelId: first, paired: 1, fit: { blocked: ['sections'] } },
      { modelId: second, paired: 0, issues: 2 },
    ]);
    expect(record.considered[1]).not.toHaveProperty('fit');
    expect(fit).toHaveBeenCalledTimes(2);
  });
  it('keeps the earlier fit on ties or newly broken checks and records both outcomes', async () => {
    failures.set(first, ['cut:open', 'stock:0']);
    for (const later of [['cut:split', 'stock:0'], ['seat-collar:left-arm']]) {
      failures.set(second, later);
      const { record } = await run();
      expect(record.modelId).toBe(first);
      expect(record.considered).toHaveLength(2);
      expect(record.considered[1]).toMatchObject({
        modelId: second,
        fit: { geometry: false },
      });
    }
  });
  it.each(['seat-collar:left-arm', 'cut:open'])(
    'never lets a print with a %s failure win over a sound one with other gaps',
    async (fault) => {
      const gaps = ['custom:floating', 'stock:0', 'stock:1'];
      failures.set(first, [fault]);
      failures.set(second, gaps);
      expect((await run()).record.modelId).toBe(second);
      failures.set(first, gaps);
      failures.set(second, [fault]);
      expect((await run()).record.modelId).toBe(first);
    },
  );
  it('keeps a sound print whose variant only lacks a full-size spot, and records the gap', async () => {
    const gap = 'missing:mount:Left Torso:srm-4:0';
    failures.set(first, [gap]);
    const { record, row } = await run();
    expect(record.modelId).toBe(first);
    expect(record.checks.geometry).toBe(false);
    expect(row.issues).toEqual([second + ':board:' + gap]);
    expect(read.mock.calls.map(([asset]) => asset.id)).toEqual([first, first]);
  });
  it('retains a strict improvement even if a section still fails', async () => {
    failures.set(first, ['cut:open', 'stock:0']);
    failures.set(second, ['cut:open']);
    const { record } = await run();
    expect(record.modelId).toBe(second);
    expect(record.checks.geometry).toBe(false);
    expect(record.checks.sections).toBe(false);
  });
  it('propagates a corrupt alternate instead of discarding a failed input', async () => {
    failures.set(first, ['cut:open']);
    read.mockImplementation((asset, level) => {
      if (asset.id === second && level === 'board')
        throw Error('wrong SHA-256 for ' + asset.id);
      return [];
    });
    await expect(run()).rejects.toThrow('wrong SHA-256 for ' + second);
  });
});
