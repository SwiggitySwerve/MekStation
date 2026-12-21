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
import { sectionTreeForConfiguration } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitBarrels } from '../gallery/barrels';
import { fitGalleryCuts } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { fitGallerySeats } from '../gallery/seats';
import { galleryPrints } from '../gallery/selection';
import { addSocketSeats } from '../gallery/sockets';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { StripEdits, stripMesh } from '../gallery/stripMesh';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function surface(piece: BufferGeometry, material = M.Armor): IMiniatureSurface {
  return {
    group: G.Lower,
    material,
    positions: Float32Array.from(piece.getAttribute('position').array),
    normals: Float32Array.from(piece.getAttribute('normal').array),
    indices: Uint32Array.from(piece.getIndex()!.array),
  };
}

const hull = [
  surface(new BoxGeometry(24, 14, 32).translate(0, 0, 16)),
  surface(new BoxGeometry(4, 1, 1).translate(0, 7, 26), M.Eye),
  surface(new BoxGeometry(5, 8, 50).translate(20, 0, 25)),
];
function barrel(x: number, back = 4, material = M.Armor) {
  const shape = [
    [0, back],
    [1, back],
    [1, 14],
    [0.55, 14],
    [0.55, 13.5],
    [0, 13.5],
  ];
  return surface(
    new LatheGeometry(
      shape.map(([r, y]) => new Vector2(r, y)),
      20,
    ).translate(x, 0, 29),
    material,
  );
}
function fit(
  extra: IMiniatureSurface[],
  location = L.RIGHT_TORSO,
  configuration = C.QUAD,
  rear = false,
) {
  return stripGalleryWeapons(
    [...hull, ...extra],
    {
      configuration,
      rigid: true,
      waist: 78,
      cockpit: [0, 14, 52, 4, 1],
      sections: sectionTreeForConfiguration(configuration).map((s) => s.id),
    },
    [
      {
        name: 'Medium Laser',
        equipmentId: 'medium-laser',
        instanceId: 'first',
        location,
        isRearMounted: rear,
      },
    ],
  );
}
describe('quad torso guns below a raised turret', () => {
  it('measures a forward gun on the broad backing beside the visor', () => {
    const r = fit([barrel(7)]);
    expect(r.warnings).toEqual([]);
    expect(r.removals).toHaveLength(1);
    expect(r.removals[0].axis?.frame.origin[1]).toBeCloseTo(14);
    expect(r.removals[0].axis?.frame.forward[1]).toBeCloseTo(1);
    expect(surfaceDigest(r.surfaces)).toBe(surfaceDigest(hull));
  });
  it('refuses an ambiguous pair, loose muzzle, square rail, protected surface, wrong side, facing or configuration', () => {
    for (const r of [
      fit([barrel(5), barrel(9)]),
      fit([barrel(7, 8)]),
      fit([surface(new BoxGeometry(2, 10, 2).translate(7, 9, 29))]),
      fit([barrel(7, 4, M.Glint)]),
      fit([barrel(-7)]),
      fit([barrel(7)], L.RIGHT_TORSO, C.QUAD, true),
      fit([barrel(7)], L.RIGHT_TORSO, C.BIPED),
    ]) {
      expect(r.removals).toEqual([]);
      expect(r.warnings.length).toBeGreaterThan(0);
    }
  });
});

