/**
 * A DV-9D has two matching ER medium lasers on each forearm. Transfer
 * the measured outer optic onto the cover of the former two-tube bank
 * without moving either printed socket or changing custom equipment.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureBody } from '@/components/gameplay/miniatureAssets/pack';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HEEL_INSET,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { registerPreviewContacts } from './previewRegistration';
import type { IGalleryPrint } from './selection';
import type { IRemoval } from './types';

import { pairedBarrel } from './barrels';
import { fittingGate, keepsOnlyGaps } from './fittingIssues';
import { pairedBoardSocket } from './pods';
import { collarMatches, pairedRemovals } from './registration';
import { rosterStatus } from './rosters';
import { fitsCarrier } from './stockHash';
import { matchesStockWeapons } from './stockWeapons';
import { createGalleryVerifier } from './verify';

const donor = 'dervish-dv-6m',
  target = 'dervish-dv-9d';
const style = 'laser.er.s2';
const arms = [
  [L.LEFT_ARM, S.LEFT_FOREARM],
  [L.RIGHT_ARM, S.RIGHT_FOREARM],
] as const;
type Stock = IGalleryPrint['stock'][number];
type Carriers = ReturnType<typeof registerPreviewContacts>['levels'];
interface ISlot {
  readonly hardpointId: string;
  readonly sourceId: string;
  readonly frame: IFrame;
}
interface IFit {
  readonly slots: readonly ISlot[];
  readonly carrierHash: string;
  readonly stockHash: string;
}
type Proof = Readonly<Record<MountLevel, IFit>>;
interface IVariant {
  readonly stockId: string;
  readonly clear: boolean;
  readonly studio: readonly string[];
  readonly board: readonly string[];
  readonly weapons: Stock['status']['weapons'];
  readonly podLasers?: Proof;
}
interface ICandidate {
  readonly referenceId: string;
  readonly modelId: string;
  readonly stockId: string;
  readonly selection: { readonly identified: boolean };
  readonly levels: Carriers;
}
export function canFitPodLasers(
  body: Pick<IMiniatureBody, 'referenceId' | 'variantIds'>,
): boolean {
  return body.referenceId === donor && body.variantIds.includes(target);
}

/** The pod seats and the arm lasers are the fitting's own. */
const ownParts = (slots: readonly ISlot[], weapons: IVariant['weapons']) => [
  ...slots.map((s) => s.hardpointId),
  ...weapons.flatMap((w) => (w.style === style ? [w.instanceId] : [])),
];

/** Never treat partial, rear-facing or mixed arm equipment as a pair. */
function stockPair(weapons: IVariant['weapons']) {
  const missiles = ['missile.mml.s1.r5', 'missile.mml.s1.r5'] as const;
  return matchesStockWeapons(weapons, [
    [L.LEFT_ARM, [style, style]],
    [L.RIGHT_ARM, [style, style]],
    [L.LEFT_TORSO, missiles],
    [L.RIGHT_TORSO, missiles],
  ]);
}

/** Recover the original measurements from both meshes. Only the common
 * lip and axis can guide the board cover, which has its own local pose. */
function pairedRoots({ studio, board }: Carriers) {
  const pairs = pairedRemovals(studio.removals, board.removals);
  if (pairs.size !== 4) return;
  const low: IRemoval[] = [];
  for (const [b, a] of pairs) {
    if (a.kind !== 'wells' || b.kind !== 'wells' || a.rear) return;
    if (a.openings === 2) {
      const socket = pairedBoardSocket(b, a);
      if (!a.face?.wells || socket.face !== a.face) return;
      low.push(socket);
    } else {
      const axis = pairedBarrel(b, a);
      if (!axis) return;
      low.push({ ...b, axis });
    }
  }
  return { studio: studio.removals, board: low };
}

function fittedSlots(row: Carriers[MountLevel], roots: readonly IRemoval[]) {
  const { table, stockPlacements } = row;
  const measured = collarMatches(roots, table.hardpoints, stockPlacements);
  const slots: ISlot[] = [];
  for (const [side, section] of arms) {
    const seats = table.hardpoints.filter((s) => s.location === side);
    const laser = seats.find((s) => s.barrelFit),
      pod = seats.find((s) => s.podFace);
    const face = pod?.podFace,
      wells = face?.profile?.wells;
    if (
      seats.length !== 2 ||
      !laser ||
      !pod ||
      !face ||
      wells?.length !== 2 ||
      !pod.emptyCover ||
      pod.emptyCover.retainDoor ||
      face.profile?.ramp ||
      !measured.get(laser)?.axis ||
      measured.get(pod)?.openings !== 2 ||
      seats.some(
        (s) =>
          s.section !== section || s.group !== pod.group || s.weaponLayouts,
      ) ||
      !stockPlacements.some(
        (p) => p.hardpointId === laser.id && p.style === 'laser.s2',
      ) ||
      !stockPlacements.some(
        (p) => p.hardpointId === pod.id && p.style === 'missile.srm.s1.r2',
      )
    )
      return;
    const from = laser.anchor.rest,
      rest = pod.anchor.rest;
    if (
      !isDeepStrictEqual(from.forward, rest.forward) ||
      Math.hypot(...from.up.map((n, i) => n - rest.up[i])) > 0.001
    )
      return;
    // The optic and its heel keep the smaller socket's scale. The contact
    // sits halfway between the two original mouths on the fitted cover.
    const [a, b] = wells;
    const origin = applyFrame(rest, [
      (a.x + b.x) / 2,
      face.front - (HEEL_INSET * from.scale) / rest.scale,
      (a.z + b.z) / 2,
    ]);
    slots.push({
      hardpointId: pod.id,
      sourceId: laser.id,
      frame: { ...from, origin },
    });
  }
  return slots;
}

