/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import { readGalleryJobs, readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { distance, seatContact } from '../gallery/seats';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

itWithModels.each([
  ['balius-prime', 'balius-u', 'ct-front', S.CENTER_TORSO],
  ['eyrie-unknown', 'eyrie-standard', 'll-front', S.LEFT_SHIN],
] as const)(
  'keeps the unarmed front contact on corresponding armor in both meshes for %s',
  async (id, model, key, section) => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([id]);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe(model);
    expect(record.checks.registration).toBe(true);
    expect(record.checks.removals).toBe(false);
    expect(record.approved).toBe(false);
    const asset = job.body.models.find((m) => m.id === model)!;
    const [a, b] = (['studio', 'board'] as const).map((level) => {
      const row = record.levels[level];
      const seat = row.table.hardpoints.find((s) => s.id === key)!;
      expect(row.moved).toContain(key);
      expect(seat.section).toBe(section);
      expect(seat.anchor.rest.forward).toEqual([0, 1, 0]);
      expect(seat.anchor.rest.up).toEqual([0, 0, 1]);
      const [x, y, z] = seatContact(seat);
      const mesh = stripMesh(
        readGalleryLevel(asset, level, directory),
        seat.group,
      );
      const hit = frontFace(mesh, undefined, x, z, 1);
      expect(mesh.materialByTriangle[hit.triangle!]).toBe(M.Armor);
      expect(hit.depth).toBeCloseTo(y, 4);
      expect(row.stockPlacements.some((p) => p.hardpointId === key)).toBe(
        false,
      );
      expect([
        ...row.issues,
        ...row.probeIssues,
        ...row.customIssues,
        ...row.registrationIssues,
      ]).toEqual([]);
      expect(row.sectionIssues).toEqual([]);
      return seat;
    });
    const p = seatContact(a),
      q = seatContact(b);
    expect(a.anchor.rest.scale).toBe(b.anchor.rest.scale);
    expect(Math.hypot(p[0] - q[0], p[2] - q[2])).toBeLessThan(0.001);
    expect(distance(p, q)).toBeLessThan(a.anchor.rest.scale);
    await expectListedGaps(record);
  },
  120000,
);
