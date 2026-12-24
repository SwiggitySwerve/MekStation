/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { SectionCutMode } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { pairPrint } from '../gallery/pairedPrint';
import { prepareBody } from '../gallery/prepare';
import { measuredSeat } from '../gallery/registration';
import { repairLegs } from '../gallery/repairLegs';
import { readGalleryRoster } from '../gallery/rosters';
import { seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { galleryEyes, stripMesh, StripEdits } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { countOpenSeams } from '../gallery/verifySeams';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 80;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'victor-vtr-9d';
async function regularVictor() {
  const ids = ['10d', '10s', '9a', '9a1', '9b', '9d', '9k', 'c'].map(
    (s) => 'victor-vtr-' + s,
  );
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], ids);
  const rosters = new Map<
    string,
    Awaited<ReturnType<typeof readGalleryRoster>>
  >();
  for (const key of job.body.variantIds)
    rosters.set(key, await readGalleryRoster(key, C.BIPED));
  const choice = selectGalleryPrint(job, recipes, rosters, directory);
  expect(choice.stockId).toBe(id);
  const stock = choice.stock.find((s) => s.id === id)!;
  return { job, recipes, directory, choice, stock };
}

let selected: ReturnType<typeof regularVictor> | undefined;
const load = () => (selected ??= regularVictor());
let prepared: ReturnType<typeof prepareBody> | undefined;
const assembleVictor = async () => {
  const { job, recipes, directory } = await load();
  return (prepared ??= prepareBody(job, recipes, directory, false));
};

itWithModels(
  'preserves the 9D four-well rack beside both companion guns, and gives 9A1 matching exposed shin guns',
  async () => {
    const { choice } = await load();
    const { record } = await assembleVictor();
    const roster = (suffix: string) =>
      choice.stock.find((s) => s.id === 'victor-vtr-' + suffix)!.roster.loadout;
    for (const level of LEVELS) {
      const { table } = record.levels[level];
      const { strip, cutPlan } = choice[level];
      const bodySurfaces =
        repairLegs(strip.surfaces, cutPlan!.refined, table.configuration)
          ?.surfaces ?? strip.surfaces;
      const run = (suffix: string, loss?: S) =>
        assembleCustomMount({
          tonnage: TONNAGE,
          assetId: id,
          table,
          bodySurfaces,
          level,
          loadout: roster(suffix),
          omittedSections: loss
            ? sectionSubtree(loss, table.configuration)
            : [],
        }).placements;
      const seat = (name: string) =>
        table.hardpoints.find((s) => s.id === name)!;
      const rack = seat('lt-front');
      expect(rack.podFace?.profile?.wells).toHaveLength(4);
      const single = run('9d').filter((p) => p.section === S.LEFT_TORSO);
      expect(single.map((p) => p.hardpointId)).toEqual([rack.id]);
      for (const [suffix, style] of [
        ['10s', 'machine-gun.ams.s1'],
        ['9a', 'machine-gun.s1'],
      ]) {
        const local = run(suffix).filter((p) => p.section === S.LEFT_TORSO);
        expect(local.map((p) => [p.style, p.hardpointId])).toEqual([
          ['missile.srm.s1.r4', rack.id],
          [style, 'lt-front-2'],
        ]);
        expect(
          run(suffix, S.LEFT_TORSO).some((p) => p.section === S.LEFT_TORSO),
        ).toBe(false);
      }
      const companion = seat('lt-front-2');
      const left = seat('ll-front'),
        right = seat('rl-front');
      expect(
        seatContact(measuredSeat(companion))[2] - seatContact(rack)[2],
      ).toBeGreaterThan(rack.podFace!.height * rack.anchor.rest.scale);
      // The usable shoulder plate is outboard of the printed bay.
      expect(seatContact(companion)[0]).toBeLessThan(
        seatContact(rack)[0] - rack.podFace!.width * rack.anchor.rest.scale,
      );
      expect(right.anchor.rest.scale).toBe(left.anchor.rest.scale);
      expect(seatContact(right)[1]).toBeGreaterThan(seatContact(left)[1]);
      expect(
        Math.abs(seatContact(right)[2] - seatContact(left)[2]),
      ).toBeLessThan(left.anchor.rest.scale);
      for (const mount of [companion, left, right]) {
        const [x, y, z] = seatContact(mount);
        expect(mount.anchor.rest.forward).toEqual([0, 1, 0]);
        expect(
          frontFace(stripMesh(bodySurfaces, mount.group), undefined, x, z, 1)
            .depth,
        ).toBeCloseTo(y, 4);
      }
      const guns = (loss?: S) =>
        run('9a1', loss)
          .filter((p) => p.style === 'machine-gun.s1')
          .map((p) => p.hardpointId)
          .sort();
      expect(guns()).toEqual([left.id, right.id]);
      expect(guns(S.RIGHT_SHIN)).toEqual([left.id]);
      expect(guns(S.LEFT_SHIN)).toEqual([right.id]);
    }
  },
  150_000,
);

