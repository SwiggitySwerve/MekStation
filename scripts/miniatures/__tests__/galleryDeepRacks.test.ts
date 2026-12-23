/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  applyFrame,
  IDENTITY_FRAME,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SECTION_TREE,
  SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryGeometry, IRemoval } from '../gallery/types';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster } from '../gallery/rosters';
import { fitGallerySeats, seatContact } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { addSocketSeats } from '../gallery/sockets';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { StockGapKind } from '../weaponSizeCheck';
import { expectListedGaps, listedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'mad-cat-iii-x';

it('adds independent lower contacts only for two complete shoulder plates', () => {
  const body = [G.Lower, G.Upper].map((group) => {
    const box = new BoxGeometry(26, 6, 25).translate(
      0,
      0,
      group === G.Lower ? 12.5 : 37.5,
    );
    return {
      group,
      material: M.Armor,
      positions: Float32Array.from(box.getAttribute('position').array),
      normals: Float32Array.from(box.getAttribute('normal').array),
      indices: Uint32Array.from(box.getIndex()!.array),
    };
  });
  const geometry: IGalleryGeometry = {
    configuration: C.BIPED,
    waist: 50,
    cockpit: [0, 4, 75, 4, 2],
    rigid: false,
    sections: SECTION_TREE.map((n) => n.id),
  };
  const cuts = [-1, 1].map(
    (sign): ISectionCut => ({
      section: sign < 0 ? SectionId.LEFT_TORSO : SectionId.RIGHT_TORSO,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [sign * 4, 0, 0], normal: [sign, 0, 0] },
    }),
  );
  const pair = [-1, 1].map(
    (sign): IRemoval => ({
      location: sign < 0 ? L.LEFT_TORSO : L.RIGHT_TORSO,
      rear: false,
      kind: 'wells',
      width: 6,
      height: 5,
      openings: 6,
      reach: 0.6,
      removedTriangles: 96,
      capTriangles: 24,
      center: [sign * 8, 3, 45],
      face: {
        frame: { ...IDENTITY_FRAME, origin: [sign * 8, 3.6, 45] },
        width: 6,
        height: 5,
        outline: [
          [-3, -2.5],
          [3, -2.5],
          [3, 2.5],
          [-3, 2.5],
        ],
        wells: [-2, 0, 2].flatMap((x) =>
          [-1, 1].map((z) => ({ x, z, radius: 0.6 })),
        ),
      },
    }),
  );
  const initial = fitGallerySeats(body, geometry, cuts, pair);
  const extras = (rows: IRemoval[]) =>
    addSocketSeats(body, geometry, cuts, rows, initial).slice(initial.length);
  const neighbors = extras(pair);
  expect(neighbors).toHaveLength(2);
  for (const seat of neighbors) {
    expect(seatContact(seat)[2]).toBeLessThan(42.5);
    expect(seat.podFace).toBeUndefined();
    expect(seat.barrelFit).toBeUndefined();
  }
  for (const invalid of [
    { ...pair[0], openings: 5 },
    { ...pair[0], rear: true },
    { ...pair[0], face: { ...pair[0].face!, projected: true as const } },
    { ...pair[0], reach: undefined },
    { ...pair[0], reach: -0.5 },
  ])
    expect(extras([invalid, pair[1]])).toEqual([]);
});

async function loadPrint() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const roster = await readGalleryRoster(id, C.BIPED);
  const pick = selectGalleryPrint(
    job,
    recipes,
    new Map([[id, roster]]),
    directory,
  );
  return { roster, pick };
}

