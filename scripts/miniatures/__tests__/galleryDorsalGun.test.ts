/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  omittedSectionsForLocations,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { matchesBarrel } from '../gallery/barrels';
import { legContacts, nestedLeg } from '../gallery/cutsLegSeams';
import { selectsExactly } from '../gallery/cutsShell';
import { pairedDorsalGun } from '../gallery/dorsalGun';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace, removalShortfall } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 25;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

let model: ReturnType<typeof loadHawk> | undefined;
function hawk() {
  return (model ??= loadHawk());
}

async function loadHawk() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs(['crimson-hawk-unknown']);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const choice = selectGalleryPrint(job, recipes, rosters, directory);
  expect(choice.score).toMatchObject({
    modelId: 'crimson-hawk-3',
    paired: 1,
    requested: 2,
  });
  const { stock, stockId, geometry } = choice;
  const {
    roster: { loadout },
    status,
  } = stock.find((v) => v.id === stockId)!;
  const raw = (level: MountLevel) =>
    stripGalleryWeapons(choice[level].original, geometry, loadout);
  return {
    choice,
    loadout,
    status,
    job,
    high: raw(MountLevel.Studio),
    low: raw(MountLevel.Board),
  };
}

itWithModels(
  'requires independent support on both models and a distinct larger torso laser',
  async () => {
    const {
      choice: { geometry },
      status,
      high,
      low,
    } = await hawk();
    const [root] = low.removals;
    // Join the shoulder casting to the carrier on just one mesh. A gun
    // connected directly to an arm must not be reassigned to the torso.
    const bridge = {
      group: G.Upper,
      material: M.Armor,
      positions: Float32Array.of(12.91, -7, 42.15, 9.07, 0, 32.58, 11, 0, 37),
      normals: Float32Array.of(0, 0, 1, 0, 0, 1, 0, 0, 1),
      indices: Uint32Array.of(0, 1, 2),
    };
    expect(
      pairedDorsalGun(
        high,
        { ...low, surfaces: [...low.surfaces, bridge] },
        geometry,
        status,
      ),
    ).toBeUndefined();
    expect(
      pairedDorsalGun(
        high,
        { ...low, removals: [{ ...root, axis: { ...root.axis!, reach: 1 } }] },
        geometry,
        status,
      ),
    ).toBeUndefined();
    const small = status.weapons.find((w) => w.location === L.RIGHT_ARM)!;
    expect(
      pairedDorsalGun(high, low, geometry, {
        ...status,
        weapons: status.weapons.map((w) => ({ ...w, style: small.style })),
      }),
    ).toBeUndefined();
    expect(high.removals[0].location).toBe(L.RIGHT_ARM);
    expect(low.removals[0].location).toBe(L.RIGHT_ARM);
  },
  60000,
);

