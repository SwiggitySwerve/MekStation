/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { galleryCutPlan } from '../gallery/cuts';
import { registerHandCollars } from '../gallery/cutsHandCollars';
import { pairedForearmInserts } from '../gallery/forearmInserts';
import { pairPrint } from '../gallery/pairedPrint';
import { rosterStatus } from '../gallery/rosters';
import { stripGalleryWeapons } from '../gallery/strip';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { readHeldPrint } from './galleryHeldTool.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'beowulf-beo-12';

itWithModels(
  'measures both Beowulf wrist lenses and leaves the sleeves and fist intact',
  async () => {
    const source = await readHeldPrint(id, id);
    const { geometry, roster } = source,
      status = rosterStatus(roster, false);
    const input = {
      ...source,
      identified: true,
      stockId: id,
      status,
      variants: [status.weapons],
    };
    const result = pairPrint(input);
    for (const level of LEVELS) {
      const raw = source[level],
        m = stripMesh(raw, G.Upper);
      const base = stripGalleryWeapons(raw, geometry, roster.loadout);
      const { strip, paired } = result[level];
      expect(base.warnings).toEqual(['strip-unresolved:Left Arm:front:0/2']);
      expect(strip.warnings).toEqual([]);
      expect(paired).toHaveLength(3);
      const mesh = stripMesh(base.surfaces, G.Upper);
      const inserts = [42, 43].map(
        (i) => witnessedShell(mesh, shellWitness(m.shells[i]))!,
      );
      const expected = new StripEdits(mesh);
      expect(expected.remove(inserts.flatMap((s) => s.triangles))).toBe(true);
      expect(surfaceDigest(strip.surfaces)).toBe(
        surfaceDigest(expected.apply(base.surfaces)),
      );
      expect(strip.removals).toContainEqual(base.removals[0]);
      const { refined } = galleryCutPlan(strip.surfaces, geometry);
      const cuts = registerHandCollars(
        strip.surfaces,
        refined,
        paired,
        geometry.configuration,
      );
      const retained = stripMesh(strip.surfaces, G.Upper);
      const hand = [24, 25, 26, 28, 29, 30, 31];
      const wrist = [10, 16, 17, 27];
      for (const section of [S.LEFT_HAND, S.LEFT_FOREARM]) {
        const omitted = sectionSubtree(section, geometry.configuration);
        const damage = segmentBodySurfaces(strip.surfaces, omitted, cuts);
        expect(damage.capTriangles).toBe(0);
        const expected = new StripEdits(retained);
        const ids = section === S.LEFT_HAND ? hand : [...wrist, ...hand];
        const drop = ids.flatMap(
          (i) => witnessedShell(retained, shellWitness(m.shells[i]))!.triangles,
        );
        expect(expected.remove(drop)).toBe(true);
        expect(damage.removedTriangles).toBe(drop.length);
        const after = stripMesh(damage.surfaces, G.Upper);
        expect(after.shells.map(shellWitness)).toEqual(
          stripMesh(expected.apply(strip.surfaces), G.Upper).shells.map(
            shellWitness,
          ),
        );
      }
      const left = paired
        .filter((r) => r.location === L.LEFT_ARM)
        .sort((a, b) => a.center[0] - b.center[0]);
      expect(left).toHaveLength(2);
      for (const [i, r] of left.entries()) {
        expect(r.removedTriangles).toBe(inserts[i].triangles.length);
        expect(r.capTriangles).toBe(0);
        expect(r.axis?.frame.forward[0]).toBeCloseTo(0.04, 2);
        expect(r.axis?.frame.forward[2]).toBeCloseTo(0.021, 2);
        expect(r.axis?.frame.up[0]).toBeCloseTo(-0.112, 2);
        expect(r.axis?.frame.origin[0]).toBeCloseTo(
          i === 0 ? -17.484 : -11.896,
          2,
        );
        expect(r.axis?.reach).toBeCloseTo(i === 0 ? 1.463 : 1.445, 2);
        // The coarse outer sleeve has the tightest chord. Using the
        // studio diameter of 1.789 would penetrate the board rail.
        expect(r.axis?.width).toBeCloseTo(1.48165, 4);
        expect(r.axis?.height).toBe(r.axis?.width);
      }
    }
  },
  30000,
);

itWithModels(
  'requires both intact inserts and the matching front-facing stock pair',
  async () => {
    const source = await readHeldPrint(id, id);
    const { geometry, roster, studio, board } = source;
    const status = rosterStatus(roster, false);
    const input = { ...source, identified: true, status };
    const high = stripGalleryWeapons(studio, geometry, roster.loadout);
    const low = stripGalleryWeapons(board, geometry, roster.loadout);
    const base = { high, low };
    expect(pairedForearmInserts(base, input)).toBeDefined();
    expect(
      pairedForearmInserts(base, { ...input, identified: false }),
    ).toBeUndefined();
    const weapons = status.weapons.map((w, i) =>
      i === 0 ? { ...w, isRearMounted: true } : w,
    );
    expect(
      pairedForearmInserts(base, { ...input, status: { ...status, weapons } }),
    ).toBeUndefined();
    const extra = { ...low, warnings: [...low.warnings, 'unresolved'] };
    expect(pairedForearmInserts({ high, low: extra }, input)).toBeUndefined();
    const mesh = stripMesh(low.surfaces, G.Upper);
    const lens = witnessedShell(
      mesh,
      shellWitness(stripMesh(board, G.Upper).shells[42]),
    )!;
    const edit = new StripEdits(mesh);
    expect(edit.remove(lens.triangles)).toBe(true);
    const missing = { ...low, surfaces: edit.apply(low.surfaces) };
    expect(pairedForearmInserts({ high, low: missing }, input)).toBeUndefined();
  },
  30000,
);
