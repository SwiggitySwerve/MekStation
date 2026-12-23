/**
 * The JR7-C, D, K and N carry a centre-torso SRM-4. Seat it on the dorsal
 * rack measured on the same artist's JR7-D print instead of the JR7-F chin
 * (owner ruling, 2026-12-20). The JR7-F, C2 and C3 have no launcher and
 * keep the original fit. The rack must stay on the armour after a head loss.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureBody } from '@/components/gameplay/miniatureAssets/pack';
import type { IGunSizing } from '@/components/gameplay/miniatureAssets/weaponSize';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  HardpointFacing,
  type ISeatHardpoint,
  isPrimarySeat,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { registerPreviewContacts } from './previewRegistration';
import type { IGalleryPrint } from './selection';

import { meshTree } from '../mounts/checks';
import { fittingGate, keepsOnlyGaps } from './fittingIssues';
import {
  measureJennerBackRack,
  rackPlacement,
  type IBackRack,
  type IRackPlacement,
} from './jennerBackRack';
import { rosterStatus } from './rosters';
import { fitsCarrier } from './stockHash';
import { matchesStockWeapons } from './stockWeapons';
import { createGalleryVerifier } from './verify';
import { attached } from './verifyFragments';

const reference = 'jenner-jr7-d',
  model = 'jenner-jr7-f';
const SRM = 'missile.srm.s1.r4';
const laser = 'laser.s2',
  er = 'laser.er.s2';
type Groups = Parameters<typeof matchesStockWeapons>[1];
const twin = (style: typeof laser | typeof er): Groups => [
  [L.LEFT_ARM, [style, style]],
  [L.RIGHT_ARM, [style, style]],
  [L.CENTER_TORSO, [SRM]],
];
/** Complete stock rosters, so a partial or changed loadout never matches. */
const ROSTERS: Readonly<Record<string, Groups>> = {
  'jenner-jr7-c': [
    [L.LEFT_ARM, [laser]],
    [L.RIGHT_ARM, [laser, laser]],
    [L.CENTER_TORSO, [SRM]],
  ],
  'jenner-jr7-d': twin(laser),
  'jenner-jr7-k': twin(laser),
  'jenner-jr7-n': twin(er),
};

type Stock = IGalleryPrint['stock'][number];
type Carriers = ReturnType<typeof registerPreviewContacts>['levels'];
type Table = Carriers[MountLevel]['table'];
interface IFit extends IRackPlacement {
  readonly carrierHash: string;
  readonly hardwareHash: string;
  readonly stockHash: string;
}
type Proof = Readonly<Record<MountLevel, IFit>>;
interface IVariant {
  readonly stockId: string;
  readonly clear: boolean;
  readonly studio: readonly string[];
  readonly board: readonly string[];
  readonly weapons: Stock['status']['weapons'];
  readonly backRack?: Proof;
}
interface ICandidate {
  readonly tonnage: number;
  readonly referenceId: string;
  readonly modelId: string;
  readonly stockId: string;
  readonly selection: { readonly identified: boolean };
  readonly levels: Carriers;
}

export function canFitBackRack(
  body: Pick<IMiniatureBody, 'referenceId' | 'variantIds'>,
): boolean {
  return (
    body.referenceId === reference &&
    body.variantIds.some((id) => Object.hasOwn(ROSTERS, id))
  );
}

function stockRack(id: string, weapons: IVariant['weapons']) {
  return (
    Object.hasOwn(ROSTERS, id) && matchesStockWeapons(weapons, ROSTERS[id])
  );
}

/** The chin socket and the launcher on it are the fitting's own. */
const ownParts = (weapons: IVariant['weapons']) => [
  'ct-front',
  ...weapons.flatMap((w) => (w.style === SRM ? [w.instanceId] : [])),
];

