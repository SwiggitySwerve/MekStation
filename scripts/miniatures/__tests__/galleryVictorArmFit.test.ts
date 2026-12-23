/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { barrelAxesAgree } from '../gallery/barrels';
import { registerTorsoCollars } from '../gallery/collarBounds';
import { galleryCutPlan } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { pairPrint } from '../gallery/pairedPrint';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { fitGallerySeats } from '../gallery/seats';
import { addSocketSeats } from '../gallery/sockets';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { ShellContacts } from '../gallery/stripSupports';
import list from '../mounts/missingStockGuns.json';
import {
  readMissingList,
  recordRows,
  StockGapKind,
  weaponSizeReport,
  withRosters,
} from '../weaponSizeCheck';
import { readHeldPrint } from './galleryHeldTool.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'victor-vtr-9b';
async function classicVictor() {
  const source = await readHeldPrint(id, id);
  const status = rosterStatus(source.roster, false);
  const variants = [status.weapons];
  for (const suffix of ['9a', '9a1', '9s']) {
    const other = await readGalleryRoster(
      'victor-vtr-' + suffix,
      source.geometry.configuration,
    );
    variants.push(rosterStatus(other, false).weapons);
  }
  return { ...source, identified: true, stockId: id, status, variants };
}

itWithModels(
  'removes exactly the two lowered Victor lasers and measures all four stock sockets on both prints',
  async () => {
    const input = await classicVictor(),
      pair = pairPrint(input);
    for (const level of LEVELS) {
      const raw = input[level],
        m = stripMesh(raw, G.Upper),
        { strip, paired } = pair[level];
      const base = stripGalleryWeapons(
        raw,
        input.geometry,
        input.roster.loadout,
      );
      expect(base.warnings).toEqual(['strip-unresolved:Left Arm:front:0/2']);
      expect(strip.warnings).toEqual([]);
      expect(paired).toHaveLength(4);
      const retained = stripMesh(base.surfaces, G.Upper),
        edit = new StripEdits(retained);
      expect(
        edit.remove(
          [13, 14].flatMap(
            (i) =>
              witnessedShell(retained, shellWitness(m.shells[i]))!.triangles,
          ),
        ),
      ).toBe(true);
      expect(surfaceDigest(strip.surfaces)).toBe(
        surfaceDigest(edit.apply(base.surfaces)),
      );
      const guns = paired.filter((r) => r.location === L.LEFT_ARM);
      expect(guns).toHaveLength(2);
      for (const gun of guns) {
        expect(gun.axis?.frame.forward[0]).toBeCloseTo(-0.223, 2);
        expect(gun.axis?.frame.forward[2]).toBeCloseTo(-0.553, 2);
        expect(gun.axis?.frame.up[0]).toBeCloseTo(0.24, 2);
        expect(gun.axis?.reach).toBeCloseTo(2.277, 2);
        expect(gun.axis?.width).toBeCloseTo(1.584, 2);
        expect(gun.axis?.height).toBeCloseTo(1.584, 2);
      }
      const ac = paired.find((r) => r.location === L.RIGHT_ARM)!;
      expect(ac.axis?.frame.up[0]).toBeCloseTo(-0.177, 2);
      expect(ac.axis?.frame.forward[2]).toBeCloseTo(0.003, 3);
      expect(ac.axis?.width).toBeCloseTo(3.0, 1);
      expect(ac.axis?.reach).toBeCloseTo(11.85, 1);
      expect(ac.envelope).toBeUndefined();
      const rack = paired.find((r) => r.location === L.LEFT_TORSO)!;
      expect(rack.face?.wells).toHaveLength(4);
      expect(rack.face?.frame.forward[0]).toBeCloseTo(-0.144, 2);
      expect(rack.face?.frame.forward[2]).toBeCloseTo(0.285, 2);
      expect(rack.face?.frame.up[0]).toBeGreaterThan(0.04);
      expect(rack.reach).toBeGreaterThan(0);
      expect(rack.reach).toBeLessThan(0.38);
      expect(strip.removals.find((r) => r.location === L.LEFT_TORSO)).toEqual(
        base.removals.find((r) => r.location === L.LEFT_TORSO),
      );
      const cuts = registerTorsoCollars(
        strip.surfaces,
        pair[level].cutPlan!.refined,
        paired,
        input.geometry.configuration,
      );
      const wall = cuts.find((c) => c.section === S.LEFT_TORSO)!.plane.point[0];
      expect(
        rack.cappedRack!.holes.every((h) => h.rim.every((p) => p[0] < wall)),
      ).toBe(true);
      const lost = segmentBodySurfaces(
        strip.surfaces,
        sectionSubtree(S.LEFT_TORSO, input.geometry.configuration),
        cuts,
      );
      const torso = stripMesh(lost.surfaces, G.Upper),
        links = new ShellContacts(torso);
      expect(
        torso.shells
          .filter(
            (s) =>
              s.hi[0] < 0 &&
              s.lo[2] > rack.center[2] &&
              !links.neighbors(s.id).length,
          )
          .map((s) => s.triangles.length),
      ).toEqual([]);
    }
    for (const high of pair.studio.paired.filter((r) => r.axis)) {
      const matches = pair.board.paired.filter(
        (r) => r.axis && barrelAxesAgree(high.axis!, r.axis),
      );
      expect(matches).toHaveLength(1);
    }
  },
  30000,
);

