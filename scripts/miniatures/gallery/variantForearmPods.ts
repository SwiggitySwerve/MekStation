/**
 * The ON1-M, MA, V and VA carry an arm launcher beside the wrist gun. The
 * K print has one bore per forearm, so a launcher squeezed into it reads
 * at about a sixth of the torso LRM-15. Mount the launcher in a pod on the
 * outboard face of the forearm instead and leave the gun alone in the bore.
 * Wes chose this on 2026-12-20 ("Orion forearm pod").
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type {
  IMiniatureAsset,
  IMiniatureBody,
} from '@/components/gameplay/miniatureAssets/pack';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  sculpt,
  surfaces,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  sculptModule,
  type ModuleStyle,
} from '@/components/gameplay/miniatureAssets/weapons';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { dot, rotation } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  HardpointFacing,
  hardpointTableErrors,
  isPrimarySeat,
  SeatRole,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  add,
  mul,
} from '@/components/gameplay/miniatureWorkshop/sculpture/mesh';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { registerPreviewContacts } from './previewRegistration';
import type { GalleryTable } from './refine';
import type { IGalleryPrint } from './selection';

import { galleryDir, readGalleryLevel } from './inputs';
import { rayHits } from './rayHits';
import { createGalleryVerifier } from './verify';

const model = 'orion-on1-k';
const targets: readonly string[] = [
  'orion-on1-m',
  'orion-on1-ma',
  'orion-on1-v',
  'orion-on1-va',
];
const arms = [
  [L.LEFT_ARM, S.LEFT_FOREARM, 'la-pod'],
  [L.RIGHT_ARM, S.RIGHT_FOREARM, 'ra-pod'],
] as const;
/** The artist's printed torso racks. Like weapons size alike, so an arm rack
 * takes its tube scale from the printed rack of its own missile family. */
const printedRacks: readonly {
  readonly family: string;
  readonly style: ModuleStyle;
  readonly wells: number;
}[] = [
  { family: 'missile.lrm.', style: 'missile.lrm.s2.r15', wells: 15 },
  { family: 'missile.srm.', style: 'missile.srm.s1.r4', wells: 4 },
];
/** Press the pod this far into the forearm crown so it bears on the armor. */
const EMBED = 0.1;
/** The bracket reaches this far past the rack into the forearm. */
const SADDLE_BITE = 0.3;
/** Forward samples along the pod and lateral samples across its face. */
const STEPS = 12;
const ACROSS = [-0.4, -0.2, 0, 0.2, 0.4];

type Stock = IGalleryPrint['stock'][number];
type Weapons = Stock['status']['weapons'];
type Carriers = ReturnType<typeof registerPreviewContacts>['levels'];
interface IFit {
  readonly seats: readonly ISeatHardpoint[];
  readonly carrierHash: string;
  readonly stockHash: string;
}
type Proof = Readonly<Record<MountLevel, IFit>>;
interface IVariant {
  readonly stockId: string;
  readonly weapons: Weapons;
  readonly clear: boolean;
  readonly forearmPods?: Proof;
}
interface ICandidate {
  readonly referenceId: string;
  readonly modelId: string;
  readonly levels: Readonly<
    Record<
      MountLevel,
      { readonly table: GalleryTable; readonly surfaceHash: string }
    >
  >;
}
interface IRack {
  readonly location: L;
  readonly section: S;
  readonly id: string;
  readonly style: ModuleStyle;
}

export function canFitForearmPods(
  body: Pick<IMiniatureBody, 'referenceId' | 'variantIds'>,
): boolean {
  return (
    body.referenceId === model &&
    targets.some((id) => body.variantIds.includes(id))
  );
}

/** An arm with a launcher carries exactly it and one gun, both forward. */
function armRacks(weapons: Weapons): IRack[] | undefined {
  const racks: IRack[] = [];
  for (const [location, section, id] of arms) {
    const mounts = weapons.filter((w) => w.location === location);
    const launchers = mounts.filter((w) => isLauncherStyle(w.style));
    if (!launchers.length) continue;
    if (
      mounts.length !== 2 ||
      launchers.length !== 1 ||
      mounts.some((w) => w.isRearMounted !== false)
    )
      return;
    racks.push({ location, section, id, style: launchers[0].style });
  }
  return racks.length ? racks : undefined;
}

function nativeBounds(style: ModuleStyle) {
  const mesh = surfaces(
    sculpt(MountLevel.Studio, (f) => sculptModule(f, style)),
    G.Upper,
  );
  return groupBounds(mesh, G.Upper);
}

