/**
 * Isolated candidate geometry only. The source and digest come from the
 * gallery's verified GLB. The original canonical loadout stays unchanged.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';
import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { describeMountStyle } from '@/components/gameplay/miniatureWorkshop/loadout/mountStyle';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IGalleryRoster } from './rosters';
import type { IGalleryGeometry } from './types';

import { turnFit } from './hatchetFit';
import { pairedLeftHatchet } from './heldLeftHatchet';
import { pairedHeldMace } from './heldMace';
import { pairedRetractableBlade } from './retractableBlade';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { pairedSwordGrip } from './swordGrip';
import { continuousToolClearance } from './toolClearance';
import { hatchetGrip, clearsLegs, pairedGrip } from './toolGrip';
import { pairedWristBlade } from './wristBlade';

type Body = readonly IMiniatureSurface[];

/** Input for a single identified print, before any ranged equipment is removed. */
export interface IHeldToolInput {
  readonly asset: IMiniatureAsset;
  readonly geometry: IGalleryGeometry;
  readonly roster: IGalleryRoster;
  readonly studio: Body;
  readonly board: Body;
}

/** A tool turns with the upper motion group and leaves with its physical
 * hand or forearm. The carrier retains all unrelated geometry. */
interface IToolGeometry {
  readonly body: Body;
  readonly tool: Body;
  readonly shells?: readonly number[];
  /** Optional secondary upper fastener and lower shaft shell. */
  readonly fastener?: number;
  readonly shaft?: number;
  /** A trial rotation in radians. sourceToFit records its axis and pivot. */
  readonly adjustment?: number;
  /** Preserve the original donor geometry when only a trial pose clears. */
  readonly originalTool?: Body;
  readonly sourceToFit?: IFrame;
  readonly instanceId: string;
  readonly modelId: string;
  readonly sourceHash: string;
  readonly inputHash: string;
  readonly level: MountLevel;
  readonly shell: number;
  /** The physical grip or rail contact, measured in the print's coordinates. */
  readonly grip: IFrame;
}

export type IHeldTool = IToolGeometry &
  (
    | {
        readonly location: L.RIGHT_ARM;
        readonly owner: S.RIGHT_HAND;
        readonly equipmentId: 'hatchet' | 'sword' | 'mace' | 'smallvibroblade';
      }
    | {
        readonly location: L.LEFT_ARM;
        readonly owner: S.LEFT_HAND;
        readonly equipmentId: 'hatchet' | 'sword';
      }
    | {
        readonly location: L.LEFT_ARM;
        readonly owner: S.LEFT_FOREARM;
        readonly equipmentId:
          | 'mediumvibroblade'
          | 'retractable-blade'
          | 'claw'
          | 'lance';
      }
    | {
        readonly location: L.RIGHT_ARM;
        readonly owner: S.RIGHT_FOREARM;
        readonly equipmentId: 'claw' | 'lance';
      }
  );

export { heldToolPlan } from './heldToolCuts';

function extract(
  input: IHeldToolInput,
  level: MountLevel,
  instanceId: string,
): IHeldTool | undefined {
  const { asset } = input,
    source = input[level];
  const { floor, height } = galleryBounds(source);
  const mesh = stripMesh(source, G.Upper);
  // A double-ended pick can be held diagonally across the hand. Its
  // length in the side view is then greater than its vertical extent.
  const candidates = mesh.shells.filter(
    (s) =>
      s.lo[0] > 0 &&
      s.lo[2] > floor &&
      Math.hypot(span(s, 1), span(s, 2)) > height / 2,
  );
  if (candidates.length !== 1) return;
  const [{ id: shell, triangles }] = candidates;
  const contacts = new ShellContacts(mesh);
  const neighbors = contacts.neighbors(shell);
  if (neighbors.length < 2) return;
  const edits = new StripEdits(mesh);
  if (!edits.remove(triangles)) return;
  const grip = hatchetGrip(mesh, shell, neighbors);
  if (!grip) return;
  const tool = edits.removed(source),
    body = edits.apply(source);
  if (!clearsLegs(body, tool)) return;
  return {
    body,
    tool,
    owner: S.RIGHT_HAND,
    equipmentId: 'hatchet',
    location: L.RIGHT_ARM,
    instanceId,
    modelId: asset.id,
    sourceHash: asset.sourceHash,
    inputHash: asset[level].sha256,
    level,
    shell,
    grip,
  };
}

export function pairedHeldTool(
  input: IHeldToolInput,
): Readonly<Record<MountLevel, IHeldTool>> | undefined {
  const { geometry, roster, asset } = input;
  if (!asset.designId || geometry.rigid || geometry.configuration !== C.BIPED)
    return;
  const items = roster.loadout.filter(
    (m) => describeMountStyle(m).style.family === 'melee',
  );
  if (items.length !== 1) return;
  const [item] = items;
  if (
    !item.instanceId ||
    item.isRearMounted !== false ||
    [MountLevel.Studio, MountLevel.Board].some(
      (level) =>
        input[level].reduce((n, s) => n + s.indices.length / 3, 0) !==
        asset[level].triangles,
    )
  )
    return;
  if (item.location === L.LEFT_ARM) {
    if (item.equipmentId === 'retractable-blade')
      return pairedRetractableBlade(input, item.instanceId);
    if (item.equipmentId === 'sword' && geometry.sections.includes(S.LEFT_HAND))
      return pairedSwordGrip(input, item.instanceId, item.location);
    if (
      item.equipmentId === 'mediumvibroblade' &&
      geometry.sections.includes(S.LEFT_FOREARM) &&
      geometry.sections.includes(S.LEFT_HAND)
    )
      return pairedWristBlade(input, item.instanceId);
    if (
      item.equipmentId === 'hatchet' &&
      geometry.sections.includes(S.LEFT_HAND)
    )
      return pairedLeftHatchet(input, item.instanceId);
    return;
  }
  if (
    item.location !== L.RIGHT_ARM ||
    !geometry.sections.includes(S.RIGHT_HAND)
  )
    return;
  if (item.equipmentId === 'sword')
    return pairedSwordGrip(input, item.instanceId, item.location);
  if (item.equipmentId === 'mace')
    return pairedHeldMace(input, item.instanceId);
  if (item.equipmentId !== 'hatchet') return;
  const studio = extract(input, MountLevel.Studio, item.instanceId);
  const board = studio && extract(input, MountLevel.Board, item.instanceId);
  const height = galleryBounds(input.studio).height;
  const pair = pairedGrip(studio, board, height);
  if (!pair) return;
  // Halve an inward handle lean with the same rotation on both levels.
  // Preserve the exact print when the trial cannot prove separation.
  const [x, , z] = pair.studio.grip.up;
  const adjustment = -Math.atan2(x, z) / 2;
  if (
    adjustment >= 0 ||
    (continuousToolClearance(pair.studio.body, pair.studio.tool) > 0 &&
      continuousToolClearance(pair.board.body, pair.board.tool) > 0)
  )
    return pair;
  const high = turnFit(pair.studio, adjustment);
  const low = high && turnFit(pair.board, adjustment);
  return pairedGrip(high, low, height) ?? pair;
}
