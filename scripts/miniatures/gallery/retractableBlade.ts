/**
 * Recover an extended left-arm blade directly from its labelled artist print.
 * A pivoted blade has a retaining pin. A sliding knife enters the end of a
 * low rail. Both leave their original housings on the forearm when removed.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IHeldTool, IHeldToolInput } from './heldTool';
import type { IStripMesh } from './stripMesh';

import { components } from './bayComponents';
import { railFrame } from './bladeRailFrame';
import { pointInsert } from './pointInsert';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { wellGraph } from './stripWells';
import { continuousToolClearance } from './toolClearance';
import { clearsLegs, pairedGrip } from './toolGrip';

type Shell = IStripMesh['shells'][number];

/** The pin only touches the rail and the blade. On the straight slide a
 * finger can brush the back of the edge, ahead of the end of the rail.
 * The separate hand cut must still leave the blade attached. */
export function bladeSupports(
  contacts: readonly Shell[],
  blade: Shell,
  links: ShellContacts,
  attached?: number,
): { rail: Shell; sliding: boolean } | undefined {
  const [rail, second] = [...contacts].sort((a, b) => span(b, 1) - span(a, 1));
  const length = span(blade, 1);
  if (
    !rail ||
    contacts.length > 2 ||
    rail.hi[0] >= 0 ||
    span(rail, 1) <= length ||
    rail.lo[1] >= blade.lo[1] ||
    rail.hi[1] <= blade.lo[1] ||
    rail.hi[1] > blade.lo[1] + length * 0.4
  )
    return;
  const sliding = span(rail, 2) < length / 2;
  if (sliding) {
    if (
      links.neighbors(rail.id).filter((i) => i !== attached).length !== 1 ||
      (second && second.lo[1] <= rail.hi[1])
    )
      return;
  } else if (
    !second ||
    second.hi[1] > rail.hi[1] ||
    span(second, 1) > length / 3 ||
    !links.neighbors(second.id).includes(rail.id) ||
    links.neighbors(second.id).some((i) => i !== rail.id && i !== attached)
  )
    return;
  return { rail, sliding };
}

/** Replay a single verified level against its original print. The caller
 * supplies decoded, hash-checked surfaces and the roster instance. */
export function recoverRetractableBlade(
  asset: IHeldToolInput['asset'],
  raw: IHeldToolInput['studio'],
  level: MountLevel,
  instanceId: string,
): IHeldTool | undefined {
  if (
    !instanceId ||
    asset.designId !== asset.id ||
    raw.reduce((n, s) => n + s.indices.length / 3, 0) !== asset[level].triangles
  )
    return;
  const { height, floor } = galleryBounds(raw);
  const source = stripMesh(raw, G.Upper),
    data = wellGraph(source);
  const candidates = components(data).filter(({ box: { min, max } }) => {
    const length = max.y - min.y;
    return (
      max.x < -height / 4 &&
      max.z < floor + height * 0.6 &&
      min.z > floor &&
      length > height * 0.2 &&
      length > 4 * (max.x - min.x) &&
      length > max.z - min.z
    );
  });
  const found: IHeldTool[] = [];
  for (const part of candidates) {
    const { min, max } = part.box;
    // One corner of the Deva's housing shares a vertex with the blade
    // heel. An edge weld or a second shared point is not separable.
    const split = pointInsert(
      data,
      part,
      (p) => p.y < min.y + (max.y - min.y) * 0.25,
    );
    if (!split) continue;
    const { mesh, id } = split,
      blade = mesh.shells[id];
    const links = new ShellContacts(mesh);
    const seat = bladeSupports(
      links.neighbors(id).map((n) => mesh.shells[n]),
      blade,
      links,
      id,
    );
    if (!seat) continue;
    const grip = railFrame(mesh, blade, seat.rail, seat.sliding);
    const edits = new StripEdits(mesh);
    if (!grip || !edits.remove(blade.triangles)) continue;
    const body = edits.apply(raw),
      tool = edits.removed(raw);
    if (!clearsLegs(body, tool) || continuousToolClearance(body, tool) <= 0)
      continue;
    found.push({
      body,
      tool,
      level,
      grip,
      instanceId,
      shell: source.shellByTriangle[blade.triangles[0]],
      equipmentId: 'retractable-blade',
      owner: S.LEFT_FOREARM,
      location: L.LEFT_ARM,
      modelId: asset.id,
      sourceHash: asset.sourceHash,
      inputHash: asset[level].sha256,
    });
  }
  if (found.length === 1) return found[0];
}

export function pairedRetractableBlade(
  input: IHeldToolInput,
  instanceId: string,
): Readonly<Record<MountLevel, IHeldTool>> | undefined {
  const { asset, geometry, roster } = input;
  if (
    roster.unresolved.includes(instanceId) ||
    !roster.warnings.includes('missing-style:' + instanceId) ||
    ![S.LEFT_HAND, S.LEFT_FOREARM, S.LEFT_UPPER_ARM, S.LEFT_SHOULDER].every(
      (s) => geometry.sections.includes(s),
    )
  )
    return;
  const studio = recoverRetractableBlade(
    asset,
    input.studio,
    MountLevel.Studio,
    instanceId,
  );
  const board =
    studio &&
    recoverRetractableBlade(asset, input.board, MountLevel.Board, instanceId);
  return pairedGrip(studio, board, galleryBounds(input.studio).height);
}