itWithModels(
  'takes the 9D glass and tall mast with the helmet, leaving the chest and deck fittings untouched',
  async () => {
    const { choice, stock } = await load();
    for (const level of LEVELS) {
      const print = choice[level],
        body = print.strip.surfaces;
      const original = stripMesh(print.original, G.Upper),
        mesh = stripMesh(body, G.Upper);
      const glass = (m: typeof mesh) =>
        m.shells.filter((s) =>
          s.triangles.some((t) => m.materialByTriangle[t] === M.Eye),
        );
      const painted = glass(original);
      expect(painted).toHaveLength(2);
      const helmet = painted.find((s) => s.lo[2] > 40)!;
      const mast = original.shells.find((s) => s.hi[2] > 51)!;
      const fitted = witnessedShell(mesh, shellWitness(helmet))!;
      expect(glass(mesh).map((s) => s.id)).toEqual([fitted.id]);
      for (const x of [-3.1, -1.2, 0.7]) {
        const front = frontFace(mesh, undefined, x, 43.3, 1);
        expect(front.shell).toBe(fitted.id);
        expect(mesh.materialByTriangle[front.triangle!]).toBe(M.Eye);
      }
      const cuts = print.cutPlan!.refined;
      const dropped = segmentBodySurfaces(body, [S.HEAD], cuts).surfaces;
      const after = stripMesh(dropped, G.Upper);
      expect(glass(after)).toEqual([]);
      const missing = mesh.shells.filter(
        (s) => !witnessedShell(after, shellWitness(s)),
      );
      expect(missing.map(shellWitness)).toEqual(
        expect.arrayContaining([helmet, mast].map(shellWitness)),
      );
      expect(missing).toHaveLength(2);
      expect(after.shells).toHaveLength(mesh.shells.length - 2);
      for (const side of [S.LEFT_TORSO, S.RIGHT_TORSO]) {
        const flank = stripMesh(
          segmentBodySurfaces(body, sectionSubtree(side, C.BIPED), cuts)
            .surfaces,
          G.Upper,
        );
        for (const part of [helmet, mast])
          expect(witnessedShell(flank, shellWitness(part))).toBeDefined();
      }
    }
    const raw = stripMesh(choice.board.original, G.Upper);
    const edit = new StripEdits(raw);
    expect(edit.remove(raw.shells.find((s) => s.hi[2] > 51)!.triangles)).toBe(
      true,
    );
    const pair = pairPrint({
      stockId: id,
      identified: true,
      studio: choice.studio.original,
      board: edit.apply(choice.board.original),
      geometry: choice.geometry,
      roster: stock.roster,
      status: stock.status,
      variants: choice.stock.map((s) => s.status.weapons),
    });
    for (const level of LEVELS) {
      expect(galleryEyes(pair[level].strip.surfaces, G.Upper).eye).toEqual(
        galleryEyes(pair[level].original, G.Upper).eye,
      );
      expect(
        pair[level].cutPlan?.refined.find((c) => c.section === S.HEAD)?.mode,
      ).toBe(SectionCutMode.CLIP_AND_CAP);
    }
  },
  90_000,
);

