/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IHeldTool } from '../gallery/heldTool';

import { heldAssembly } from '../gallery/heldAssembly';
import { measureLevel } from '../gallery/measure';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import {
  readGalleryRoster,
  rosterStatus,
  type IGalleryRoster,
} from '../gallery/rosters';
import { rosterWithGrip } from '../gallery/toolPrint';
import { createClearanceCheck } from '../gallery/verifyClearance';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const left = {
  location: L.LEFT_ARM,
  owner: S.LEFT_FOREARM,
  instanceId: 'left',
} as const;
const right = {
  location: L.RIGHT_ARM,
  owner: S.RIGHT_FOREARM,
  instanceId: 'right',
} as const;
const tools = [left, right].map(
  (side, i) =>
    ({
      ...side,
      level: LEVELS[0],
      modelId: 'print',
      sourceHash: 'source',
      inputHash: 'verified',
      body: [],
      tool: [],
      shell: i * 7,
      shells: Array.from({ length: 7 }, (_, k) => i * 7 + k),
      grip: IDENTITY_FRAME,
      equipmentId: 'claw' as const,
    }) satisfies IHeldTool,
);
const roster: IGalleryRoster = {
  loadout: tools.map(({ instanceId, location, equipmentId }) => ({
    instanceId,
    location,
    equipmentId,
    name: 'Claw',
    isRearMounted: false,
  })),
  warnings: ['missing-style:left', 'missing-style:right', 'fitting:antenna'],
  unresolved: [],
};

it('resolves a matched pair atomically without swallowing unrelated warnings or double counting it', () => {
  const result = rosterWithGrip(roster, tools[0], tools[1]);
  expect(result).toMatchObject({
    heldTool: 'left',
    secondTool: 'right',
    warnings: ['fitting:antenna'],
  });
  expect(rosterStatus(result, false)).toMatchObject({
    requested: 2,
    issues: 0,
    weapons: [],
  });
  expect(rosterWithGrip(result, tools[0], tools[1])).toBe(result);
  expect(rosterWithGrip(roster, tools[0])).toBe(roster);
  expect(rosterWithGrip(roster, tools[1], tools[0])).toBe(roster);
  expect(rosterWithGrip(roster, tools[0], tools[0])).toBe(roster);
  for (const edit of [
    { instanceId: 'left' },
    { equipmentId: 'lance' as const },
    { modelId: 'another' },
    { shells: tools[0].shells },
  ]) {
    expect(rosterWithGrip(roster, tools[0], { ...tools[1], ...edit })).toBe(
      roster,
    );
  }
  for (const suspect of [
    { ...roster, warnings: roster.warnings.slice(0, 1) },
    { ...roster, warnings: [...roster.warnings, 'missing-style:right'] },
    { ...roster, unresolved: ['right'] },
    { ...roster, loadout: [...roster.loadout, roster.loadout[1]] },
    ...[
      { location: L.LEFT_ARM },
      { equipmentId: 'mace' },
      { isRearMounted: true },
      { isRearMounted: undefined },
    ].map((edit) => ({
      ...roster,
      loadout: [roster.loadout[0], { ...roster.loadout[1], ...edit }],
    })),
  ])
    expect(rosterWithGrip(suspect, tools[0], tools[1])).toBe(suspect);
});

