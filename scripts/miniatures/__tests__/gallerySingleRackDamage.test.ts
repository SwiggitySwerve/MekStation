/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { pointKey } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { fitGalleryCuts, refineGalleryCuts } from '../gallery/cuts';
import { readGalleryJobs } from '../gallery/inputs';
import { registerRaisedRacks } from '../gallery/raisedRacks';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripMesh } from '../gallery/stripMesh';
import { ShellContacts } from '../gallery/stripSupports';
import { countOpenSeams } from '../gallery/verifySeams';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

function vertices(body: readonly IMiniatureSurface[]) {
  const result = new Set<string>();
  for (const { positions: p, indices } of body)
    for (const v of indices)
      result.add(pointKey(p[3 * v], p[3 * v + 1], p[3 * v + 2]));
  return result;
}

itWithModels(
  'takes the complete isolated ten-tube rack with Anzu’s flank and keeps its support on head loss at both detail levels',
  async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs(['anzu-zu-g60']);
    const rosters = new Map<string, IGalleryRoster>();
    for (const id of job.body.variantIds)
      rosters.set(id, await readGalleryRoster(id, C.BIPED));
    const print = selectGalleryPrint(job, recipes, rosters, directory);
    const { geometry } = print;
    const stock: readonly IMiniatureMount[] = rosters.get(
      print.stockId,
    )!.loadout;
    for (const { strip, paired } of [print.studio, print.board]) {
      const body = strip.surfaces;
      const cuts = refineGalleryCuts(
        body,
        geometry,
        fitGalleryCuts(body, geometry),
      );
      const fit = (parts = body, mounts = stock) =>
        registerRaisedRacks(
          parts,
          cuts,
          paired,
          geometry.configuration,
          mounts,
        );
      const updated = fit();
      const mesh = stripMesh(body, G.Upper);
      const source = mesh.shells.filter((s) => s.hi[0] < 0 && s.hi[2] === 50);
      expect(source).toHaveLength(1);
      const [rack] = source;
      const points = new Set(
        rack.triangles.flatMap((t) =>
          Array.from(mesh.indices.slice(t * 3, t * 3 + 3), (v) =>
            pointKey(
              mesh.positions[3 * v],
              mesh.positions[3 * v + 1],
              mesh.positions[3 * v + 2],
            ),
          ),
        ),
      );
      const glass = vertices(body.filter((s) => s.material === M.Eye));
      expect(glass.size).toBeGreaterThan(0);
      for (const root of [
        S.LEFT_TORSO,
        S.HEAD,
        S.LEFT_UPPER_ARM,
        S.RIGHT_TORSO,
      ]) {
        const omitted = sectionSubtree(root, C.BIPED);
        const after = segmentBodySurfaces(body, omitted, updated).surfaces;
        if (root === S.LEFT_TORSO) {
          // Losing the tower must also remove the armor below its entire
          // firing face while preserving the center bearing and cockpit.
          const [x] = groupBounds(after, G.Upper).lo;
          expect(x).toBeCloseTo(-3.11764, 3);
          expect(after.filter((s) => s.group === G.Lower)).toEqual(
            body.filter((s) => s.group === G.Lower),
          );
          const remaining = stripMesh(after, G.Upper);
          const contacts = new ShellContacts(remaining);
          const reached = new Set([remaining.shells[0].id]);
          for (const id of reached)
            for (const neighbor of contacts.neighbors(id))
              reached.add(neighbor);
          expect(reached.size).toBe(remaining.shells.length);
        }
        const kept = vertices(after);
        expect([...points].filter((k) => kept.has(k))).toHaveLength(
          root === S.LEFT_TORSO ? 0 : points.size,
        );
        if (root !== S.HEAD)
          expect([...glass].every((k) => kept.has(k))).toBe(true);
        else {
          expect(after.some((s) => s.material === M.Eye)).toBe(false);
          const damaged = stripMesh(after, G.Upper);
          const surviving = damaged.shells.find(
            (s) => s.triangles.length === rack.triangles.length,
          )!;
          const neighbors = new ShellContacts(damaged).neighbors(surviving.id);
          expect(
            neighbors.some(
              (id) =>
                damaged.shells[id].lo[0] < 0 && damaged.shells[id].hi[0] > 0,
            ),
          ).toBe(true);
        }
        expect(
          countOpenSeams(
            body,
            after,
            updated.filter((c) => omitted.includes(c.section)),
          ),
        ).toBe(0);
      }
      const wrong: IMiniatureMount = {
        instanceId: 'different-count',
        equipmentId: 'lrm-15',
        name: 'LRM 15',
        isRearMounted: false,
        location: L.LEFT_TORSO,
      };
      expect(fit(body, [wrong])).toBe(cuts);
      expect(
        fit(
          body.map((s) =>
            s.material === M.Helmet ? { ...s, material: M.Glint } : s,
          ),
        ),
      ).toBe(cuts);
    }
  },
  60000,
);
