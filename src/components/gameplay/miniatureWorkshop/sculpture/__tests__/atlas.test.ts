/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { projectTabletopVertex } from '../../../HexMapDisplay/tabletopProjection';
import { scaleMechParts } from '../../../tabletop/mechKit';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '../../../tabletop/mechKitParts';
import { MechPosture, placeOnGround } from '../../../tabletop/mechMeshGround';
import {
  roundedSurfaces,
  type IRoundedSurface,
} from '../../../tabletop/miniatureRendering/roundedSurface';
import { workshopRoster } from '../../catalog';
import { STUDY } from '../../recipe';
import { buildSculpture } from '../buildSculpture';

const atlas = workshopRoster.find((m) => m.referenceId === STUDY.atlas)!;
const equipment = [
  {
    name: 'AC/20',
    equipmentId: 'ac-20',
    instanceId: 'cannon',
    location: L.RIGHT_TORSO,
  },
  {
    name: 'LRM 20',
    equipmentId: 'lrm-20',
    instanceId: 'rack',
    location: L.LEFT_TORSO,
  },
  ...['one', 'two'].map((instanceId, i) => ({
    instanceId,
    name: 'Medium Laser',
    equipmentId: 'medium-laser',
    location: L.CENTER_TORSO,
    isRearMounted: true,
    slots: [2 * i],
  })),
  {
    name: 'Heat Sink',
    equipmentId: 'single-heat-sink',
    instanceId: 'sink',
    location: L.LEFT_ARM,
  },
];
const ground = (
  parts: ReturnType<typeof buildSculpture>,
  twistSteps = 0,
  posture = MechPosture.Standing,
) =>
  roundedSurfaces(
    placeOnGround(
      parts,
      { headingSteps: 3, twistSteps, posture },
      projectTabletopVertex,
    ),
    true,
  );
function edges(surfaces: readonly IRoundedSurface[], axis: number) {
  let low = Infinity,
    high = -Infinity;
  for (const s of surfaces)
    for (let k = axis; k < s.positions.length; k += 3) {
      low = Math.min(low, s.positions[k]);
      high = Math.max(high, s.positions[k]);
    }
  return { low, high, span: high - low };
}
it.each([1, 2, 4] as const)(
  'shapes a compact skull between domes and keeps the supplied proportions at %i×',
  (detail) => {
    const parts = buildSculpture(atlas, { detail, equipment });
    const solid = ground(parts);
    const crown = solid.filter((s) => s.part.id.includes('cranium'));
    const shoulder = solid.filter((s) => s.part.id.includes('pauldron'));
    expect(crown.length).toBeGreaterThan(0);
    expect(shoulder.length).toBeGreaterThan(0);
    const h = edges(crown, 2).high;
    expect(edges(solid, 2).low).toBeCloseTo(0, 4);
    expect(edges(solid, 0).span / h).toBeCloseTo(0.81, 1);
    expect(edges(solid, 1).span / h).toBeCloseTo(0.37, 1);
    expect(edges(shoulder, 2).high / h).toBeCloseTo(0.97, 1);
    expect(parts.every((p) => p.skin && p.skin.indices.length > 0)).toBe(true);
    expect(new Set(parts.map((p) => p.id)).size).toBe(parts.length);
    expect(parts.some((p) => !p.mount && p.material === M.Eye)).toBe(true);
  },
);
it('takes the actual mounts, keeps two rear lasers separate, and never bakes equipment into a bare frame', () => {
  const bare = buildSculpture(atlas, { detail: 1, equipment: [] });
  const equipped = buildSculpture(atlas, { detail: 1, equipment });
  expect(bare.every((p) => !p.mount)).toBe(true);
  expect(equipped.filter((p) => !p.mount).map((p) => p.id)).toEqual(
    bare.map((p) => p.id),
  );
  expect(
    new Set(equipped.flatMap((p) => (p.mount ? [p.mount.instanceId] : []))),
  ).toEqual(new Set(['one', 'two', 'rack', 'cannon']));
  const rear = equipped.filter((p) => p.mount?.isRearMounted);
  expect(rear.every((p) => p.center[1] < 0)).toBe(true);
  const left = rear.filter((p) => p.mount?.instanceId === 'one');
  const right = rear.filter((p) => p.mount?.instanceId === 'two');
  expect(Math.sign(left[0].center[0])).not.toBe(Math.sign(right[0].center[0]));
  const xray = buildSculpture(atlas, {
    detail: 1,
    equipment,
    showInternals: true,
  });
  expect(
    xray.some((p) => p.mount?.instanceId === 'sink' && p.style?.internal),
  ).toBe(true);
});
it('grounds the actual posed skin, scales points, and twists the torso without spinning the planted boots', () => {
  const parts = buildSculpture(atlas, { detail: 1, equipment });
  const normal = ground(parts),
    twist = ground(parts, 1),
    small = ground(scaleMechParts(parts, 0.65));
  expect(edges(ground(parts, 0, MechPosture.Prone), 2).low).toBeCloseTo(0, 4);
  let distance = 0,
    feet = 0;
  for (let i = 0; i < normal.length; i++) {
    const p = normal[i].positions;
    if (normal[i].part.group === G.Lower) {
      feet++;
      expect(
        Buffer.compare(
          Buffer.from(twist[i].positions.buffer),
          Buffer.from(p.buffer),
        ),
      ).toBe(0);
    } else distance += Math.abs(p[0] - twist[i].positions[0]);
    expect(small[i].indices).toBe(normal[i].indices);
    expect(small[i].positions[0]).toBeCloseTo(p[0] * 0.65, 4);
  }
  expect(feet).toBeGreaterThan(0);
  expect(distance).toBeGreaterThan(1);
});
