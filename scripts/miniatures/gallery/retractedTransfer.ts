/**
 * Bind a stock rail to its exact artist print. Preserve the common
 * casting up to the first shared joint, which can be the cuff, elbow
 * or shoulder. Never replace an arm on unrelated variants.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type {
  IMiniatureAsset,
  IMiniatureBody,
} from '@/components/gameplay/miniatureAssets/pack';

import { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  composeFrames,
  frameErrors,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { describeMountStyle } from '@/components/gameplay/miniatureWorkshop/loadout/mountStyle';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IHeldTool, IHeldToolInput } from './heldTool';
import type { IGalleryRoster } from './rosters';

import { armClearance } from './replacementArm';
import { recoverRetractableBlade } from './retractableBlade';
import {
  fitRetractedBracket,
  type IRetractedPlacement,
} from './retractedBracket';
import { fitShoulderRail, type IShoulderPodWitness } from './shoulderRail';
import { fitSlidingForearm, type IPodWitness } from './slidingForearm';
import { galleryBounds } from './stripMesh';
import { fitSwordForearm, type ISwordPodWitness } from './swordForearm';
import { recoverRaisedSword } from './swordGrip';
import { pairedGrip } from './toolGrip';

type Body = IHeldTool['body'];

export interface IRetractedTransfer extends Omit<
  IRetractedPlacement,
  'tool' | 'supportShells'
> {
  readonly supportShells: readonly number[];
  readonly pod?: IPodWitness;
  readonly shoulderPod?: IShoulderPodWitness;
  readonly swordPod?: ISwordPodWitness;
  readonly addedSections: readonly S[];
  readonly held: IHeldTool;
  readonly donor: IHeldTool;
  /** All-yaw lower bound for the complete housing, pin and blade. */
  readonly clearance: number;
}

const connections = {
  cuff: { fit: fitRetractedBracket, added: [] },
  elbow: { fit: fitSlidingForearm, added: [S.LEFT_HAND] },
  shoulder: { fit: fitShoulderRail, added: [S.LEFT_FOREARM, S.LEFT_HAND] },
  swordElbow: { fit: fitSwordForearm, added: [S.LEFT_HAND] },
} as const;

interface IRailPair {
  readonly reference: string;
  readonly carrier: string;
  readonly joint: keyof typeof connections;
  readonly donors?: readonly string[];
  readonly sourceIsCarrier?: boolean;
  readonly pod?: readonly string[];
}

// Only the named pairs share a verified casting. Registration, scale,
// setback, section cuts and clearance still come from each pair of GLBs.
const pairs: readonly IRailPair[] = [
  {
    reference: 'grigori-c-grg-o-invictus',
    carrier: 'grigori-c-grg-oa-dominus',
    joint: 'cuff',
  },
  {
    reference: 'preta-c-prt-o-invictus',
    donors: ['preta-c-prt-o-invictus', 'preta-c-prt-ou-exanimus'],
    sourceIsCarrier: true,
    carrier: 'preta-c-prt-oc-comminus',
    joint: 'elbow',
    pod: ['medium-pulse-laser', 'medium-pulse-laser'],
  },
  {
    reference: 'archangel-c-ang-o-invictus',
    carrier: 'archangel-c-ang-oa-dominus',
    joint: 'shoulder',
    pod: ['heavy-ppc'],
  },
  {
    reference: 'deva-c-dva-o-invictus',
    carrier: 'deva-c-dva-ob-infernus',
    joint: 'shoulder',
    pod: ['er-ppc'],
  },
  {
    reference: 'malak-c-mk-o-invictus',
    carrier: 'malak-c-mk-ob-infernus',
    joint: 'shoulder',
    pod: ['er-medium-laser'],
  },
  {
    reference: 'firestarter-fs9-o',
    donors: ['firestarter-fs9-oe'],
    carrier: 'firestarter-fs9-or',
    joint: 'swordElbow',
    pod: ['clan-er-large-laser', 'clan-er-large-laser'],
  },
];

function pairOf(carrier: string, donor: string) {
  return pairs.find(
    (p) =>
      p.carrier === carrier &&
      (p.donors ? p.donors.includes(donor) : p.reference === donor),
  );
}

/** Heat sinks and other internal equipment do not need a socket. */
function armEquipment(roster: IGalleryRoster) {
  return roster.loadout.filter(
    (m) => m.location === L.LEFT_ARM && !describeMountStyle(m).style.internal,
  );
}

export function bladeOnlyArm(
  roster: IGalleryRoster,
  instance: string,
  equipmentId: string,
): boolean {
  const arm = armEquipment(roster);
  return (
    arm.length === 1 &&
    arm[0].instanceId === instance &&
    arm[0].equipmentId === equipmentId
  );
}

function requestedBlade(pair: IRailPair, roster: IGalleryRoster) {
  const equipment = pair.joint === 'swordElbow' ? 'sword' : 'retractable-blade';
  const blades = roster.loadout.filter((m) => m.equipmentId === equipment);
  const [blade] = blades;
  if (
    blades.length === 1 &&
    blade.instanceId &&
    blade.location === L.LEFT_ARM &&
    blade.isRearMounted === false &&
    roster.warnings.includes('missing-style:' + blade.instanceId) &&
    !roster.unresolved.includes(blade.instanceId) &&
    (!pair.pod || bladeOnlyArm(roster, blade.instanceId, equipment))
  )
    return blade;
}

