/**
 * The 10S carries one ER PPC on the two angled sleeves of the 5S print.
 * Keep both independent sockets on the donor and every custom loadout.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureBody } from '@/components/gameplay/miniatureAssets/pack';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { rotation } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  hardpointTableErrors,
  HEEL_INSET,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { GalleryTable } from './refine';
import type { IGalleryPrint } from './selection';
import type { IRemoval } from './types';

import { assembleCustomMount, seatHardware } from '../meshMemory';
import { crosses, meshTree } from '../mounts/checks';
import { matchesBarrel, pairedBarrel } from './barrels';
import { fittingGate, keepsOnlyGaps } from './fittingIssues';
import { measuredSeat } from './registration';
import { seatContact } from './seats';
import { fitsCarrier } from './stockHash';
import { stripMesh } from './stripMesh';
import { fragmentTree } from './stripShellGeometry';
import { createGalleryVerifier } from './verify';

const donor = 'thunderbolt-tdr-5s';
const model = 'thunderbolt-primitive';
const target = 'thunderbolt-tdr-10s';
const style = 'ppc.er.s2';
// On this print the 10S PPC needs a little more reach and girth than
// the two machine-gun sleeves suggest. Keep the embedded plug unchanged.
const ppcScale = 1.15;
type Stock = IGalleryPrint['stock'][number];
interface ICarrier {
  readonly table: GalleryTable;
  readonly surfaceHash: string;
  readonly removals: readonly IRemoval[];
}
type Carriers = Readonly<Record<MountLevel, ICarrier>>;
interface IFit {
  readonly seat: ISeatHardpoint;
  readonly carrierHash: string;
  readonly stockHash: string;
}
type Proof = Readonly<Record<MountLevel, IFit>>;
interface IVariant {
  readonly stockId: string;
  readonly weapons: Stock['status']['weapons'];
  readonly clear: boolean;
  readonly studio: readonly string[];
  readonly board: readonly string[];
  readonly wristPpc?: Proof;
}
interface ICandidate {
  readonly referenceId: string;
  readonly modelId: string;
  readonly levels: Carriers;
}

export function canFitWristPpc(
  body: Pick<IMiniatureBody, 'referenceId' | 'variantIds'>,
): boolean {
  return body.referenceId === donor && body.variantIds.includes(target);
}

function singlePpc(weapons: IVariant['weapons']) {
  const left = weapons.filter((w) => w.location === L.LEFT_ARM);
  return (
    left.length === 1 &&
    left[0].style === style &&
    left[0].isRearMounted === false
  );
}

/** The joined socket and the PPC in it are the fitting's own. */
const ownParts = (seat: ISeatHardpoint, weapons: IVariant['weapons']) => [
  seat.id,
  ...weapons.flatMap((w) =>
    w.location === L.LEFT_ARM && w.style === style ? [w.instanceId] : [],
  ),
];

function sleeves(row: ICarrier) {
  return row.removals
    .filter((r) => r.location === L.LEFT_ARM)
    .sort((a, b) => a.center[2] - b.center[2]);
}

/** Span both sleeves and grow away from the fist. The inner edge stays
 * one original sleeve radius from the line through the two heel centers. */
function combinedSeat(levels: Carriers): ISeatHardpoint | undefined {
  const { studio, board } = levels,
    high = sleeves(studio),
    low = sleeves(board);
  if (high.length !== 2 || low.length !== 2) return;
  // The joined PPC replaces the two original sleeve fittings. The split
  // saddles and extra arm points are for the ordinary, independent guns.
  const wrist = (row: ICarrier) =>
    row.table.hardpoints
      .filter((s) => s.location === L.LEFT_ARM && !s.extraPoint)
      .map(measuredSeat);
  const seats = wrist(studio);
  if (seats.length !== 2 || !isDeepStrictEqual(seats, wrist(board))) return;
  const [a, b] = high.map((r, i) => pairedBarrel(low[i], r));
  if (
    !a ||
    !b ||
    high.some(
      (r, i) => r.rear || r.kind !== 'trim' || low[i].kind !== 'trim',
    ) ||
    !matchesBarrel(seats[0], a) ||
    !matchesBarrel(seats[1], b) ||
    seats.some((s) => s.section !== S.LEFT_FOREARM || s.group !== G.Upper) ||
    !isDeepStrictEqual(a.frame.forward, b.frame.forward) ||
    !isDeepStrictEqual(a.frame.up, b.frame.up) ||
    a.width !== b.width
  )
    return;
  const [lower, upper] = seats;
  const [right, forward, up] = rotation(lower.anchor.rest).map(
    (v) => new Vector3(...v),
  );
  const heel = new Vector3(...seatContact(lower)),
    other = new Vector3(...seatContact(upper));
  const spacing = other.clone().sub(heel).dot(up);
  if (!(spacing > a.width && spacing < 1.2 * a.width)) return;
  const width = (a.width + spacing / 2) * ppcScale;
  const reach = ((a.reach + b.reach) / 2 + spacing) * ppcScale;
  const center = heel
    .lerp(other, 0.5)
    .addScaledVector(right, (a.width - width) / 2);
  const rest = lower.anchor.rest;
  const origin = center
    .addScaledVector(forward, -HEEL_INSET * rest.scale)
    .toArray();
  return {
    ...lower,
    anchor: { ...lower.anchor, rest: { ...rest, origin } },
    barrelFit: {
      width: width / rest.scale,
      height: width / rest.scale,
      front: HEEL_INSET + reach / rest.scale,
    },
  };
}