type Vec = readonly [number, number, number];

function oneSeat(
  table: GalleryTable,
  pick: (s: ISeatHardpoint) => boolean,
): ISeatHardpoint | undefined {
  const found = table.hardpoints.filter((s) => isPrimarySeat(s) && pick(s));
  return found.length === 1 ? found[0] : undefined;
}

/** The scale at which a module's face covers its family's printed rack. */
function tubeScale(
  table: GalleryTable,
  style: ModuleStyle,
): number | undefined {
  const printed = printedRacks.find((r) => style.startsWith(r.family));
  if (!printed) return;
  const torso = oneSeat(
    table,
    (s) =>
      s.location === L.LEFT_TORSO &&
      s.podFace?.profile?.wells?.length === printed.wells,
  );
  if (!torso?.podFace) return;
  const native = nativeBounds(printed.style);
  const face = (b: typeof native) => (b.hi[0] - b.lo[0]) * (b.hi[2] - b.lo[2]);
  const { width, height } = torso.podFace;
  return torso.anchor.rest.scale * Math.sqrt((width * height) / face(native));
}

/** Derive every pod from the measured table and the artist's studio print. */
function podSeats(
  table: GalleryTable,
  print: readonly IMiniatureSurface[],
  racks: readonly IRack[],
): ISeatHardpoint[] | undefined {
  const seats: ISeatHardpoint[] = [];
  for (const rack of racks) {
    const scale = tubeScale(table, rack.style);
    if (!scale) return;
    const wrist = oneSeat(
      table,
      (s) => s.location === rack.location && s.barrelFit !== undefined,
    );
    if (!wrist || wrist.section !== rack.section) return;
    const rest = wrist.anchor.rest;
    const [right, forward, up] = rotation(rest);
    const side = Math.sign(rest.origin[0]);
    if (Math.abs(right[0]) < 0.9 || !side) return;
    const outboard: Vec =
      right[0] * side > 0 ? right : [-right[0], -right[1], -right[2]];
    const { lo, hi } = nativeBounds(rack.style);
    const muzzle = (wrist.collarFront ?? 0) * rest.scale;
    const heel = muzzle - hi[1] * scale;
    // The rack keeps its upright face: width outboard, height vertical.
    const half = Math.max(-lo[0], hi[0]);
    const across = (hi[2] - lo[2]) * scale;
    const reach = 2 * half * scale;
    const rays: { lateral: number; hits: number[] }[] = [];
    for (let i = 0; i <= STEPS; i++) {
      const along = add(
        rest.origin,
        mul(forward, heel + ((muzzle - heel) * i) / STEPS),
      );
      for (const k of ACROSS) {
        const from = add(along, mul(up, k * across));
        rays.push({ lateral: k, hits: rayHits(print, from, outboard) });
      }
    }
    // The pod bears on the forearm's outermost point under its footprint.
    // Ignore anything past the pod, but refuse a second part inside it.
    const centre = Math.max(
      ...rays.filter((r) => r.lateral === 0).flatMap((r) => r.hits),
    );
    const limit = centre + reach + 0.5;
    const skin = Math.max(
      ...rays.flatMap((r) => r.hits.filter((d) => d < limit)),
    );
    if (!(centre > 0) || !(skin < centre + 0.5)) return;
    const origin = add(
      add(
        add(rest.origin, mul(forward, heel)),
        mul(outboard, skin - EMBED + half * scale),
      ),
      mul(up, (-(lo[2] + hi[2]) / 2) * scale),
    );
    // A bracket from the rack axis into the forearm, hidden inside the
    // rack, also carries any narrower weapon on the pod.
    const inboard = -Math.sign(dot(outboard, right));
    const bracket = half + SADDLE_BITE / scale;
    seats.push({
      id: rack.id,
      location: rack.location,
      section: rack.section,
      facing: HardpointFacing.FRONT,
      group: wrist.group,
      role: SeatRole.PRIMARY,
      ...(wrist.customOnly ? { customOnly: true as const } : {}),
      anchor: {
        kind: HardpointAnchorKind.SEAT,
        seatId: rack.id,
        rest: {
          origin: [...origin],
          forward: [...forward],
          up: [...up],
          scale,
        },
      },
      saddle: {
        center: [(inboard * bracket) / 2, hi[1] / 4, 0],
        size: [bracket, hi[1] / 2, (hi[2] - lo[2]) / 3],
      },
    });
  }
  return seats;
}

function podTable(
  table: GalleryTable,
  seats: readonly ISeatHardpoint[],
): GalleryTable {
  return { ...table, hardpoints: [...table.hardpoints, ...seats] };
}