itWithModels(
  'drops the Victor 9D fist independently of both lasers and removes complete forearms at each elbow',
  async () => {
    const { choice, stock } = await load();
    const { record, row } = await assembleVictor();
    expect(record.modelId).toBe(id);
    await expectListedGaps(record);
    expect(row.clear).toBe(row.variants - listedVariants(record).length);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      registration: true,
      paired: 4,
      removals: true,
      sections: true,
      custom: true,
    });
    expect(record.review).toEqual([]);
    for (const level of LEVELS) {
      const { strip, cutPlan } = choice[level];
      const { table, surfaceHash } = record.levels[level];
      const cuts = table.sectionCuts!;
      const bodySurfaces =
        repairLegs(
          strip.surfaces,
          cutPlan?.refined ?? cuts,
          table.configuration,
        )?.surfaces ?? strip.surfaces;
      expect(surfaceDigest(bodySurfaces)).toBe(surfaceHash);
      const mesh = stripMesh(bodySurfaces, G.Upper);
      // Identify the casting that backs each moved saddle by its original bore.
      const mounts = table.hardpoints
        .map(measuredSeat)
        .filter((s) => s.barrelFit);
      expect(mounts.map((s) => s.section)).toEqual([
        S.LEFT_FOREARM,
        S.RIGHT_FOREARM,
        S.LEFT_FOREARM,
      ]);
      const backing = mounts.map((seat) => {
        const [x, y, z] = seatContact(seat);
        const hit = frontFace(mesh, undefined, x, z, 1);
        expect(hit.depth).toBeCloseTo(y, 4);
        return mesh.shells[hit.shell!];
      });
      expect(backing[0]).toBe(backing[2]);
      expect(backing[0]).not.toBe(backing[1]);
      const run = (omittedSections: readonly S[]) =>
        assembleCustomMount({
          tonnage: TONNAGE,
          assetId: id,
          table,
          bodySurfaces,
          level,
          loadout: stock.roster.loadout,
          omittedSections,
        });
      const intact = run([]);
      expect(intact.placements).toHaveLength(4);
      for (const [loss, count, kept] of [
        [S.LEFT_HAND, 15, 4],
        [S.LEFT_FOREARM, 16, 2],
        [S.RIGHT_FOREARM, 1, 3],
      ] as const) {
        const selected = cuts.find((c) => c.section === loss)!;
        expect(selected.mode).toBe(SectionCutMode.REMOVE_SHELLS);
        const omitted = sectionSubtree(loss, table.configuration);
        const after = segmentBodySurfaces(bodySurfaces, omitted, cuts).surfaces;
        expect(
          countOpenSeams(
            bodySurfaces,
            after,
            cuts.filter((c) => omitted.includes(c.section)),
          ),
        ).toBe(0);
        const survivor = stripMesh(after, G.Upper);
        expect(survivor.shells).toHaveLength(mesh.shells.length - count);
        const weapons = run(omitted).placements;
        expect(weapons).toHaveLength(kept);
        expect(weapons).toEqual(
          intact.placements.filter((p) => !omitted.includes(p.section)),
        );
        for (const [i, seat] of mounts.entries()) {
          const present = witnessedShell(survivor, shellWitness(backing[i]));
          expect(!!present).toBe(!omitted.includes(seat.section));
        }
      }
    }
  },
  120_000,
);

itWithModels(
  'withholds both 9D arm plans if one mesh lacks the palm or the source is uncorroborated',
  async () => {
    const { choice, stock } = await load();
    const input = {
      stockId: id,
      identified: true,
      studio: choice.studio.original,
      board: choice.board.original,
      geometry: choice.geometry,
      roster: stock.roster,
      status: stock.status,
      variants: choice.stock.map((s) => s.status.weapons),
    };
    const mesh = stripMesh(input.board, G.Upper),
      edit = new StripEdits(mesh);
    const fist = mesh.shells.filter((s) => s.hi[0] < 0 && s.lo[1] > 10);
    expect(fist).toHaveLength(15);
    expect(edit.remove(fist.flatMap((s) => s.triangles))).toBe(true);
    const reverse = stock.status.weapons.map((w) =>
      w.location === L.LEFT_ARM ? { ...w, isRearMounted: true } : w,
    );
    for (const test of [
      { ...input, board: edit.apply(input.board) },
      { ...input, identified: false },
      { ...input, stockId: undefined },
      { ...input, status: { ...input.status, issues: 1 } },
      { ...input, status: { ...input.status, weapons: reverse } },
    ]) {
      const pair = pairPrint(test);
      for (const level of LEVELS) {
        expect(pair[level].cutPlan).toBeUndefined();
        expect(pair[level].victorSeats).toBeUndefined();
      }
    }
    for (const level of LEVELS) {
      expect(choice[level].cutPlan).toBeDefined();
      expect(choice[level].victorSeats).toEqual({
        companion: true,
        shins: true,
      });
    }
  },
  90_000,
);