/** The bare centre-torso chin plug that the round-1 fit uses. */
function chinSeat(table: Table): ISeatHardpoint | undefined {
  const seats = table.hardpoints.filter(
    (s) => s.location === L.CENTER_TORSO && s.facing === HardpointFacing.FRONT,
  );
  const [seat] = seats;
  if (
    seats.length !== 1 ||
    seat.id !== 'ct-front' ||
    !isPrimarySeat(seat) ||
    !seat.customOnly ||
    seat.allowed ||
    seat.section !== S.CENTER_TORSO ||
    seat.group !== G.Upper ||
    seat.podFace ||
    seat.emptyCover ||
    seat.barrelFit ||
    seat.weaponLayouts ||
    seat.saddle ||
    seat.launcherGrade !== undefined
  )
    return;
  return seat;
}

function hardwareFor(
  seat: ISeatHardpoint,
  { frame, podFace }: IRackPlacement,
  level: MountLevel,
): typeof seatHardware {
  return (s, styles, l, sizing) => {
    if (s !== seat || l !== level || styles.length !== 1 || styles[0] !== SRM)
      return seatHardware(s, styles, l, sizing);
    const rack = { ...s, anchor: { ...s.anchor, rest: frame }, podFace };
    return {
      ...seatHardware(rack, styles, l, sizing),
      slotFrames: [frame],
    };
  };
}

function hardwareHash(
  seat: ISeatHardpoint,
  fit: IRackPlacement,
  level: MountLevel,
  sizing: IGunSizing,
) {
  const { supports, weapons } = hardwareFor(seat, fit, level)(
    seat,
    [SRM],
    level,
    sizing,
  );
  return surfaceDigest([...supports, ...weapons.flat()]);
}

/** Every rack contact keeps an armour face once the head is gone. */
function heldAfterHeadLoss(
  body: readonly IMiniatureSurface[],
  table: Table,
  hardware: typeof seatHardware,
  seat: ISeatHardpoint,
  level: MountLevel,
  sizing: IGunSizing,
) {
  const omitted = sectionSubtree(S.HEAD, table.configuration);
  const cuts = (table.sectionCuts ?? []).filter((c) =>
    omitted.includes(c.section),
  );
  if (!cuts.length) return false;
  const { supports, weapons } = hardware(seat, [SRM], level, sizing);
  const retained = segmentBodySurfaces(body, omitted, cuts).surfaces;
  return attached(
    meshTree([...supports, ...weapons.flat()]),
    seat.group,
    retained,
  );
}

const measured = new WeakMap<object, IBackRack | undefined>();

export function fitVariantBackRack(
  body: IMiniatureBody,
  print: IGalleryPrint,
  item: Stock,
  levels: Carriers,
  high: readonly IMiniatureSurface[],
  low: readonly IMiniatureSurface[],
  directory: string,
  gate = fittingGate(),
): Proof | undefined {
  if (
    !Object.hasOwn(ROSTERS, item.id) ||
    !canFitBackRack(body) ||
    print.asset.id !== model ||
    print.asset.designId !== model ||
    print.stockId !== model ||
    !print.score.identified ||
    item.status.issues ||
    item.roster.heldTool ||
    item.roster.secondTool ||
    !stockRack(item.id, item.status.weapons) ||
    !isDeepStrictEqual(rosterStatus(item.roster, false), item.status)
  )
    return;
  if (!measured.has(print.studio))
    measured.set(print.studio, measureJennerBackRack(print, body, directory));
  const rack = measured.get(print.studio);
  if (!rack) return;
  function measure(
    level: MountLevel,
    bodySurfaces: readonly IMiniatureSurface[],
  ): IFit | undefined {
    const row = levels[level],
      seat = chinSeat(row.table);
    if (!seat || row.surfaceHash !== surfaceDigest(bodySurfaces)) return;
    const placement = rackPlacement(seat, rack!, bodySurfaces);
    if (!placement) return;
    const { table } = row,
      { loadout } = item.roster;
    const hardware = hardwareFor(seat, placement, level);
    const sizing = { tonnage: body.tonnage, chassisId: table.chassisId };
    const verifier = createGalleryVerifier(
      bodySurfaces,
      table,
      level,
      body.tonnage,
      hardware,
    );
    if (
      !gate.allows(
        level,
        verifier.checkLoadout(loadout),
        ownParts(item.status.weapons),
      ) ||
      verifier.checkSections().length ||
      !heldAfterHeadLoss(bodySurfaces, table, hardware, seat, level, sizing)
    )
      return;
    const result = assembleCustomMount(
      {
        assetId: model,
        bodySurfaces,
        table,
        level,
        loadout,
        tonnage: body.tonnage,
      },
      hardware,
    );
    return {
      ...placement,
      carrierHash: row.surfaceHash,
      hardwareHash: hardwareHash(seat, placement, level, sizing),
      stockHash: surfaceDigest(result.surfaces),
    };
  }
  const studio = measure(MountLevel.Studio, high),
    board = studio && measure(MountLevel.Board, low);
  if (studio && board) return { studio, board };
}