for (const [reference, model, kind, count] of [
  ['mantis-sa-mn', 'mantis-sa-mn', 'claw', 5],
  ['nyx-nx-80', 'nyx-nx-90', 'lance', 3],
] as const) {
  itWithModels(
    'recovers both ' +
      kind +
      ' assemblies on ' +
      model +
      ' and checks the physical owner of each',
    async () => {
      const { job, recipes, directory } = exactGalleryPrint(reference);
      const prepared = await prepareBody(job, recipes, directory, false);
      const { record, row } = prepared;
      const l = 'mount:recovered:' + kind + ':Left Arm@3,4',
        r = 'mount:recovered:' + kind + ':Right Arm@3,4';
      expect(record.modelId).toBe(model);
      expect(record.checks).toMatchObject({
        requested: count,
        paired: count,
        removals: true,
      });
      expect(row.removed).toBe(count);
      const listed = listedVariants(record);
      await expectListedGaps(record);
      expect(row.clear).toBe(job.body.variantIds.length - listed.length);
      expect(record.approved).toBe(false);
      verifyGalleryResult(job, JSON.parse(JSON.stringify(prepared)), false);
      for (const v of record.variants) {
        if (v.stockId === 'mantis-mts-l') {
          // Its torso lasers without a place take nothing from the lance.
          expect(v).toMatchObject({
            heldTool: 'mount:recovered:lance:Right Arm@4,5',
            clear: !listed.includes(v.stockId),
          });
          expect(v.lance?.donorId).toBe(v.stockId);
          expect(v.secondTool).toBeUndefined();
          continue;
        }
        const { loadout } = await readGalleryRoster(
          v.stockId,
          record.configuration,
        );
        const claws = loadout.filter((m) => m.equipmentId === 'claw');
        if (v.stockId === model || claws.length === 2) {
          expect(v).toMatchObject({
            heldTool: l,
            secondTool: r,
            clear: !listed.includes(v.stockId),
          });
          expect(v.warnings).not.toContain('missing-style:' + l);
          expect(v.warnings).not.toContain('missing-style:' + r);
        } else {
          expect(v.heldTool).toBeUndefined();
          expect(v.secondTool).toBeUndefined();
        }
      }
      for (const level of LEVELS) {
        const fit = record.levels[level],
          a = fit.heldTool!,
          b = fit.secondTool!;
        expect(a).toMatchObject({
          owner: left.owner,
          location: left.location,
          equipmentId: kind,
          instanceId: l,
        });
        expect(b).toMatchObject({
          owner: right.owner,
          location: right.location,
          equipmentId: kind,
          instanceId: r,
        });
        expect(a.stockHash).toBe(b.stockHash);
        expect(new Set([a.stockHash, a.emptyHash, b.emptyHash]).size).toBe(3);
        expect(new Set([a.surfaceHash, b.surfaceHash]).size).toBe(2);
        for (const tool of [a, b]) {
          expect(tool.shells).toHaveLength(kind === 'claw' ? 7 : 1);
          if (kind === 'lance') expect(tool.shaft).toEqual(expect.any(Number));
          expect(tool.lostWith).toContain(tool.owner);
          expect(tool.lostWith).toContain(
            tool === a ? S.LEFT_TORSO : S.RIGHT_TORSO,
          );
          expect(tool.lostWith).not.toContain(
            tool === a ? S.RIGHT_TORSO : S.LEFT_TORSO,
          );
          expect(tool.sourceToFit).toBeUndefined();
          expect(
            record.alignment.filter(
              (m) => m.level === level && m.instanceId === tool.instanceId,
            ),
          ).toEqual([
            expect.objectContaining({
              seat: tool.owner,
              source: 'Measured wrist rail',
              yaw: expect.any(Number),
              pitch: expect.any(Number),
              roll: expect.any(Number),
              depth: expect.any(Number),
            }),
          ]);
        }
        for (const edit of [
          { instanceId: l },
          { owner: left.owner },
          { lostWith: a.lostWith },
          { shells: a.shells, shell: a.shell },
          { shells: [-1] },
          { stockHash: b.emptyHash },
          { emptyHash: a.emptyHash },
          { surfaceHash: a.surfaceHash },
          { equipmentId: 'sword' },
          { continuousGap: 0 },
          { continuousGap: -0.1 },
          ...(kind === 'lance'
            ? [{ shaft: a.shaft }, { shaft: undefined }]
            : [{ shells: b.shells!.map(() => b.shell) }]),
        ]) {
          const bad = { ...fit, secondTool: { ...b, ...edit } };
          const altered = {
            ...record,
            levels: { ...record.levels, [level]: bad },
          };
          expect(() =>
            verifyGalleryResult(job, { ...prepared, record: altered }, false),
          ).toThrow('Wrong gallery tool');
        }
        const missing = {
          ...record,
          levels: {
            ...record.levels,
            [level]: { ...fit, secondTool: undefined },
          },
        };
        expect(() =>
          verifyGalleryResult(job, { ...prepared, record: missing }, false),
        ).toThrow();
        // A valid grip translated along the housing keeps all three angles.
        // Matching report and summary rows cannot prove the original position.
        const grip = {
          ...b.grip,
          origin: [
            b.grip.origin[0] + 0.03,
            b.grip.origin[1],
            b.grip.origin[2],
          ] as const,
        };
        for (const edit of [{ grip }, { surfaceHash: 'b'.repeat(64) }]) {
          const bad = { ...fit, secondTool: { ...b, ...edit } };
          const altered = {
            ...record,
            levels: { ...record.levels, [level]: bad },
          };
          expect(() =>
            verifyGalleryResult(job, { ...prepared, record: altered }, false),
          ).toThrow('Wrong gallery tool');
        }
        const alignment = record.alignment.map((m) =>
          m.level === level && m.instanceId === r
            ? { ...m, width: m.width! + 0.03 }
            : m,
        );
        expect(() =>
          verifyGalleryResult(
            job,
            {
              ...prepared,
              row: { ...row, alignment },
              record: { ...record, alignment },
            },
            false,
          ),
        ).toThrow('Wrong gallery tool');
      }
      for (const change of [
        { heldTool: undefined },
        { secondTool: undefined },
        { secondTool: l },
        { unresolved: [r] },
        { warnings: ['missing-style:' + r] },
      ]) {
        const variants = record.variants.map((v) =>
          v.stockId === model ? { ...v, ...change } : v,
        );
        expect(() =>
          verifyGalleryResult(
            job,
            { ...prepared, record: { ...record, variants } },
            false,
          ),
        ).toThrow('Wrong gallery tool');
      }
    },
    120000,
  );
}