function eligible(
  record: Pick<ICandidate, 'referenceId' | 'modelId'>,
  stockId: string,
) {
  return (
    record.referenceId === model &&
    record.modelId === model &&
    targets.includes(stockId)
  );
}

export function fitVariantForearmPods(
  body: IMiniatureBody,
  choice: IGalleryPrint,
  item: Stock,
  levels: Carriers,
  high: readonly IMiniatureSurface[],
  low: readonly IMiniatureSurface[],
): Proof | undefined {
  if (
    !canFitForearmPods(body) ||
    !eligible(
      { referenceId: body.referenceId, modelId: choice.asset.id },
      item.id,
    ) ||
    item.status.issues ||
    item.roster.heldTool ||
    item.roster.secondTool
  )
    return;
  const racks = armRacks(item.status.weapons);
  if (!racks) return;
  const seats = podSeats(levels.studio.table, choice.studio.original, racks);
  if (!seats) return;
  const { loadout } = item.roster;
  const measure = (level: MountLevel): IFit | undefined => {
    const row = levels[level],
      bodySurfaces = level === MountLevel.Studio ? high : low;
    const table = podTable(row.table, seats);
    if (
      row.surfaceHash !== surfaceDigest(bodySurfaces) ||
      hardpointTableErrors(table).length
    )
      return;
    const verify = createGalleryVerifier(bodySurfaces, table, level);
    if (
      verify.checkLoadout(loadout).length ||
      verify.checkLoadout([]).length ||
      verify.checkSections().length
    )
      return;
    const input = {
      assetId: model,
      bodySurfaces,
      table,
      level,
      loadout,
    };
    const { placements, surfaces: assembled } = assembleCustomMount(input);
    if (
      seats.some(
        (s) => placements.filter((p) => p.hardpointId === s.id).length !== 1,
      )
    )
      return;
    // Losing a forearm takes its pod and gun, and nothing else.
    for (const { section } of racks) {
      const omittedSections = sectionSubtree(section, table.configuration);
      const lost = assembleCustomMount({ ...input, omittedSections });
      if (
        !isDeepStrictEqual(
          lost.placements,
          placements.filter((p) => !omittedSections.includes(p.section)),
        )
      )
        return;
    }
    return {
      seats: seats,
      carrierHash: row.surfaceHash,
      stockHash: surfaceDigest(assembled),
    };
  };
  const studio = measure(MountLevel.Studio);
  const board = studio && measure(MountLevel.Board);
  if (studio && board) return { studio, board };
}

/** Everything except the print's forearm crown is checked from the record. */
function consistent(record: ICandidate, variant: IVariant): boolean {
  const proof = variant.forearmPods;
  if (!proof) return true;
  if (!eligible(record, variant.stockId) || !variant.clear) return false;
  const racks = armRacks(variant.weapons);
  if (!racks) return false;
  return LEVELS.every((level) => {
    const row = proof[level];
    return (
      row?.carrierHash === record.levels[level].surfaceHash &&
      Array.isArray(row.seats) &&
      isDeepStrictEqual(row.seats, proof.studio.seats) &&
      row.seats.length === racks.length &&
      row.seats.every((s, i) => s.id === racks[i].id) &&
      row.stockHash !== row.carrierHash &&
      typeof row.stockHash === 'string' &&
      /^[a-f0-9]{64}$/.test(row.stockHash)
    );
  });
}

/** Rebuild the pods from the verified artist print, never from the worker. */
export function verifiedForearmPods(
  asset: IMiniatureAsset,
  record: ICandidate,
  variant: IVariant,
): boolean {
  const proof = variant.forearmPods;
  if (!proof) return proof === undefined;
  const racks = armRacks(variant.weapons);
  if (!racks || !consistent(record, variant) || asset.id !== model)
    return false;
  const seats = podSeats(
    record.levels.studio.table,
    readGalleryLevel(asset, MountLevel.Studio, galleryDir),
    racks,
  );
  return !!seats && isDeepStrictEqual(proof.studio.seats, seats);
}

/** Replay a verified stock candidate on its unchanged artist body. */
export function forearmPodTable(
  record: ICandidate,
  variant: IVariant,
  level: MountLevel,
): GalleryTable {
  if (!consistent(record, variant))
    throw Error('Invalid forearm pod on ' + variant.stockId);
  const table = record.levels[level].table;
  return variant.forearmPods
    ? podTable(table, variant.forearmPods[level].seats)
    : table;
}