itWithModels(
  'leaves no clipped receiver shard behind when the cannon arm is destroyed',
  async () => {
    const input = await classicVictor(),
      pair = pairPrint(input);
    for (const level of LEVELS) {
      const { strip, cutPlan } = pair[level];
      const lost = segmentBodySurfaces(
        strip.surfaces,
        sectionSubtree(S.RIGHT_UPPER_ARM, input.geometry.configuration),
        cutPlan!.refined,
      );
      const mesh = stripMesh(lost.surfaces, G.Upper),
        links = new ShellContacts(mesh);
      expect(
        mesh.shells
          .filter((s) => s.lo[0] > 0 && !links.neighbors(s.id).length)
          .map((s) => s.triangles.length),
      ).toEqual([]);
    }
  },
  30000,
);

itWithModels(
  'withholds the lowered fit if a laser is absent, a facing changes or the artist is unidentified',
  async () => {
    const input = await classicVictor();
    const mesh = stripMesh(input.board, G.Upper),
      edit = new StripEdits(mesh);
    expect(edit.remove(mesh.shells[14].triangles)).toBe(true);
    const reverse = input.status.weapons.map((w) =>
      w.location === L.LEFT_ARM ? { ...w, isRearMounted: true } : w,
    );
    for (const attempt of [
      { ...input, board: edit.apply(input.board) },
      { ...input, identified: false },
      { ...input, status: { ...input.status, weapons: reverse } },
      { ...input, variants: [...input.variants, reverse] },
      { ...input, stockId: undefined },
    ]) {
      const pair = pairPrint(attempt);
      for (const level of LEVELS)
        expect(
          pair[level].paired.filter((r) => r.location === L.LEFT_ARM && r.axis),
        ).toHaveLength(0);
    }
  },
  30000,
);

itWithModels(
  'needs both measured axes and visible cuff contacts to move the primary off the elbow',
  async () => {
    const input = await classicVictor(),
      { studio } = pairPrint(input);
    const { strip, paired } = studio;
    const cuts = (
      studio.cutPlan ?? galleryCutPlan(strip.surfaces, input.geometry)
    ).refined;
    const primary = fitGallerySeats(
      strip.surfaces,
      input.geometry,
      cuts,
      strip.removals,
    ).filter((s) => s.location === L.LEFT_ARM);
    expect(primary).toHaveLength(1);
    const [a, b] = paired.filter((r) => r.location === L.LEFT_ARM);
    const trial = (roots: typeof paired) =>
      addSocketSeats(strip.surfaces, input.geometry, cuts, roots, primary);
    expect(trial([a, b]).map((s) => [s.id, s.section])).toEqual([
      ['la-front', S.LEFT_FOREARM],
      ['la-front-2', S.LEFT_FOREARM],
    ]);
    const axis = b.axis!;
    for (const bad of [
      { ...b, axis: undefined },
      {
        ...b,
        axis: {
          ...axis,
          frame: {
            ...axis.frame,
            forward: [0, 1, 0] as const,
            up: [0, 0, 1] as const,
          },
        },
      },
      {
        ...b,
        axis: {
          ...axis,
          frame: { ...axis.frame, origin: a.axis!.frame.origin },
        },
      },
    ])
      expect(trial([a, bad])).toEqual(primary);
  },
  30000,
);

