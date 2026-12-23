/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { IDENTITY_FRAME } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  ChassisSource,
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  SectionCutMode,
  SeatRole,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionTreeForConfiguration,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { matchesBarrel } from '../gallery/barrels';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { pairedHullBarrel, confirmTurretAxis } from '../gallery/quadHullBarrel';
import { pairedRemovals } from '../gallery/registration';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { expectListedBuild } from './listedBuild.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const thigh = {
  mode: SectionCutMode.CLIP_AND_CAP,
  group: G.Lower,
  clipBounds: true,
  plane: { point: [0, 0, 16], normal: [0, 0, -1] },
};
const visor = {
  ...thigh,
  section: S.HEAD,
  plane: { point: [0, 18, 23], normal: [0, 1, 0] },
  bounds: { lo: [-4, -15, 22], hi: [4, 25, 27] },
};
const legCuts = [
  {
    ...thigh,
    section: S.FRONT_LEFT_THIGH,
    bounds: { lo: [-13, 3, 0], hi: [0, 25, 27] },
  },
  {
    ...thigh,
    section: S.FRONT_RIGHT_THIGH,
    bounds: { lo: [0, 3, 0], hi: [13, 25, 27] },
  },
];
const anchor = {
  kind: HardpointAnchorKind.SEAT,
  seatId: 'ct-front',
  rest: { ...IDENTITY_FRAME, origin: [0, 13, 19] },
};
const seat = {
  id: 'ct-front',
  section: S.CENTER_TORSO,
  location: L.CENTER_TORSO,
  facing: HardpointFacing.FRONT,
  group: G.Lower,
  role: SeatRole.PRIMARY,
  customOnly: true,
  anchor,
  barrelFit: { width: 1.5, height: 1.5, front: 7 },
};
const candidate = {
  version: 1,
  chassisId: 'fixture',
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: C.QUAD,
  sectionCuts: [visor, ...legCuts],
  sections: sectionTreeForConfiguration(C.QUAD).map((n) => n.id),
  joints: [],
  hardpoints: [seat],
};
function groupError(hp: unknown, patch: Record<string, unknown> = {}) {
  return hardpointTableErrors({
    ...candidate,
    hardpoints: [hp],
    ...patch,
  }).some((e) => e.includes('requires group'));
}
describe('fixed center barrel under a quad turret', () => {
  it('binds only a measured front center bore between the thighs and fixed visor', () => {
    expect(hardpointTableErrors(candidate)).toEqual([]);
    expect(groupError({ ...seat, group: G.Upper })).toBe(true);
  });
  it('keeps the upper group requirement for other hulls, estimates and conflicting cuts', () => {
    for (const patch of [
      { configuration: C.BIPED },
      { configuration: C.QUADVEE },
      { source: ChassisSource.PREPARED_BODY },
      { sectionCuts: legCuts },
      { sectionCuts: [visor, legCuts[0]] },
      { sectionCuts: [visor, ...legCuts, visor] },
      { sectionCuts: [{ ...visor, group: G.Upper }, ...legCuts] },
      {
        sectionCuts: [
          { ...visor, plane: { ...visor.plane, normal: [1, 1, 0] } },
          ...legCuts,
        ],
      },
      {
        sectionCuts: [
          { ...visor, bounds: { ...visor.bounds, lo: [2, 0, 22] } },
          ...legCuts,
        ],
      },
      {
        sectionCuts: [
          visor,
          { ...legCuts[0], plane: { ...thigh.plane, normal: [1, 0, -1] } },
          legCuts[1],
        ],
      },
      { sectionCuts: [{ ...visor, plane: null }, ...legCuts] },
      { sectionCuts: [null, ...legCuts] },
      { sectionCuts: [visor, { ...legCuts[0], plane: null }, legCuts[1]] },
    ])
      expect(groupError(seat, patch)).toBe(true);
    for (const change of [
      { facing: HardpointFacing.REAR },
      { location: L.RIGHT_TORSO },
      { barrelFit: undefined },
      { barrelFit: { ...seat.barrelFit, estimated: true } },
      { anchor: null },
      { anchor: { ...anchor, rest: null } },
      { barrelFit: { ...seat.barrelFit, width: null } },
    ])
      expect(groupError({ ...seat, ...change })).toBe(true);
  });
  it('rejects a barrel crossing the visor, legs or outer hull', () => {
    for (const origin of [
      [0, 13, 21.5],
      [0, 13, 16.5],
      [2, 13, 19],
      [0, -13, 19],
      [0, 23, 19],
    ]) {
      expect(
        groupError({
          ...seat,
          anchor: { ...anchor, rest: { ...anchor.rest, origin } },
        }),
      ).toBe(true);
    }
  });
  itWithModels(
    'matches all three BLF-40 Light PPCs and preserves the lower cockpit, contact and damage behavior',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['blue-flame-blf-21']);
      const rosters = new Map<string, IGalleryRoster>();
      for (const id of job.body.variantIds)
        rosters.set(id, await readGalleryRoster(id, C.QUAD));
      const choice = selectGalleryPrint(job, recipes, rosters, directory);
      expect(choice.score).toMatchObject({
        modelId: 'blue-flame-blf-40',
        paired: 4,
        requested: 4,
        issues: 0,
      });
      const { asset, geometry, stockId, stock } = choice;
      const { roster, status } = stock.find((v) => v.id === stockId)!;
      const high = stripGalleryWeapons(
        choice.studio.original,
        geometry,
        roster.loadout,
      );
      const low = stripGalleryWeapons(
        choice.board.original,
        geometry,
        roster.loadout,
      );
      expect(
        pairedHullBarrel(high, low, { ...geometry, rigid: true }, status),
      ).toBeUndefined();
      expect(
        pairedHullBarrel(high, low, geometry, { ...status, issues: 1 }),
      ).toBeUndefined();
      expect(
        pairedHullBarrel(high, low, geometry, {
          ...status,
          weapons: status.weapons.filter((w) => w.location !== L.RIGHT_TORSO),
        }),
      ).toBeUndefined();
      const missing = {
        ...low,
        removals: low.removals.filter((r) => r.location !== L.LEFT_TORSO),
      };
      expect(pairedHullBarrel(high, missing, geometry, status)).toBeUndefined();
      const noVisor = {
        ...low,
        surfaces: low.surfaces.map((s) =>
          s.material === M.Eye ? { ...s, material: M.Armor } : s,
        ),
      };
      expect(pairedHullBarrel(high, noVisor, geometry, status)).toBeUndefined();
      const pairs = pairedRemovals(high.removals, low.removals);
      const left = low.removals.find((r) => r.location === L.LEFT_TORSO)!;
      const mate = pairs.get(left)!;
      const confirm = (
        map: typeof pairs,
        original: typeof low.surfaces,
        stripped: typeof low.surfaces,
      ) => confirmTurretAxis(left, mate, map, original, stripped);
      expect(confirm(pairs, choice.board.original, low.surfaces)).toBe(
        mate.axis,
      );
      expect(
        confirm(new Map([[left, mate]]), choice.board.original, low.surfaces),
      ).toBeUndefined();
      expect(confirm(pairs, low.surfaces, low.surfaces)).toBeUndefined();
      expect(
        confirm(pairs, choice.board.original, choice.board.original),
      ).toBeUndefined();
      const loadouts = stock.map((v) => v.roster.loadout);
      const input = {
        asset,
        body: job.body,
        geometry,
        stockId,
        loadouts,
        views: false,
      };
      let reference;
      for (const level of [MountLevel.Studio, MountLevel.Board]) {
        const { strip, original, paired } = choice[level];
        const root = paired.find(
          (r) => r.location === L.CENTER_TORSO && !r.rear,
        )!;
        const axis = root.axis!;
        expect(axis.reach).toBeCloseTo(7.439, 2);
        expect(axis.width).toBeCloseTo(1.518, 2);
        expect(axis.frame.origin[2]).toBeCloseTo(19.074, 2);
        const [x, y, z] = root.center;
        const support = frontFace(
          stripMesh(strip.surfaces, G.Lower),
          undefined,
          x,
          z,
          1,
        );
        expect(support.depth).toBeCloseTo(y, 4);
        const paint = (surfaces: typeof original) =>
          surfaceDigest(
            surfaces.filter((s) =>
              [M.Eye, M.Glint, M.Helmet].includes(s.material),
            ),
          );
        expect(paint(strip.surfaces)).toBe(paint(original));
        const fit = await measureLevel(input, level, choice[level], reference);
        const { record } = fit;
        await expectListedBuild(
          asset.id,
          job.body.tonnage,
          stock.map((v) => v.id),
          fit,
        );
        const points = record.table.hardpoints;
        const gun = points.find((h) => h.id === 'ct-front')!;
        expect(gun.group).toBe(G.Lower);
        expect(matchesBarrel(gun, axis)).toBe(true);
        for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
          const side = choice.studio.strip.removals.find(
            (r) => r.location === location && !r.rear,
          )!.axis!;
          const seat = points.find(
            (h) =>
              h.location === location && h.facing === HardpointFacing.FRONT,
          )!;
          expect(side.frame.forward[2]).toBeCloseTo(-0.087, 2);
          expect(matchesBarrel(seat, side)).toBe(true);
          expect(seat.group).toBe(G.Upper);
        }
        expect(points.find((h) => h.id === 'ct-rear')?.group).toBe(G.Upper);
        expect(
          record.stockPlacements.find((p) => p.hardpointId === gun.id),
        ).toMatchObject({
          style: 'ppc.light.s1',
          section: S.CENTER_TORSO,
        });
        expect([
          ...record.issues,
          ...record.probeIssues,
          ...record.customIssues,
          ...record.registrationIssues,
          ...record.sectionIssues,
        ]).toEqual([]);
        reference = points;
      }
    },
    90000,
  );
});
