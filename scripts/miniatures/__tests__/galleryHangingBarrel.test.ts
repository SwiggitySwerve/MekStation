/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  BoxGeometry,
  LatheGeometry,
  Vector2,
  type BufferGeometry,
} from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitBarrels, matchesBarrel } from '../gallery/barrels';
import { fitGalleryCuts } from '../gallery/cuts';
import { pairedHangingBarrel } from '../gallery/hangingBarrel';
import { readGalleryJobs } from '../gallery/inputs';
import {
  readGalleryRoster,
  rosterStatus,
  type IGalleryRoster,
} from '../gallery/rosters';
import { fitGallerySeats } from '../gallery/seats';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { removalShortfall } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function lowered(change = '') {
  const location = L.RIGHT_ARM;
  const surface = (
    g: BufferGeometry,
    material = M.Armor,
    group = G.Upper,
  ): IMiniatureSurface => ({
    material,
    group,
    positions: Float32Array.from(g.getAttribute('position').array),
    normals: Float32Array.from(g.getAttribute('normal').array),
    indices: Uint32Array.from(g.getIndex()!.array),
  });
  const base = [
    surface(new BoxGeometry(10, 8, 25).translate(0, 0, 12.5), M.Armor, G.Lower),
    surface(new BoxGeometry(10, 8, 25).translate(0, 0, 37.5)),
    surface(
      new BoxGeometry(7, 8, 18).translate(
        16,
        0,
        change === 'unsupported' ? 35 : 23,
      ),
    ),
  ];
  const level = (offset = 0) => {
    const path = [
      [0, -7],
      [1, -7],
      [1, 5],
    ];
    if (change !== 'flat') path.push([0.5, 5], [0.5, 4.7]);
    path.push([0, path.at(-1)![1]]);
    const shaft = surface(
      new LatheGeometry(
        path.map(([x, y]) => new Vector2(x, y)),
        32,
      )
        .rotateX(-1.24)
        .translate(16 + offset, 0, 14),
      change === 'protected' ? M.Glint : M.Weapon,
    );
    return {
      surfaces: [...base, shaft],
      removals: [],
      warnings: ['other', removalShortfall({ location, rear: false }, 0, 1)],
    };
  };
  const name = change === 'light' ? 'Small Laser' : 'PPC';
  const status = rosterStatus(
    {
      loadout: [
        {
          name,
          equipmentId: name,
          location,
          instanceId: 'gun',
          isRearMounted: change === 'rear',
        },
      ],
      warnings: [],
      unresolved: [],
    },
    false,
  );
  const high = level(),
    low = level(change === 'mismatch' ? 0.5 : 0);
  const result = pairedHangingBarrel(
    high,
    low,
    {
      rigid: false,
      configuration: C.BIPED,
      waist: 50,
      cockpit: [0, 0, 75, 5, 5],
      sections:
        change === 'hand' ? [S.RIGHT_FOREARM, S.RIGHT_HAND] : [S.RIGHT_FOREARM],
    },
    status,
  );
  return { result, base, high, low };
}

it('recovers the original lowered frame and clears only its own shortfall', () => {
  const { result, base, high, low } = lowered();
  expect(result).toBeDefined();
  for (const level of [result!.high, result!.low]) {
    expect(level.surfaces).toEqual(base);
    expect(level.warnings).toEqual(['other']);
    expect(level.removals).toHaveLength(1);
    const root = level.removals[0];
    expect(root.axis?.frame.forward[2]).toBeCloseTo(Math.sin(-1.24), 3);
    expect(root.center[2]).toBeCloseTo(14, 2);
  }
  for (const source of [high, low]) expect(source.surfaces).toHaveLength(4);
});

it.each([
  'mismatch',
  'hand',
  'rear',
  'light',
  'flat',
  'protected',
  'unsupported',
])('keeps an uncertain hanging barrel intact (%s)', (change) => {
  expect(lowered(change).result).toBeUndefined();
});

itWithModels(
  'removes only the hanging right PPC shaft on Gallowglas WD and follows its actual bore at both levels',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['gallowglas-gal-1gls']);
    const rosters = new Map<string, IGalleryRoster>();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const picked = selectGalleryPrint(job, recipes, rosters, directory);
    expect(picked.asset.id).toBe('gallowglas-wd');
    const { geometry } = picked;
    expect(geometry.sections).not.toContain(S.RIGHT_HAND);
    const loadout = rosters.get(picked.stockId)!.loadout;
    expect(
      loadout
        .filter((m) => m.location === L.RIGHT_ARM)
        .map((m) => m.equipmentId),
    ).toEqual(['clan-er-ppc']);
    for (const { original, strip, paired } of [picked.studio, picked.board]) {
      const root = paired.find((r) => r.location === L.RIGHT_ARM);
      expect(root?.axis).toBeDefined();
      const axis = root!.axis!;
      expect(axis.frame.forward[0]).toBeCloseTo(0.21, 2);
      expect(axis.frame.forward[1]).toBeCloseTo(0.38, 2);
      expect(axis.frame.forward[2]).toBeCloseTo(-0.9, 2);
      expect(axis.width).toBeCloseTo(2.12, 1);
      expect(axis.height).toBeCloseTo(2.33, 1);
      expect(axis.reach).toBeCloseTo(4.71, 1);
      expect(axis.frame.origin[2]).toBeCloseTo(9.42, 1);
      expect(applyFrame(axis.frame, [0, -axis.reach, 0])[2]).toBeCloseTo(
        13.67,
        1,
      );
      const baseline = stripGalleryWeapons(original, geometry, loadout);
      const mesh = stripMesh(baseline.surfaces, G.Upper);
      const shaft = mesh.shells.filter(
        (s) => s.lo[0] > 15 && s.lo[2] < 10 && s.hi[2] < 22,
      );
      expect(shaft).toHaveLength(1);
      const edits = new StripEdits(mesh);
      expect(edits.remove(shaft[0].triangles)).toBe(true);
      expect(surfaceDigest(strip.surfaces)).toBe(
        surfaceDigest(edits.apply(baseline.surfaces)),
      );
      const cuts = fitGalleryCuts(strip.surfaces, geometry);
      const seats = fitGallerySeats(
        strip.surfaces,
        geometry,
        cuts,
        strip.removals,
      );
      const arm = fitBarrels(paired, seats).find(
        (s) => s.location === L.RIGHT_ARM,
      )!;
      expect(arm.section).toBe(S.RIGHT_FOREARM);
      expect(matchesBarrel(arm, axis)).toBe(true);
      // An oblique projection can see other armor even with no material
      // under the supposed root. Do not tilt an unrelated patch.
      const detached = fitGallerySeats(strip.surfaces, geometry, cuts, [
        { ...root!, center: [100, 100, 100] },
      ]);
      expect(
        detached.find((s) => s.location === L.RIGHT_ARM)?.anchor.rest.forward,
      ).toEqual([0, 1, 0]);
    }
  },
  60000,
);