itWithModels(
  'registers all four classic Victor loads and removes each gun with its own supporting section',
  async () => {
    const {
      jobs: [source],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const variantIds = ['victor-vtr-9a', 'victor-vtr-9a1', id, 'victor-vtr-9s'];
    const models = source.body.models.filter(
      (m) => m.designId && variantIds.includes(m.designId),
    );
    expect(models).toHaveLength(4);
    const job = { ...source, body: { ...source.body, models, variantIds } };
    const { record, row } = await prepareBody(job, recipes, directory, false);
    expect(record.approved).toBe(false);
    expect(record.modelId).toBe(id);
    expect(record.checks).toMatchObject({
      registration: true,
      paired: 4,
      requested: 4,
      removals: true,
      sections: true,
      custom: true,
      geometry: false,
    });
    expect(record.review).toEqual([]);
    // The list names this mech after its 9D print. Its entries for these
    // four loads hold on the 9B print too, which has one more: its left
    // torso has a single seat, and the 9A carries two guns there.
    const listed = [
      ...readMissingList(list).filter(
        (gap) =>
          gap.body === 'victor-vtr-9d' && variantIds.includes(gap.variant),
      ),
      {
        body: 'victor-vtr-9d',
        variant: 'victor-vtr-9a',
        gun: 'Machine Gun',
        location: 'Left Torso',
        kind: StockGapKind.Missing,
      },
    ];
    const { failures } = weaponSizeReport(
      await withRosters(recordRows(record)),
      listed.map((gap) => ({ ...gap, body: record.modelId })),
    );
    expect(failures).toEqual([]);
    const unclear = Array.from(new Set(listed.map((gap) => gap.variant)));
    expect(
      record.variants
        .filter((v) => !v.clear)
        .map((v) => v.stockId)
        .sort(),
    ).toEqual(unclear.sort());
    expect(row.clear).toBe(record.variants.length - unclear.length);
    const input = await classicVictor(),
      pair = pairPrint(input);
    const alt = await readGalleryRoster(
      'victor-vtr-9s',
      input.geometry.configuration,
    );
    for (const level of LEVELS) {
      const { table, surfaceHash } = record.levels[level],
        bodySurfaces = pair[level].strip.surfaces;
      expect(surfaceDigest(bodySurfaces)).toBe(surfaceHash);
      const arms = table.hardpoints.filter((s) => s.location === L.LEFT_ARM);
      expect(arms.map((s) => s.id)).toEqual(['la-front', 'la-front-2']);
      for (const seat of arms) {
        expect(seat.section).toBe(S.LEFT_FOREARM);
        expect(seat.anchor.rest.forward[2]).toBeCloseTo(-0.553, 2);
        expect(seat.barrelFit).toBeDefined();
        expect(seat.barrelFit?.estimated).toBeUndefined();
        expect(seat.barrelFit!.width * seat.anchor.rest.scale).toBeCloseTo(
          1.584,
          2,
        );
      }
      for (const [row, style] of [
        [input.roster, 'missile.srm.s1.r4'],
        [alt, 'missile.srm.s1.r6'],
      ] as const) {
        const run = (section?: S) =>
          assembleCustomMount({
            tonnage: job.body.tonnage,
            assetId: id,
            level,
            table,
            bodySurfaces,
            loadout: row.loadout,
            omittedSections: section
              ? sectionSubtree(section, table.configuration)
              : [],
          });
        const intact = run();
        expect(intact.placements).toHaveLength(4);
        expect(
          intact.placements.find((p) => p.section === S.LEFT_TORSO)?.style,
        ).toBe(style);
        for (const [section, remaining] of [
          [S.LEFT_HAND, 4],
          [S.LEFT_FOREARM, 2],
          [S.LEFT_UPPER_ARM, 2],
          [S.LEFT_TORSO, 1],
          [S.RIGHT_UPPER_ARM, 3],
        ] as const) {
          const result = run(section),
            omitted = sectionSubtree(section, table.configuration);
          expect(result.placements).toHaveLength(remaining);
          expect(result.placements).toEqual(
            intact.placements.filter((p) => !omitted.includes(p.section)),
          );
          expect(result.emptyCovers).toEqual([]);
        }
      }
    }
  },
  90000,
);