const finite = (v: readonly number[], n: number) =>
  Array.isArray(v) && v.length === n && v.every(Number.isFinite);

/** Both levels carry one rack: the same bore, roll and plate outline. */
function samePlate(a: IFit, b: IFit) {
  return (
    isDeepStrictEqual(a.frame.forward, b.frame.forward) &&
    isDeepStrictEqual(a.frame.up, b.frame.up) &&
    a.podFace.width === b.podFace.width &&
    a.podFace.height === b.podFace.height
  );
}

function validPlacement(seat: ISeatHardpoint, fit: IFit | undefined) {
  if (!fit?.frame || !fit.podFace) return false;
  const { origin, forward, up, scale } = fit.frame;
  const { width, height, front } = fit.podFace;
  const dot = forward[0] * up[0] + forward[1] * up[1] + forward[2] * up[2];
  return (
    finite(origin, 3) &&
    finite(forward, 3) &&
    finite(up, 3) &&
    Math.abs(Math.hypot(...forward) - 1) < 1e-9 &&
    Math.abs(Math.hypot(...up) - 1) < 1e-9 &&
    Math.abs(dot) < 1e-9 &&
    forward[1] > 0 &&
    scale === seat.anchor.rest.scale &&
    [width, height, front].every((n) => Number.isFinite(n) && n > 0)
  );
}

export function verifiedBackRack(
  record: ICandidate,
  variant: IVariant,
): boolean {
  const proof = variant.backRack;
  if (!proof) return proof === undefined;
  if (
    record.referenceId !== reference ||
    record.modelId !== model ||
    record.stockId !== model ||
    !record.selection.identified ||
    !keepsOnlyGaps(variant, ownParts(variant.weapons)) ||
    !stockRack(variant.stockId, variant.weapons) ||
    !proof.studio ||
    !proof.board ||
    !samePlate(proof.studio, proof.board)
  )
    return false;
  return LEVELS.every((level) => {
    const row = record.levels[level],
      fit = proof[level],
      seat = chinSeat(row.table);
    return (
      !!seat &&
      validPlacement(seat, fit) &&
      fitsCarrier(fit, row.surfaceHash) &&
      fit.hardwareHash ===
        hardwareHash(seat, fit, level, {
          tonnage: record.tonnage,
          chassisId: row.table.chassisId,
        })
    );
  });
}

/** The verified rack replaces the chin launcher for the stock SRM-4 only.
 * Any other loadout, including a changed launcher, keeps its existing fit. */
export function backRackHardware(
  record: ICandidate,
  variant: IVariant,
  level: MountLevel,
): typeof seatHardware | undefined {
  if (!verifiedBackRack(record, variant))
    throw Error('Invalid back rack on ' + variant.stockId);
  const fit = variant.backRack?.[level];
  if (fit)
    return hardwareFor(chinSeat(record.levels[level].table)!, fit, level);
}