for (const [id, model, configuration, counts] of [
  ['barghest-bgs-1t', 'barghest-bgs-4x', C.QUAD, [2, 0, 1]],
  ['fire-scorpion-unknown', 'fire-scorpion-3', C.QUAD, [1, 0, 4]],
  ['lich-uabm-2r', 'lich-uabm-2r', C.QUAD, [2, 0, 2]],
  ['arion-unknown', 'arion-walker-configuration', C.QUADVEE, [0, 1, 0]],
  ['bishamon-bsn-3k', 'bishamon-bsn-5kc', C.QUAD, [2, 0, 2]],
] as const) {
  itWithModels(
    'pairs the actual ' +
      model +
      ' torso gun removals and retains the rest of the print',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([id]);
      const rosters = new Map<string, IGalleryRoster>();
      for (const stock of job.body.variantIds)
        rosters.set(stock, await readGalleryRoster(stock, configuration));
      const print = Array.from(
        galleryPrints(job, recipes, rosters, directory),
      ).find((p) => p.asset.id === model)!;
      expect(print).toBeDefined();
      for (const { original, strip, paired } of [print.studio, print.board]) {
        expect(
          [L.LEFT_TORSO, L.CENTER_TORSO, L.RIGHT_TORSO].map(
            (l) => paired.filter((p) => p.location === l && !p.openings).length,
          ),
        ).toEqual(counts);
        const protectedGeometry = (surfaces: readonly IMiniatureSurface[]) =>
          surfaceDigest(
            surfaces.filter(
              (s) =>
                s.material === M.Eye ||
                s.material === M.Glint ||
                s.material === M.Helmet,
            ),
          );
        expect(protectedGeometry(strip.surfaces)).toBe(
          protectedGeometry(original),
        );
        expect(
          paired.every(
            (p) => p.kind === 'shell' && !p.rear && p.removedTriangles > 0,
          ),
        ).toBe(true);
        if (model === 'barghest-bgs-4x') {
          for (const socket of paired.filter(
            (r) => r.location === L.LEFT_TORSO,
          )) {
            const axis = socket.axis!;
            expect(axis.frame.forward[0]).toBeCloseTo(
              -Math.sin(Math.PI / 12),
              2,
            );
            const contact = applyFrame(axis.frame, [0, -axis.reach, 0]);
            expect(
              Math.hypot(...contact.map((n, i) => n - socket.center[i])),
            ).toBeLessThan(0.01);
          }
          const gun = paired.find((p) => p.location === L.RIGHT_TORSO)!;
          expect(gun.reach).toBeGreaterThan(15);
          expect(gun.axis?.frame.forward[0]).toBeCloseTo(
            -Math.sin(Math.PI / 12),
            1,
          );
          const lower = stripMesh(original, G.Lower);
          const pieces = lower.shells.filter(
            (s) => s.lo[0] > 10 && s.lo[1] > 3 && s.lo[2] > 33 && s.hi[2] < 35,
          );
          expect(pieces).toHaveLength(2);
          const triangles = pieces.flatMap((s) => s.triangles);
          expect(gun.waistTriangles).toBe(triangles.length);
          const edit = new StripEdits(lower);
          expect(edit.remove(triangles)).toBe(true);
          const below = (body: readonly IMiniatureSurface[]) =>
            surfaceDigest(body.filter((s) => s.group === G.Lower));
          expect(below(strip.surfaces)).toBe(below(edit.apply(original)));
          // Reversing one lower seam edge keeps every point and the outline.
          // Neither half of the heavy gun may be removed on that evidence.
          const broken = pieces.map((piece) => {
            const side = piece.triangles.find(
              (t) =>
                [0, 1, 2].filter(
                  (i) =>
                    lower.positions[3 * lower.indices[3 * t + i] + 2] ===
                    piece.hi[2],
                ).length === 2,
            )!;
            let index = side * 3;
            const altered = original.map((s) => {
              if (s.group !== G.Lower || index < 0) return s;
              if (index >= s.indices.length) {
                index -= s.indices.length;
                return s;
              }
              const indices = s.indices.slice();
              [indices[index], indices[index + 1]] = [
                indices[index + 1],
                indices[index],
              ];
              index = -1;
              return { ...s, indices };
            });
            expect(index).toBe(-1);
            return stripGalleryWeapons(
              altered,
              print.geometry,
              rosters.get(print.stockId)!.loadout,
            );
          });
          for (const bad of broken) {
            expect(
              bad.removals.filter((r) => r.location === L.RIGHT_TORSO),
            ).toEqual([]);
            expect(bad.warnings).toContain(
              'strip-unresolved:Right Torso:front:0/1',
            );
          }
        }
        if (model === 'fire-scorpion-3') {
          const cuts = fitGalleryCuts(strip.surfaces, print.geometry);
          const seed = fitGallerySeats(
            strip.surfaces,
            print.geometry,
            cuts,
            strip.removals,
          );
          const right = paired.filter((p) => p.location === L.RIGHT_TORSO);
          const seats = (roots: typeof paired) =>
            addSocketSeats(
              strip.surfaces,
              print.geometry,
              cuts,
              roots,
              seed,
            ).filter((s) => s.id.startsWith('rt-front'));
          // Even without corroborated axes, the four envelopes must still
          // prove the spacing needed for the conservative fallback.
          const estimated = right.map((r) => ({ ...r, axis: undefined }));
          const bank = fitBarrels(estimated, seats(estimated));
          expect(bank).toHaveLength(4);
          expect(bank.every((s) => s.barrelFit?.estimated)).toBe(true);
          // A missing housing, different length, shifted base or borrowed
          // socket on another side cannot complete a rectangular bank.
          const [first, ...other] = estimated;
          const [x, y, z] = first.center;
          for (const change of [
            { ...first, envelope: undefined },
            {
              ...first,
              envelope: {
                ...first.envelope!,
                reach: first.envelope!.reach * 1.5,
              },
            },
            { ...first, center: [x + 0.2, y, z] as const },
            { ...first, location: L.LEFT_TORSO },
          ])
            expect(seats([change, ...other]).length).toBeLessThan(4);
        }
        if (model === 'arion-walker-configuration') {
          const gun = paired.find((p) => p.location === L.CENTER_TORSO)!;
          expect(gun.axis?.frame.forward[1]).toBeCloseTo(1);
          expect(strip.warnings).toEqual([]);
          const racks = paired.filter((p) => p.openings);
          expect(racks).toHaveLength(2);
          expect(racks).toEqual(
            expect.arrayContaining(
              [L.LEFT_TORSO, L.RIGHT_TORSO].map((location) =>
                expect.objectContaining({ location, openings: 4 }),
              ),
            ),
          );

          // The two four-bore drums are a pair. A larger launcher on
          // one flank must leave both in place and still strip the laser.
          const other = stripGalleryWeapons(
            original,
            print.geometry,
            rosters
              .get(print.stockId)!
              .loadout.map((m) =>
                m.location === L.RIGHT_TORSO && m.equipmentId === 'clan-srm-4'
                  ? { ...m, equipmentId: 'clan-srm-6', name: 'SRM 6 (Clan)' }
                  : m,
              ),
          );
          expect(other.warnings.slice().sort()).toEqual([
            'strip-launcher:Left Torso:front:0/1',
            'strip-launcher:Right Torso:front:0/1',
          ]);
          expect(other.removals).toEqual(
            strip.removals.filter((r) => r.location === L.CENTER_TORSO),
          );
          // The entire difference must be the two actual cartridges.
          const mesh = stripMesh(other.surfaces, G.Upper);
          const drums = racks.flatMap(({ center: [x, , z] }) => {
            const hit = frontFace(mesh, undefined, x, z, 1);
            return mesh.shells[hit.shell!].triangles;
          });
          const edits = new StripEdits(mesh);
          expect(edits.remove(drums)).toBe(true);
          expect(surfaceDigest(edits.apply(other.surfaces))).toBe(
            surfaceDigest(strip.surfaces),
          );
        }
      }
    },
    30000,
  );
}