/** Filter before reading any donor mesh. Pairing repeats the same
 * roster check at the boundary where actual meshes are supplied. */
export function canTransferVariantTool(
  body: Pick<IMiniatureBody, 'referenceId'>,
  carrierId: string,
  stockId: string,
  roster: IGalleryRoster,
): boolean {
  const pair = pairOf(carrierId, stockId);
  return (
    !!pair &&
    body.referenceId === pair.reference &&
    !!requestedBlade(pair, roster)
  );
}

export function canTransferRetractedRail(
  body: Pick<IMiniatureBody, 'referenceId'>,
): boolean {
  return pairs.some((p) => p.reference === body.referenceId);
}

/** Replay one level from the two verified source GLBs. The caller binds
 * the canonical roster and manifest to both inputs before accepting it. */
export function recoverRetractedTransfer(
  carrierAsset: IMiniatureAsset,
  carrierRaw: Body,
  donorAsset: IMiniatureAsset,
  donorRaw: Body,
  level: MountLevel,
  instanceId: string,
): IRetractedTransfer | undefined {
  const pair = pairOf(carrierAsset.id, donorAsset.id);
  if (!pair || !instanceId) return;
  const source = pair.sourceIsCarrier ? pair.carrier : pair.reference;
  if (
    ![carrierAsset, donorAsset].every(
      (a) => a.designId === a.id && a.source === source,
    ) ||
    carrierAsset.sourceHash === donorAsset.sourceHash ||
    carrierRaw.reduce((n, s) => n + s.indices.length / 3, 0) !==
      carrierAsset[level].triangles
  )
    return;
  const recover =
    pair.joint === 'swordElbow' ? recoverRaisedSword : recoverRetractableBlade;
  const donor = recover(donorAsset, donorRaw, level, instanceId);
  if (!donor) return;
  const fit = connections[pair.joint].fit(carrierRaw, donorRaw, level, donor);
  if (!fit) return;
  const { tool, sourceToFit, supports } = fit;
  const clearance = armClearance(carrierRaw, supports, tool);
  if (!(clearance > 0)) return;
  const grip = { ...composeFrames(sourceToFit, donor.grip), scale: 1 };
  if (frameErrors(grip).length) return;
  const held: IHeldTool = {
    ...donor,
    body: 'body' in fit ? fit.body : merge([...carrierRaw, ...supports]),
    modelId: carrierAsset.id,
    sourceHash: carrierAsset.sourceHash,
    inputHash: carrierAsset[level].sha256,
    originalTool: donor.tool,
    sourceToFit,
    grip,
    tool,
  };
  return {
    held,
    donor,
    supports,
    sourceToFit,
    clearance,
    addedSections: connections[pair.joint].added,
    ...('pod' in fit ? { pod: fit.pod } : {}),
    ...('shoulderPod' in fit ? { shoulderPod: fit.shoulderPod } : {}),
    ...('swordPod' in fit ? { swordPod: fit.swordPod } : {}),
    supportShells: fit.supportShells,
    recess: fit.recess,
    carrierCuff: fit.carrierCuff,
    donorCuff: fit.donorCuff,
  };
}

export function pairedRetractedTransfer(
  carrier: IHeldToolInput,
  donor: IHeldToolInput,
  body: Pick<IMiniatureBody, 'referenceId' | 'models'>,
): Readonly<Record<MountLevel, IRetractedTransfer>> | undefined {
  const pair = pairOf(carrier.asset.id, donor.asset.id);
  if (!pair || body.referenceId !== pair.reference) return;
  const added: readonly S[] = connections[pair.joint].added;
  for (const { asset, geometry } of [carrier, donor]) {
    const records = body.models.filter((m) => m.designId === asset.id);
    if (
      records.length !== 1 ||
      !isDeepStrictEqual(records[0], asset) ||
      geometry.rigid ||
      geometry.configuration !== C.BIPED ||
      ![S.LEFT_UPPER_ARM, S.LEFT_SHOULDER, S.LEFT_FOREARM, S.LEFT_HAND].every(
        (s) =>
          geometry.sections.includes(s) ===
          (asset === donor.asset || !added.includes(s)),
      )
    )
      return;
  }
  const blade = requestedBlade(pair, donor.roster);
  if (
    !blade ||
    carrier.roster.loadout.some(
      (m) =>
        m.equipmentId === blade.equipmentId ||
        m.instanceId === blade.instanceId,
    )
  )
    return;
  if (pair.pod) {
    const pod = armEquipment(carrier.roster);
    if (
      pod.length !== pair.pod.length ||
      pod.some(
        (m, i) => m.equipmentId !== pair.pod?.[i] || m.isRearMounted !== false,
      )
    )
      return;
  }
  const replay = (level: MountLevel) =>
    recoverRetractedTransfer(
      carrier.asset,
      carrier[level],
      donor.asset,
      donor[level],
      level,
      blade.instanceId,
    );
  const studio = replay(MountLevel.Studio),
    board = studio && replay(MountLevel.Board);
  if (
    !studio ||
    !board ||
    !pairedGrip(
      studio.donor,
      board.donor,
      galleryBounds(donor.studio).height,
    ) ||
    !pairedGrip(
      studio.held,
      board.held,
      galleryBounds(carrier.studio).height,
    ) ||
    Math.abs(studio.sourceToFit.scale / board.sourceToFit.scale - 1) > 0.01
  )
    return;
  return { studio, board };
}
