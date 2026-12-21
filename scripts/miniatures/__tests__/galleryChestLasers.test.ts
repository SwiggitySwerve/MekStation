/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BoxGeometry } from 'three';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { fitBarrels, matchesBarrel } from '../gallery/barrels';
import { pairedChestLasers } from '../gallery/chestLasers';
import { registerTorsoCollars } from '../gallery/collarBounds';
import { galleryCutPlan } from '../gallery/cuts';
import { fitGallerySeats } from '../gallery/seats';
import { addSocketSeats } from '../gallery/sockets';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

for (const [id, model, mouths] of [
  [
    'thunderbolt-iic-unknown',
    'thunderbolt-iic-standard',
    [
      [-7.07, 7.44, 37.54],
      [-7.09, 7.42, 35.3],
      [-7.06, 6.61, 30.73],
    ],
  ],
  [
    'thunderbolt-tdr-5s',
    'thunderbolt-primitive',
    [
      [-6.44, 11.91, 33.3],
      [-5.5, 11.91, 35.1],
      [-4.38, 11.91, 33.35],
    ],
  ],
] as const) {
  const pick = galleryPrintFixture(id);
  itWithModels(
    'removes all three fused left chest lasers on ' + model,
    async () => {
      const print = await pick();
      expect(print.asset.id).toBe(model);
      for (const { strip, paired, cutPlan } of [print.studio, print.board]) {
        const bank = paired.filter((r) => r.location === L.LEFT_TORSO);
        expect(bank).toHaveLength(3);
        const mesh = stripMesh(strip.surfaces, G.Upper);
        for (const point of mouths) {
          const gun = bank.find((r) =>
            r.axis?.frame.origin.every((x, i) => Math.abs(x - point[i]) < 0.08),
          );
          expect(gun?.kind).toBe('trim');
          expect(gun!.capTriangles).toBeGreaterThan(0);
          expect(gun!.axis!.frame.forward[1]).toBeGreaterThan(0.995);
          const [x, y, z] = gun!.center;
          expect(frontFace(mesh, undefined, x, z, 1).depth).toBeCloseTo(y, 4);
          expect(point[1] - y).toBeGreaterThan(1);
        }
        expect(strip.warnings.filter((w) => w.includes('Left Torso'))).toEqual(
          [],
        );
        const { surfaces } = strip;
        const { refined } = cutPlan ?? galleryCutPlan(surfaces, print.geometry);
        const cuts = registerTorsoCollars(
          surfaces,
          refined,
          paired,
          print.geometry.configuration,
        );
        const primary = fitGallerySeats(
          surfaces,
          print.geometry,
          cuts,
          strip.removals,
        );
        const sockets = fitBarrels(
          paired,
          addSocketSeats(surfaces, print.geometry, cuts, paired, primary),
        );
        const loss = sectionSubtree(S.LEFT_TORSO, print.geometry.configuration);
        const damaged = stripMesh(
          segmentBodySurfaces(surfaces, loss, cuts).surfaces,
          G.Upper,
        );
        for (const gun of bank) {
          expect(
            sockets.filter(
              (s) => s.section === S.LEFT_TORSO && matchesBarrel(s, gun.axis!),
            ),
          ).toHaveLength(1);
          const [x, y, z] = gun.center;
          expect(frontFace(damaged, undefined, x, z, 1).depth).toBeLessThan(
            y - 0.1,
          );
        }
      }
    },
    60000,
  );
  if (model === 'thunderbolt-iic-standard') {
    itWithModels(
      'rejects an incompatible roster, a shifted print or a second shell crossing a bore cut',
      async () => {
        const print = await pick();
        const { geometry } = print;
        const { status, roster } = print.stock.find(
          (r) => r.id === print.stockId,
        )!;
        const high = stripGalleryWeapons(
          print.studio.original,
          geometry,
          roster.loadout,
        );
        const low = stripGalleryWeapons(
          print.board.original,
          geometry,
          roster.loadout,
        );
        const inputs = { high, low };
        expect(pairedChestLasers(inputs, geometry, status)).toBeDefined();
        for (const change of [
          { style: 'laser.s1' },
          { isRearMounted: true },
        ] as const) {
          const weapons = status.weapons.map((w) =>
            w.location === L.LEFT_TORSO ? { ...w, ...change } : w,
          );
          expect(
            pairedChestLasers(inputs, geometry, { ...status, weapons }),
          ).toBeUndefined();
        }
        const shifted = low.surfaces.map((s) =>
          s.group !== G.Upper
            ? s
            : {
                ...s,
                positions: s.positions.map((x, i) =>
                  i % 3 === 0 ? x + 0.35 : x,
                ),
              },
        );
        expect(
          Boolean(
            pairedChestLasers(
              { high, low: { ...low, surfaces: shifted } },
              geometry,
              status,
            ),
          ),
        ).toBe(false);
        // Separate armor near the bottom collar crosses the cutting plane. A
        // cut through both pieces can cap cleanly and still damage that armor.
        const bolt = new BoxGeometry(0.08, 0.5, 0.08).translate(
          -7.85,
          5.08,
          31.55,
        );
        const shell = {
          group: G.Upper,
          material: M.Armor,
          positions: new Float32Array(bolt.getAttribute('position').array),
          normals: new Float32Array(bolt.getAttribute('normal').array),
          indices: new Uint32Array(bolt.index!.array),
        };
        const obstructed = { ...high, surfaces: [...high.surfaces, shell] };
        expect(
          Boolean(
            pairedChestLasers({ high: obstructed, low }, geometry, status),
          ),
        ).toBe(false);
      },
      60000,
    );
  }
}
