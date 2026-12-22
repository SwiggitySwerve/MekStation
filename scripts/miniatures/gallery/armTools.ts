/**
 * Recover a pair of stock forearm weapons from the same artist print.
 * Keep the pivots on the body. No generated geometry or mirrored donors.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { frameErrors } from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IHeldTool, IHeldToolInput } from './heldTool';
import type { IGalleryGeometry, IStripResult } from './types';

import { contactPoints } from '../mounts/checks';
import { lanceArmPlan, lanceWrists } from './armLances';
import { clawArmPlan, clawWrists } from './clawArms';
import { galleryCutPlan } from './cuts';
import {
  galleryBounds,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { shellTree } from './stripShellGeometry';
import { continuousToolClearance } from './toolClearance';
import { clearsLegs, pairedGrip } from './toolGrip';
import { complementaryTools, pairedWristKind } from './toolPair';

type Shell = IStripMesh['shells'][number];
type Kind = 'claw' | 'lance';
type Plan = ReturnType<typeof galleryCutPlan>;

export interface IArmTools {
  readonly body: IHeldTool['body'];
  readonly tools: readonly [IHeldTool, IHeldTool];
}

export interface IArmToolSource {
  readonly parts: readonly Shell[];
  readonly pivot: Shell;
  readonly lower?: Shell;
  readonly tip: Vector3;
}

const sides = [
  { location: L.LEFT_ARM, owner: S.LEFT_FOREARM },
  { location: L.RIGHT_ARM, owner: S.RIGHT_FOREARM },
] as const;

function forearms({ rigid, configuration, sections }: IGalleryGeometry) {
  return (
    !rigid &&
    configuration === C.BIPED &&
    !sections.includes(S.LEFT_HAND) &&
    !sections.includes(S.RIGHT_HAND) &&
    [
      S.LEFT_UPPER_ARM,
      S.RIGHT_UPPER_ARM,
      S.LEFT_FOREARM,
      S.RIGHT_FOREARM,
    ].every((s) => sections.includes(s))
  );
}

/** Use the knuckles, not the tips, for the direction of a curled claw. */
function claws(mesh: IStripMesh): IArmToolSource[] {
  return clawWrists(mesh).map(([pivot, ...parts]) => {
    const tip = new Vector3();
    for (const joint of parts.slice(1, 4))
      tip.add(new Vector3(...joint.lo)).add(new Vector3(...joint.hi));
    return { parts, pivot, tip: tip.divideScalar(6) };
  });
}

export function recoverWristPair(
  asset: IHeldToolInput['asset'],
  source: IHeldToolInput['studio'],
  level: MountLevel,
  equipmentId: Kind,
  instances: readonly string[],
): IArmTools | undefined {
  if (
    !asset.id ||
    asset.designId !== asset.id ||
    instances.length !== 2 ||
    !instances.every(Boolean) ||
    instances[0] === instances[1]
  )
    return;
  if (
    source.reduce((n, s) => n + s.indices.length / 3, 0) !==
    asset[level].triangles
  )
    return;
  const upper = stripMesh(source, G.Upper);
  const lower =
    equipmentId === 'lance' ? stripMesh(source, G.Lower) : undefined;
  const found = lower ? lanceWrists(upper, lower) : claws(upper);
  if (found.length !== 2) return;
  const high = new StripEdits(upper),
    low = lower && new StripEdits(lower);
  const both = found.flatMap((p) => p.parts.flatMap((s) => s.triangles));
  if (
    !high.remove(both) ||
    (low && !low.remove(found.flatMap((p) => p.lower?.triangles ?? [])))
  )
    return;
  const torso = high.apply(source),
    body = low ? low.apply(torso) : torso;
  function piece(i: 0 | 1): IHeldTool | undefined {
    const matches = found.filter(({ parts, pivot }) =>
      [pivot, ...parts].every((s) => (i === 0 ? s.hi[0] < 0 : s.lo[0] > 0)),
    );
    if (matches.length !== 1) return;
    const { parts, pivot, lower: cap, tip } = matches[0];
    const edits = new StripEdits(upper);
    if (!edits.remove(parts.flatMap((s) => s.triangles))) return;
    const tool = [...edits.removed(source)];
    if (cap && lower) {
      const base = new StripEdits(lower);
      if (!base.remove(cap.triangles)) return;
      tool.push(...base.removed(source).map((s) => ({ ...s, group: G.Upper })));
      if (stripMesh(tool, G.Upper).shells.length !== 1) return;
    }
    const shell = parts[0].id;
    const hits = contactPoints(
      shellTree(upper, shell),
      shellTree(upper, pivot.id),
    );
    if (hits.length < 3) return;
    const band = new Box3().setFromPoints(hits);
    const origin = band.getCenter(new Vector3());
    const forward = tip.clone().sub(origin).normalize();
    const up = new Vector3(1, 0, 0).cross(forward).normalize();
    const grip = {
      origin: origin.toArray(),
      forward: forward.toArray(),
      up: up.toArray(),
      scale: 1,
    };
    if (frameErrors(grip).length || !clearsLegs(body, tool)) return;
    return {
      ...sides[i],
      equipmentId,
      instanceId: instances[i],
      body,
      tool,
      level,
      modelId: asset.id,
      sourceHash: asset.sourceHash,
      inputHash: asset[level].sha256,
      grip,
      shell,
      shells: parts.map((s) => s.id),
      ...(cap ? { shaft: cap.id } : {}),
    };
  }
  const left = piece(0),
    right = left && piece(1);
  if (left && right) return { body, tools: [left, right] };
}