function replace(table: GalleryTable, seat: ISeatHardpoint): GalleryTable {
  return {
    ...table,
    hardpoints: table.hardpoints.flatMap((s) =>
      s.location !== L.LEFT_ARM ? [s] : s.id === seat.id ? [seat] : [],
    ),
  };
}

/** Contact anywhere on the carrier is insufficient. Check both flat cuts
 * independently and exclude every triangle that can leave with the fist. */
function seated(
  body: readonly IMiniatureSurface[],
  row: ICarrier,
  seat: ISeatHardpoint,
  level: MountLevel,
  tonnage: number,
) {
  const hand = row.table.sectionCuts?.find((c) => c.section === S.LEFT_HAND);
  if (!hand?.bounds || hand.plane.normal[1] !== 1) return false;
  const [lower, upper] = sleeves(row);
  const caps = [lower, upper].map((r) => ({
    at: new Vector3(...r.center),
    triangles: [] as number[],
  }));
  const fingers: number[] = [];
  const split = (lower.center[2] + upper.center[2]) / 2;
  const mesh = stripMesh(body, G.Upper),
    p = new Vector3();
  for (let i = 0; i < mesh.indices.length; i += 3) {
    let palm = false;
    let cap: number | undefined;
    for (let j = 0; j < 3; j++) {
      p.fromArray(mesh.positions, mesh.indices[i + j] * 3);
      if (p.y > hand.plane.point[1] && inBounds(p.x, p.y, p.z, hand.bounds))
        palm = true;
      // A triangle across the seam cannot prove contact on either side.
      const k = p.z < split ? 0 : 1;
      if (j === 0) cap = k;
      if (
        cap !== k ||
        Math.abs(p.y - caps[k].at.y) > 1e-4 ||
        p.distanceTo(caps[k].at) >= lower.width
      )
        cap = undefined;
    }
    if (palm) fingers.push(i / 3);
    if (cap !== undefined) caps[cap].triangles.push(i / 3);
  }
  const gun = meshTree(
    seatHardware(seat, [style], level, {
      tonnage,
      chassisId: row.table.chassisId,
    }).weapons[0],
  );
  return (
    fingers.length > 0 &&
    !crosses(gun, fragmentTree(mesh, [{ triangles: fingers }])) &&
    caps.every(
      (c) => c.triangles.length > 0 && crosses(gun, fragmentTree(mesh, [c])),
    )
  );
}

export function fitVariantWristPpc(
  body: IMiniatureBody,
  choice: IGalleryPrint,
  item: Stock,
  levels: Carriers,
  high: readonly IMiniatureSurface[],
  low: readonly IMiniatureSurface[],
  gate = fittingGate(),
): Proof | undefined {
  if (
    item.id !== target ||
    choice.asset.id !== model ||
    !canFitWristPpc(body) ||
    item.status.issues ||
    item.roster.heldTool ||
    item.roster.secondTool ||
    !singlePpc(item.status.weapons)
  )
    return;
  const seat = combinedSeat(levels);
  if (!seat) return;
  function measure(level: MountLevel, seat: ISeatHardpoint): IFit | undefined {
    const row = levels[level],
      bodySurfaces = level === MountLevel.Studio ? high : low;
    const table = replace(row.table, seat);
    if (
      row.surfaceHash !== surfaceDigest(bodySurfaces) ||
      hardpointTableErrors(table).length ||
      !seated(bodySurfaces, row, seat, level, body.tonnage)
    )
      return;
    const { loadout } = item.roster;
    const verifier = createGalleryVerifier(
      bodySurfaces,
      table,
      level,
      body.tonnage,
    );
    const own = ownParts(seat, item.status.weapons);
    if (
      !gate.allows(level, verifier.checkLoadout(loadout), own) ||
      verifier.checkSections().length
    )
      return;
    const result = assembleCustomMount({
      assetId: model,
      bodySurfaces,
      table,
      level,
      loadout,
      tonnage: body.tonnage,
    });
    return {
      seat,
      carrierHash: row.surfaceHash,
      stockHash: surfaceDigest(result.surfaces),
    };
  }
  const studio = measure(MountLevel.Studio, seat);
  const board = studio && measure(MountLevel.Board, seat);
  if (studio && board) return { studio, board };
}

export function verifiedWristPpc(
  record: ICandidate,
  variant: IVariant,
): boolean {
  const proof = variant.wristPpc;
  if (!proof) return proof === undefined;
  if (
    record.referenceId !== donor ||
    record.modelId !== model ||
    variant.stockId !== target ||
    !singlePpc(variant.weapons)
  )
    return false;
  const seat = combinedSeat(record.levels);
  return (
    !!seat &&
    keepsOnlyGaps(variant, ownParts(seat, variant.weapons)) &&
    LEVELS.every((level) => {
      const row = proof[level];
      return (
        fitsCarrier(row, record.levels[level].surfaceHash) &&
        isDeepStrictEqual(row.seat, seat)
      );
    })
  );
}

/** Replay a verified stock candidate on its unchanged artist body. */
export function wristPpcTable(
  record: ICandidate,
  variant: IVariant,
  level: MountLevel,
): GalleryTable {
  if (!verifiedWristPpc(record, variant))
    throw Error('Invalid wrist PPC on ' + variant.stockId);
  const table = record.levels[level].table;
  return variant.wristPpc
    ? replace(table, variant.wristPpc[level].seat)
    : table;
}
