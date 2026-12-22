/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  BoxGeometry,
  CylinderGeometry,
  LatheGeometry,
  Vector2,
  type BufferGeometry,
} from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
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

import { registerTorsoCollars } from '../gallery/collarBounds';
import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function part(geometry: BufferGeometry, material = M.Armor): IMiniatureSurface {
  return {
    group: G.Lower,
    material,
    indices: Uint32Array.from(geometry.getIndex()!.array),
    positions: Float32Array.from(geometry.getAttribute('position').array),
    normals: Float32Array.from(geometry.getAttribute('normal').array),
  };
}

const geometry: IGalleryGeometry = {
  configuration: C.BIPED,
  sections: SECTION_TREE.map((n) => n.id),
  rigid: true,
  waist: 50,
  cockpit: [0, 6, 75, 6, 3],
};
const gun = {
  instanceId: 'chin',
  name: 'Medium Laser',
  equipmentId: 'medium-laser',
  location: L.HEAD,
  isRearMounted: false,
};
const armor = part(new BoxGeometry(6, 6, 75).translate(0, 0, 37.5));
const visor = part(new BoxGeometry(6, 1, 1).translate(0, 2.5, 75.5), M.Eye);
const hull = [
  armor,
  visor,
  part(new BoxGeometry(2, 1, 25).translate(0, -4, 87.5)),
];

function chin(z = 62, projection = 0.002) {
  const rings = [
    [1.5, 2],
    [1.5, 10],
    [1, 10],
    [1, 2],
    [1.5, 2],
  ];
  const sleeve = part(
    new LatheGeometry(
      rings.map(([r, y]) => new Vector2(r, y)),
      16,
    ).translate(0, 0, z),
  );
  const liner = part(
    new CylinderGeometry(1.1, 1.1, 7.75 + projection, 16).translate(
      0,
      6.125 + projection / 2,
      z,
    ),
  );
  return [sleeve, liner];
}

async function selectBiped(referenceId: string) {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([referenceId]);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const pick = selectGalleryPrint(job, recipes, rosters, directory);
  return { pick, loadout: rosters.get(pick.stockId)!.loadout };
}