itWithModels(
  'removes the articulated shoe without opening the ankle or leaving detached toes',
  async () => {
    const { choice } = await hawk();
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const {
        strip: { surfaces },
        cutPlan,
      } = choice[level];
      const { seed, refined } = cutPlan!;
      const initial = seed.find((c) => c.section === S.RIGHT_FOOT)!;
      const [hip, knee, foot] = [S.RIGHT_THIGH, S.RIGHT_SHIN, S.RIGHT_FOOT].map(
        (id) => refined.find((c) => c.section === id)!,
      );
      const cut = (c: ISectionCut) =>
        segmentBodySurfaces(surfaces, [c.section], [c]);
      const opened = (c: ISectionCut) =>
        countOpenSeams(surfaces, cut(c).surfaces, [initial]);
      expect(opened(initial)).toBe(level === MountLevel.Board ? 4 : 0);
      expect(opened(foot)).toBe(0);
      if (level === MountLevel.Studio) {
        expect(foot).toBe(initial);
        continue;
      }
      expect(foot.mode).toBe(Mode.REMOVE_SHELLS);
      const before = stripMesh(surfaces, G.Lower);
      const shoe = before.shells.filter(
        (s) =>
          s.lo[0] > 0 && (s.hi[2] < initial.plane.point[2] || s.lo[2] === 0),
      );
      expect(shoe).toHaveLength(5);
      expect(selectsExactly(surfaces, before, foot, shoe)).toBe(true);
      const result = cut(foot);
      expect(result.capTriangles).toBe(0);
      // A lower clip can report a closed contour yet leave disconnected
      // strips of the raised toes. Count links as well as open edges.
      const lower = {
        ...initial,
        plane: {
          ...initial.plane,
          point: [0, 0, initial.plane.point[2] * 0.8] as const,
        },
      };
      const sliced = cut(lower).surfaces;
      expect(countOpenSeams(surfaces, sliced, [lower])).toBe(0);
      const loose = stripMesh(sliced, G.Lower);
      const connected = legContacts(loose).component(
        loose.shells[0],
        loose.shells,
      );
      expect(loose.shells.length - connected.length).toBe(5);
      const after = stripMesh(result.surfaces, G.Lower);
      expect(after.shells).toHaveLength(before.shells.length - shoe.length);
      expect(
        legContacts(after).component(after.shells[0], after.shells),
      ).toHaveLength(after.shells.length);
      expect(nestedLeg(surfaces, knee, [foot])).toBe(true);
      expect(nestedLeg(surfaces, hip, [knee, foot])).toBe(true);
    }
  },
  60000,
);

itWithModels(
  'keeps the Crimson Hawk 3 shoulder laser with its dorsal housing after the arm is lost',
  async () => {
    const { choice, job, loadout, high, low } = await hawk();
    const { stock, stockId, asset, geometry } = choice;
    const input = {
      body: job.body,
      asset,
      stockId,
      geometry,
      loadouts: stock.map((v) => v.roster.loadout),
      views: false,
    };
    const axis = choice.studio.strip.removals[0].axis!;
    let reference;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { strip } = choice[level];
      const raw = level === MountLevel.Studio ? high : low;
      expect(strip.removals).toEqual([
        { ...raw.removals[0], location: L.RIGHT_TORSO },
      ]);
      expect(strip.warnings).toEqual([
        removalShortfall({ location: L.RIGHT_ARM, rear: false }, 0, 1),
      ]);
      expect(surfaceDigest(strip.surfaces)).toBe(surfaceDigest(raw.surfaces));
      const { record } = await measureLevel(
        input,
        level,
        choice[level],
        reference,
      );
      const { table, registrationIssues } = record;
      const seat = table.hardpoints.find((h) => h.id === 'rt-front')!;
      expect(matchesBarrel(seat, axis)).toBe(true);
      expect(registrationIssues).toEqual([]);
      // The right arm's table laser runs through the printed fist.
      const through = ['collision:ra-front[0]/printed-hand'];
      expect(record.probeIssues).toEqual(through);
      expect(record.customIssues).toEqual(through);
      expect(record.sectionIssues).toEqual([]);
      const [x, y, z] = strip.removals[0].center;
      for (const loss of [L.HEAD, L.RIGHT_ARM, L.RIGHT_TORSO]) {
        const omittedSections = omittedSectionsForLocations([loss], C.BIPED);
        const { surfaces } = segmentBodySurfaces(
          strip.surfaces,
          omittedSections,
          table.sectionCuts,
        );
        const hit = frontFace(stripMesh(surfaces, G.Upper), undefined, x, z, 1);
        const { placements } = assembleCustomMount({
          tonnage: TONNAGE,
          assetId: asset.id,
          bodySurfaces: strip.surfaces,
          table,
          level,
          loadout,
          omittedSections,
        });
        if (loss === L.RIGHT_TORSO) {
          expect(hit.shell).toBeUndefined();
          expect(placements).toEqual([]);
        } else {
          expect(hit.depth).toBeCloseTo(y, 4);
          expect(placements.map((p) => p.hardpointId).sort()).toEqual(
            loss === L.HEAD ? ['ra-front', 'rt-front'] : ['rt-front'],
          );
        }
      }
      reference = table.hardpoints;
    }
  },
  90000,
);