function hardwareFor(
  row: Carriers[MountLevel],
  slots: readonly ISlot[],
  level: MountLevel,
): typeof seatHardware {
  const seats = row.table.hardpoints;
  const replacements = new Map<ISeatHardpoint, ISeatHardpoint>();
  for (const slot of slots) {
    const pod = seats.find((s) => s.id === slot.hardpointId)!;
    const laser = seats.find((s) => s.id === slot.sourceId)!;
    replacements.set(pod, {
      ...laser,
      anchor: { ...laser.anchor, rest: slot.frame },
    });
  }
  return (seat, styles, l, sizing) => {
    const optic = replacements.get(seat);
    if (!optic || l !== level || styles.length !== 1 || styles[0] !== style)
      return seatHardware(seat, styles, l, sizing);
    const { supports } = seatHardware(seat, [], level, sizing);
    const { weapons } = seatHardware(optic, styles, level, sizing);
    return { supports, weapons, slotFrames: [optic.anchor.rest] };
  };
}

export function fitVariantPodLasers(
  body: IMiniatureBody,
  print: IGalleryPrint,
  item: Stock,
  levels: Carriers,
  high: readonly IMiniatureSurface[],
  low: readonly IMiniatureSurface[],
  gate = fittingGate(),
): Proof | undefined {
  if (
    item.id !== target ||
    !canFitPodLasers(body) ||
    print.asset.id !== donor ||
    print.asset.designId !== donor ||
    print.stockId !== donor ||
    !print.score.identified ||
    item.status.issues ||
    item.roster.heldTool ||
    item.roster.secondTool ||
    !stockPair(item.status.weapons) ||
    !isDeepStrictEqual(rosterStatus(item.roster, false), item.status)
  )
    return;
  const roots = pairedRoots(levels);
  if (!roots) return;
  const measure = (
    level: MountLevel,
    bodySurfaces: readonly IMiniatureSurface[],
  ): IFit | undefined => {
    const row = levels[level],
      slots = fittedSlots(row, roots[level]);
    if (!slots || row.surfaceHash !== surfaceDigest(bodySurfaces)) return;
    const { table } = row,
      { loadout } = item.roster;
    const hardware = hardwareFor(row, slots, level);
    const verifier = createGalleryVerifier(
      bodySurfaces,
      table,
      level,
      body.tonnage,
      hardware,
    );
    const own = ownParts(slots, item.status.weapons);
    if (
      !gate.allows(level, verifier.checkLoadout(loadout), own) ||
      verifier.checkSections().length
    )
      return;
    const { surfaces } = assembleCustomMount(
      {
        assetId: donor,
        bodySurfaces,
        table,
        level,
        loadout,
        tonnage: body.tonnage,
      },
      hardware,
    );
    return {
      slots,
      carrierHash: row.surfaceHash,
      stockHash: surfaceDigest(surfaces),
    };
  };
  const studio = measure(MountLevel.Studio, high),
    board = studio && measure(MountLevel.Board, low);
  if (studio && board) return { studio, board };
}

export function verifiedPodLasers(
  record: ICandidate,
  variant: IVariant,
): boolean {
  const proof = variant.podLasers;
  if (!proof) return proof === undefined;
  if (
    record.referenceId !== donor ||
    record.modelId !== donor ||
    record.stockId !== donor ||
    !record.selection.identified ||
    variant.stockId !== target ||
    !keepsOnlyGaps(
      variant,
      ownParts(proof.studio?.slots ?? [], variant.weapons),
    ) ||
    !stockPair(variant.weapons)
  )
    return false;
  const roots = pairedRoots(record.levels);
  return (
    !!roots &&
    LEVELS.every((level) => {
      const row = record.levels[level],
        fit = proof[level],
        expected = fittedSlots(row, roots[level]);
      return (
        !!expected &&
        fitsCarrier(fit, row.surfaceHash) &&
        isDeepStrictEqual(fit.slots, expected)
      );
    })
  );
}

/** Replay on the candidate's own table. Unrelated stock keeps its resolver. */
export function podLaserHardware(
  record: ICandidate,
  variant: IVariant,
  level: MountLevel,
): typeof seatHardware | undefined {
  if (!verifiedPodLasers(record, variant))
    throw Error('Invalid pod laser on ' + variant.stockId);
  if (variant.podLasers)
    return hardwareFor(
      record.levels[level],
      variant.podLasers[level].slots,
      level,
    );
}