describe('head weapons above and below the visor', () => {
  it.each([0, 0.002])(
    'removes a single supported concentric pair with a %s liner overhang in either shell order',
    (overhang) => {
      const pair = chin(62, overhang);
      for (const detail of [pair, pair.slice().reverse()]) {
        const source = [...hull, ...detail];
        const before = surfaceDigest(source);
        const result = stripGalleryWeapons(source, geometry, [gun]);
        expect(result.warnings).toEqual([]);
        expect(result.removals).toHaveLength(1);
        expect(result.removals[0]).toMatchObject({
          location: L.HEAD,
          center: [0, 3, 62],
          reach: 7,
          kind: 'shell',
          axis: { width: 3, height: 3, reach: 7 },
        });
        expect(result.surfaces).toEqual(hull);
        expect(surfaceDigest(source)).toBe(before);
      }
    },
  );

  it('leaves competing, unsupported, offset and protected details intact', () => {
    const [sleeve, liner] = chin();
    const offset = {
      ...liner,
      positions: liner.positions.map((v, i) => (i % 3 === 0 ? v + 0.3 : v)),
    };
    const bracket = part(new BoxGeometry(1, 1, 3).translate(1.6, 8, 62));
    for (const source of [
      [...hull, ...chin(62, 0.15)],
      [...hull, ...chin(54)],
      [...hull, ...chin(60.5), ...chin(64.25)],
      [...hull, sleeve, offset],
      [...hull, sleeve, liner, bracket],
      [...hull, sleeve, { ...liner, material: M.Helmet }],
      [...hull, { ...sleeve, material: M.Glint }, liner],
      [...hull, sleeve],
      [visor, hull[2], sleeve, liner],
      [armor, hull[2], sleeve, liner],
    ]) {
      const result = stripGalleryWeapons(source, geometry, [gun]);
      expect(result.removals).toEqual([]);
      expect(result.surfaces).toBe(source);
      expect(result.warnings.join(' ')).toContain('Head');
    }
  });

  it('requires a single front head gun without a competing front center-torso weapon', () => {
    const source = [...hull, ...chin()];
    for (const mounts of [
      [{ ...gun, isRearMounted: true }],
      [gun, { ...gun, instanceId: 'other gun' }],
      [gun, { ...gun, instanceId: 'chest', location: L.CENTER_TORSO }],
      [{ ...gun, equipmentId: 'srm-6', name: 'SRM 6' }],
    ]) {
      const result = stripGalleryWeapons(source, geometry, mounts);
      expect(result.removals.some((r) => r.location === L.HEAD)).toBe(false);
      expect(result.warnings.join(' ')).toContain('Head');
    }
  });

  it('extends only the exposed chin of the visor shell to a paired collar', () => {
    const head: ISectionCut = {
      group: G.Lower,
      section: SectionId.HEAD,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [0, 1, 70], normal: [0, 1, 0] },
      clipBounds: true,
      bounds: { lo: [-4, -5, 69], hi: [4, 5, 80] },
    };
    const root: IRemoval = {
      location: L.HEAD,
      rear: false,
      kind: 'shell',
      center: [0, 3, 62],
      width: 3,
      height: 3,
      removedTriangles: 100,
      capTriangles: 0,
      axis: {
        frame: {
          origin: [0, 10, 62],
          forward: [0, 1, 0],
          up: [0, 0, 1],
          scale: 1,
        },
        width: 3,
        height: 3,
        reach: 7,
      },
    };
    const expected = {
      ...head,
      bounds: { lo: [-4, -5, 60.5], hi: head.bounds!.hi },
    };
    const project = (roots: IRemoval[], body = hull) =>
      registerTorsoCollars(body, [head], roots, C.BIPED);
    expect(project([root])).toEqual([expected]);
    for (const unproven of [
      { ...root, axis: undefined },
      { ...root, rear: true },
      { ...root, center: [0, 1, 62] as const },
      { ...root, center: [0, 4, 62] as const },
      { ...root, center: [3, 3, 62] as const },
      { ...root, center: [0, 3, 49] as const },
      { ...root, center: [0, 3, 72] as const },
    ])
      expect(project([unproven])).toEqual([head]);
    expect(project([root, root])).toEqual([head]);
    expect(project([root, { ...root, location: L.CENTER_TORSO }])).toEqual([
      head,
    ]);
    const strut = part(new BoxGeometry(1, 1, 8).translate(2.5, 3, 64));
    expect(project([root], [...hull, strut])).toEqual([head]);
  });

  itWithModels(
    'keeps the Archangel prow and separates the chin PPC from two recessed upper torso lasers',
    async () => {
      const { pick, loadout } = await selectBiped('archangel-c-ang-o-invictus');
      expect(pick.asset.id).toBe('archangel-c-ang-oa-dominus');
      expect(pick.score).toMatchObject({ paired: 5, requested: 5, issues: 0 });
      for (const level of ['studio', 'board'] as const) {
        const { original, strip, paired } = pick[level];
        expect(strip.warnings).toEqual([]);
        const hd = paired.find((r) => r.location === L.HEAD)!;
        const ct = paired
          .filter((r) => r.location === L.CENTER_TORSO)
          .sort((a, b) => a.center[0] - b.center[0]);
        expect(hd.axis?.frame.origin[1]).toBeCloseTo(17.581, 2);
        expect(hd.removedTriangles).toBe(level === 'studio' ? 402 : 86);
        expect(ct.map((r) => r.removedTriangles)).toEqual(
          level === 'studio' ? [222, 218] : [38, 40],
        );
        for (const [i, r] of ct.entries()) {
          expect(r.axis?.frame.origin[0]).toBeCloseTo(i ? 0.788 : -0.788, 2);
          expect(r.axis?.frame.origin[1]).toBeCloseTo(-1.038, 2);
          expect(r.axis?.frame.origin[2]).toBeCloseTo(45.253, 2);
          expect(r.axis?.reach).toBeCloseTo(0.689, 2);
        }
        const obstruction = (offset: number) => ({
          ...part(
            new BoxGeometry(0.15, 0.2, 0.15).translate(
              ct[0].center[0] + offset * ct[0].width,
              0,
              ct[0].center[2],
            ),
          ),
          group: G.Upper,
        });
        const laser = loadout.find(
          (m) =>
            m.location === L.CENTER_TORSO &&
            m.equipmentId === 'er-medium-laser',
        );
        expect(laser).toBeDefined();
        const mixed = loadout.map((m) =>
          m === laser ? { ...m, name: 'PPC', equipmentId: 'ppc' } : m,
        );
        for (const [body, mounts] of [
          [[...original, obstruction(0)], loadout],
          [[...original, obstruction(0.2)], loadout],
          [original, mixed],
        ] as const) {
          const blocked = stripGalleryWeapons(body, pick.geometry, mounts);
          expect(
            blocked.removals.some((r) => r.location === L.CENTER_TORSO),
          ).toBe(false);
          expect(blocked.warnings.join(' ')).toContain('Center Torso');
          expect(
            blocked.removals.find((r) => r.location === L.HEAD)?.center,
          ).toEqual(hd.center);
        }
      }
    },
    90000,
  );

  itWithModels(
    'separates a recessed Dart forehead laser from the already claimed chest PPC without selecting its visor',
    async () => {
      const { pick, loadout } = await selectBiped('dart-drt-3s');
      expect(pick.asset.id).toBe('dart-drt-6t');
      expect(pick.score).toMatchObject({ paired: 2, requested: 2, issues: 0 });
      for (const level of ['studio', 'board'] as const) {
        const { original, strip, paired } = pick[level];
        const ct = paired.find((r) => r.location === L.CENTER_TORSO)!;
        const hd = paired.find((r) => r.location === L.HEAD)!;
        expect(ct.axis?.frame.origin[2]).toBeCloseTo(33.664, 1);
        expect(hd.axis?.frame.origin[2]).toBeCloseTo(41.323, 1);
        expect(hd.axis?.reach).toBeCloseTo(0.683, 2);
        expect(hd.removedTriangles).toBe(level === 'studio' ? 2136 : 334);
        expect(strip.warnings).toEqual([]);
        const glass = (body: readonly IMiniatureSurface[]) =>
          body.filter((s) => s.material === M.Eye);
        expect(surfaceDigest(glass(strip.surfaces))).toBe(
          surfaceDigest(glass(original)),
        );
        for (const radius of [0, 0.65]) {
          const blocker = {
            ...part(
              new BoxGeometry(0.3, 0.15, 0.3).translate(
                hd.center[0] + hd.width * radius,
                7,
                hd.center[2],
              ),
            ),
            group: G.Upper,
          };
          const blocked = stripGalleryWeapons(
            [...original, blocker],
            pick.geometry,
            loadout,
          );
          expect(blocked.removals.map((r) => r.location)).toEqual([
            L.CENTER_TORSO,
          ]);
          expect(blocked.warnings.join(' ')).toContain('Head');
        }
      }
    },
    90000,
  );

  itWithModels(
    'measures and reuses the White Flame 4C chin under the lower cockpit at both levels',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs(['white-flame-whf-3b']);
      const { record } = await prepareBody(job, recipes, directory, false);
      expect(record.modelId).toBe('white-flame-whf-4c');
      expect(record.approved).toBe(false);
      expect(record.checks).toMatchObject({
        paired: 5,
        requested: 5,
        removals: true,
        registration: true,
        sections: true,
        custom: true,
        geometry: true,
      });
      expect(record.variants.map((v) => v.clear)).toEqual([true, true, true]);
      for (const level of ['studio', 'board'] as const) {
        const { removals, table, sectionIssues, registrationIssues } =
          record.levels[level];
        const head = removals.find((r) => r.location === L.HEAD)!;
        expect(head.removedTriangles).toBe(level === 'studio' ? 394 : 90);
        expect(head.axis?.frame.origin[1]).toBeCloseTo(26.202, 2);
        expect(head.axis?.frame.origin[2]).toBeCloseTo(28.714, 2);
        expect(head.axis?.width).toBeCloseTo(2.34, 2);
        expect(head.axis?.reach).toBeCloseTo(2.288, 2);
        const seat = table.hardpoints.find((s) => s.id === 'hd-front')!;
        expect(seat.barrelFit).toBeDefined();
        expect(seat.anchor.rest.origin[2]).toBeCloseTo(head.center[2], 1);
        expect(sectionIssues).toEqual([]);
        expect(registrationIssues).toEqual([]);
      }
    },
    90000,
  );
});