export function pairedArmTools(
  input: IHeldToolInput,
): Readonly<Record<MountLevel, IArmTools>> | undefined {
  const { asset, geometry, roster } = input;
  if (!asset.id || asset.designId !== asset.id || !forearms(geometry)) return;
  const arms = sides.map(({ location }) =>
    roster.loadout.filter((m) => m.location === location),
  );
  if (arms.some((group) => group.length !== 1)) return;
  const kind = arms[0][0].equipmentId;
  if (!pairedWristKind(kind)) return;
  const instances: string[] = [];
  for (const [item] of arms) {
    const { instanceId } = item;
    if (
      !instanceId ||
      item.equipmentId !== kind ||
      item.isRearMounted !== false ||
      instances.includes(instanceId) ||
      roster.unresolved.includes(instanceId) ||
      !roster.warnings.includes('missing-style:' + instanceId)
    )
      return;
    instances.push(instanceId);
  }
  const studio = recoverWristPair(
    asset,
    input.studio,
    MountLevel.Studio,
    kind,
    instances,
  );
  const board =
    studio &&
    recoverWristPair(asset, input.board, MountLevel.Board, kind, instances);
  if (!studio || !board) return;
  const height = galleryBounds(input.studio).height;
  if (studio.tools.every((tool, i) => pairedGrip(tool, board.tools[i], height)))
    return { studio, board };
}

/** Recompute support on the ranged-stripped carrier. Only the arm cuts
 * are replaced. All other selectors retain their original measurements. */
export function armToolPlan(
  { tools, body }: IArmTools,
  strip: IStripResult,
  geometry: IGalleryGeometry,
  preexistingPlan?: Plan,
): Plan | undefined {
  if (
    !forearms(geometry) ||
    tools.length !== 2 ||
    !complementaryTools(...tools) ||
    // A claw can cross the knee between standing twist stops. Keep its
    // measured geometry available for review, but withhold the entire pair.
    tools.some(
      (t) =>
        t.body !== body ||
        !clearsLegs(strip.surfaces, t.tool) ||
        !(continuousToolClearance(strip.surfaces, t.tool) > 0),
    )
  )
    return;
  const plan = preexistingPlan ?? galleryCutPlan(strip.surfaces, geometry);
  if (tools[0].equipmentId === 'lance')
    return lanceArmPlan(tools, strip.surfaces, geometry, plan);
  const claw = clawArmPlan(
    { surfaces: strip.surfaces, geometry, cuts: plan.refined },
    tools,
  );
  if (claw) return { seed: plan.seed, refined: claw.cuts };
}