itWithModels(
  'closes all forty deep shoulder tubes at their own rims on both Mad Cat III meshes',
  async () => {
    const { pick } = await loadPrint();
    expect(pick.score).toMatchObject({
      paired: 6,
      requested: 10,
      identified: false,
    });
    for (const { original, strip, paired } of [pick.studio, pick.board]) {
      const artist = stripMesh(original, G.Upper);
      const capped = stripMesh(strip.surfaces, G.Upper);
      const plates = paired.filter((r) => r.openings);
      expect(plates.map((r) => r.location).sort()).toEqual([
        L.LEFT_TORSO,
        L.RIGHT_TORSO,
      ]);
      for (const r of plates) {
        expect(r).toMatchObject({
          kind: 'wells',
          openings: 20,
          removedTriangles: 320,
          capTriangles: 80,
        });
        expect(r.face?.wells).toHaveLength(20);
        expect(r.face!.width).toBeCloseTo(6.32, 2);
        expect(r.face!.height).toBeCloseTo(6.32, 2);
        expect(r.face!.frame.forward).toEqual([0, 1, 0]);
        expect(r.face!.frame.origin[1]).toBeCloseTo(-1.066, 2);
        expect(r.reach).toBeCloseTo(0.764, 2);
        for (const w of r.face!.wells!) {
          const [x, , z] = applyFrame(r.face!.frame, [w.x, 0, w.z]);
          expect(frontFace(artist, undefined, x, z, 1).depth).toBeCloseTo(
            -4.394,
            2,
          );
          expect(frontFace(capped, undefined, x, z, 1).depth).toBeCloseTo(
            -1.83,
            1,
          );
        }
        expect(strip.warnings).toContain(
          'strip-unresolved:' + r.location + ':front:0/2',
        );
      }
    }
  },
  60000,
);

itWithModels(
  'keeps a missing, split, rear or competing launcher unresolved on both shoulders',
  async () => {
    const { roster, pick } = await loadPrint();
    const left = roster.loadout.find(
      (m) => m.instanceId === 'mount:Left Torso:lrm-20:0',
    )!;
    const others = roster.loadout.filter((m) => m !== left);
    const pair = { ...left, name: 'LRM 10', equipmentId: 'lrm-10' };
    for (const rows of [
      others,
      [...others, pair, { ...pair, instanceId: 'another' }],
      [...others, { ...left, isRearMounted: true }],
      [...roster.loadout, { ...left, location: L.LEFT_ARM, instanceId: 'arm' }],
    ]) {
      const result = stripGalleryWeapons(
        pick.studio.original,
        pick.geometry,
        rows,
      );
      expect(result.removals.filter((r) => r.openings)).toEqual([]);
    }
  },
  60000,
);

itWithModels(
  'seats each LRM 20 alone at the measured shoulder lip and keeps the two lasers off its face',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 6,
      requested: 10,
      custom: true,
      registration: true,
    });
    await expectListedGaps(record);
    for (const level of [record.levels.studio, record.levels.board]) {
      expect(level.sectionIssues).toEqual([]);
      expect(level.registrationIssues).toEqual([]);
      for (const side of [
        SectionId.LEFT_UPPER_ARM,
        SectionId.RIGHT_UPPER_ARM,
      ]) {
        const arm = level.table.sectionCuts?.find((c) => c.section === side);
        expect(arm?.bounds?.hi[2]).toBeCloseTo(40.036, 2);
        expect(Math.abs(arm!.plane.point[0])).toBeGreaterThan(12.8);
      }
      for (const side of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
        const seat = level.table.hardpoints.find(
          (s) => s.location === side && s.podFace,
        );
        expect(seat?.podFace?.profile?.wells).toHaveLength(20);
        expect(seat!.podFace!.width * seat!.anchor.rest.scale).toBeCloseTo(
          6.32,
          2,
        );
        const related = level.stockPlacements.filter((p) =>
          p.instanceId.startsWith('mount:' + side + ':'),
        );
        const lost = listedGaps(record).filter(
          (gap) =>
            gap.variant === id &&
            gap.location === side &&
            gap.kind === StockGapKind.Missing,
        );
        expect(related).toHaveLength(3 - lost.length);
        expect(
          related
            .filter((p) => p.hardpointId === seat!.id)
            .map((p) => p.instanceId),
        ).toEqual(['mount:' + side + ':lrm-20:0']);
      }
    }
  },
  60000,
);