itWithModels(
  'keeps the original retractable blade on the left forearm and rejects reassigned or unsupported claims',
  async () => {
    const id = 'archangel-c-ang-o-invictus';
    const { job, recipes, directory } = exactGalleryPrint(id, id);
    const result = await prepareBody(job, recipes, directory, false);
    const { record } = result;
    expect(record.modelId).toBe(id);
    expect(record.levels.studio.heldTool?.equipmentId).toBe(
      'retractable-blade',
    );
    verifyGalleryResult(job, JSON.parse(JSON.stringify(result)), false);
    for (const level of LEVELS) {
      const fit = record.levels[level],
        tool = fit.heldTool!;
      expect(tool).toMatchObject({
        owner: S.LEFT_FOREARM,
        location: L.LEFT_ARM,
        level,
      });
      expect(tool.lostWith).not.toContain(S.LEFT_HAND);
      expect(tool.lostWith).toContain(S.LEFT_FOREARM);
      expect(tool.continuousGap).toBeGreaterThan(0);
      expect(tool.sourceToFit).toBeUndefined();
      expect(fit.secondTool).toBeUndefined();
      for (const edit of [
        { owner: S.LEFT_HAND },
        { location: L.RIGHT_ARM },
        { continuousGap: 0 },
        { sourceToFit: IDENTITY_FRAME },
        { adjustment: 0.01 },
        { shell: tool.shell + 1 },
      ]) {
        const altered = {
          ...record,
          levels: {
            ...record.levels,
            [level]: { ...fit, heldTool: { ...tool, ...edit } },
          },
        };
        expect(() =>
          verifyGalleryResult(job, { ...result, record: altered }, false),
        ).toThrow('Wrong gallery tool');
      }
    }
  },
  120000,
);

itWithModels(
  'omits only the damaged claw and rejects a second overlapping or absent piece',
  async () => {
    const reference = 'mantis-sa-mn';
    const { job } = exactGalleryPrint(reference);
    const choice = await galleryPrintFixture(reference)();
    const { asset, stock, stockId, geometry } = choice;
    const input = {
      ...job,
      asset,
      geometry,
      stockId,
      views: false,
      loadouts: stock.map((s) => s.roster.loadout),
      heldInstances: stock.map((s) => s.roster.heldTool),
      secondInstances: stock.map((s) => s.roster.secondTool),
    };
    for (const level of LEVELS) {
      const print = choice[level];
      expect(print.secondTool).toBeDefined();
      const {
        record: { table },
        surfaces,
      } = await measureLevel(input, level, print);
      const a = heldAssembly(print.heldTool!, table, surfaces);
      const b = heldAssembly(print.secondTool!, table, surfaces);
      const full = b.attach(a.attach(surfaces));
      const clearance = createClearanceCheck(surfaces, level, {
        tonnage: job.body.tonnage,
      });
      expect(clearance.check([], full, [a, b])).toEqual([]);
      expect(clearance.check([], a.attach(surfaces), [a, b])).toContain(
        'placement:mesh-count',
      );
      const overlap = { ...a, key: b.key };
      expect(
        clearance.check([], a.attach(a.attach(surfaces)), [a, overlap]),
      ).toContain('collision:' + a.key + '/' + b.key);
      expect(clearance.check([], full, [a, { ...b, key: a.key }])).toContain(
        'duplicate:' + a.key,
      );
      for (const [destroyed, survivor] of [
        [S.LEFT_FOREARM, b],
        [S.LEFT_TORSO, b],
        [S.RIGHT_FOREARM, a],
        [S.RIGHT_TORSO, a],
      ] as const) {
        const omitted = sectionSubtree(destroyed, table.configuration);
        const damaged = b.attach(a.attach(surfaces, omitted), omitted);
        expect(surfaceDigest(damaged)).toBe(
          surfaceDigest(merge([...surfaces, ...survivor.mesh])),
        );
      }
    }
  },
  120000,
);
