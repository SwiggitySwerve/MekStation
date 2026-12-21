/**
 * The CLNT-6S pair bolts to the flat end of the CLNT-2-3T forearm.
 * The original cannon diameter limits single plugs. A shared plate may
 * span the receiver only when both meshes support its entire footprint.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { Box3, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { IMiniatureBody } from '@/components/gameplay/miniatureAssets/pack';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  type ISeatHardpoint,
  isPrimarySeat,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { registerPreviewContacts } from './previewRegistration';
import type { IGalleryPrint } from './selection';

import { matchesBarrel, pairedBarrel } from './barrels';
import { clintSleevePlate } from './clintOutlets';
import { rosterStatus } from './rosters';
import { seatContact } from './seats';
import { matchesStockWeapons } from './stockWeapons';
import { galleryBounds, stripMesh } from './stripMesh';
import { wellGraph } from './stripWells';
import { createGalleryVerifier } from './verify';

const reference = 'clint-clnt-1-2r',
  donor = 'clint-clnt-2-3t',
  target = 'clint-clnt-6s';
const pair = ['laser.er.s3', 'laser.er.s3'] as const;
type Stock = IGalleryPrint['stock'][number];
type Carriers = ReturnType<typeof registerPreviewContacts>['levels'];
interface IFit {
  readonly carrierHash: string;
  readonly hardwareHash: string;
  readonly stockHash: string;
}
type Proof = Readonly<Record<MountLevel, IFit>>;
interface IVariant {
  readonly stockId: string;
  readonly clear: boolean;
  readonly weapons: Stock['status']['weapons'];
  readonly sleeveLasers?: Proof;
}
interface ICandidate {
  readonly referenceId: string;
  readonly modelId: string;
  readonly stockId: string;
  readonly selection: { readonly identified: boolean };
  readonly levels: Carriers;
}

export function canFitSleeveLasers(
  body: Pick<IMiniatureBody, 'referenceId' | 'variantIds'>,
): boolean {
  return body.referenceId === reference && body.variantIds.includes(target);
}

function stockPair(weapons: IVariant['weapons']) {
  return matchesStockWeapons(weapons, [
    [L.RIGHT_ARM, pair],
    [L.LEFT_TORSO, ['laser.er.s2', 'laser.er.s2']],
    [L.HEAD, ['laser.er.s1']],
  ]);
}

function measuredArm(levels: Carriers, level: MountLevel) {
  const roots = [levels.board, levels.studio].map((row) =>
    row.removals.filter((r) => r.location === L.RIGHT_ARM),
  );
  if (
    roots.some((rs) => rs.length !== 1 || rs[0].kind !== 'trim' || rs[0].rear)
  )
    return;
  const axis = pairedBarrel(roots[0][0], roots[1][0]);
  if (!axis) return;
  const { table, stockPlacements } = levels[level];
  const arms = table.hardpoints.filter((s) => s.location === L.RIGHT_ARM);
  if (arms.length !== 1) return;
  const [arm] = arms;
  const fit = arm.barrelFit;
  if (
    !isPrimarySeat(arm) ||
    !arm.customOnly ||
    arm.allowed ||
    arm.section !== S.RIGHT_FOREARM ||
    arm.group !== G.Upper ||
    arm.facing !== HardpointFacing.FRONT ||
    arm.weaponLayouts ||
    arm.saddle ||
    arm.podFace ||
    arm.emptyCover ||
    !fit ||
    fit.socketRadius !== undefined ||
    fit.sleeveWells !== undefined ||
    fit.housingScale !== undefined ||
    fit.housingStyles ||
    fit.rim ||
    !matchesBarrel(arm, axis) ||
    !stockPlacements.some(
      (p) => p.hardpointId === arm.id && p.style === 'autocannon.s1.r5',
    )
  )
    return;
  return arm;
}

/** Remove the single-barrel cap only for this exact pair. The normal
 * shared-plate fitter still limits the full row to one native housing. */
function hardwareFor(
  arm: ISeatHardpoint,
  level: MountLevel,
): typeof seatHardware {
  return (seat, styles, l) =>
    seatHardware(
      seat === arm &&
        l === level &&
        styles.length === 2 &&
        styles.every((s) => s === pair[0])
        ? { ...seat, barrelFit: undefined }
        : seat,
      styles,
      l,
    );
}

function proposed(arm: ISeatHardpoint, level: MountLevel) {
  const hardware = hardwareFor(arm, level);
  const { supports, weapons } = hardware(arm, pair, level);
  return {
    hardware,
    supports,
    hardwareHash: surfaceDigest([...supports, ...weapons.flat()]),
  };
}

/** Require all four corners of the original planar face in the pitched
 * bore frame. The plate must straddle that face and stay inside every edge. */
function supported(
  original: readonly IMiniatureSurface[],
  arm: ISeatHardpoint,
  supports: readonly IMiniatureSurface[],
) {
  const graph = wellGraph(stripMesh(original, G.Upper));
  const plate = clintSleevePlate(graph, galleryBounds(original).height);
  if (!plate || !supports.length) return false;
  const inverse = invertFrame({
    ...arm.anchor.rest,
    origin: seatContact(arm),
    scale: 1,
  });
  const face = new Box3();
  const points = plate.faces.flatMap((f) =>
    [0, 1, 2].map((i) => {
      const p = graph.points[graph.mesh.indices[3 * f + i]];
      const local = new Vector3(...applyFrame(inverse, p.toArray()));
      face.expandByPoint(local);
      return local;
    }),
  );
  for (const x of [face.min.x, face.max.x])
    for (const z of [face.min.z, face.max.z])
      if (
        !points.some(
          (p) => Math.abs(p.x - x) < 1e-5 && Math.abs(p.z - z) < 1e-5,
        )
      )
        return false;
  const { lo, hi } = groupBounds(
    transformByFrame(supports, inverse),
    arm.group,
  );
  return (
    lo[0] > face.min.x &&
    hi[0] < face.max.x &&
    lo[2] > face.min.z &&
    hi[2] < face.max.z &&
    lo[1] < face.min.y &&
    hi[1] > face.max.y
  );
}

export function fitVariantSleeveLasers(
  body: IMiniatureBody,
  print: IGalleryPrint,
  item: Stock,
  levels: Carriers,
  high: readonly IMiniatureSurface[],
  low: readonly IMiniatureSurface[],
): Proof | undefined {
  if (
    item.id !== target ||
    !canFitSleeveLasers(body) ||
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
  function measure(
    level: MountLevel,
    bodySurfaces: readonly IMiniatureSurface[],
  ): IFit | undefined {
    const row = levels[level],
      arm = measuredArm(levels, level);
    if (!arm || row.surfaceHash !== surfaceDigest(bodySurfaces)) return;
    const { hardware, supports, hardwareHash } = proposed(arm, level);
    if (!supported(print[level].original, arm, supports)) return;
    const { table } = row,
      { loadout } = item.roster;
    const verifier = createGalleryVerifier(
      bodySurfaces,
      table,
      level,
      hardware,
    );
    if (
      verifier.checkLoadout(loadout).length ||
      verifier.checkSections().length
    )
      return;
    const result = assembleCustomMount(
      { assetId: donor, bodySurfaces, table, level, loadout },
      hardware,
    );
    return {
      carrierHash: row.surfaceHash,
      hardwareHash,
      stockHash: surfaceDigest(result.surfaces),
    };
  }
  const studio = measure(MountLevel.Studio, high),
    board = studio && measure(MountLevel.Board, low);
  if (studio && board) return { studio, board };
}

export function verifiedSleeveLasers(
  record: ICandidate,
  variant: IVariant,
): boolean {
  const proof = variant.sleeveLasers;
  if (!proof) return proof === undefined;
  if (
    record.referenceId !== reference ||
    record.modelId !== donor ||
    record.stockId !== donor ||
    !record.selection.identified ||
    variant.stockId !== target ||
    !variant.clear ||
    !stockPair(variant.weapons)
  )
    return false;
  return LEVELS.every((level) => {
    const row = record.levels[level],
      fit = proof[level],
      arm = measuredArm(record.levels, level);
    return (
      !!arm &&
      fit?.carrierHash === row.surfaceHash &&
      fit.hardwareHash === proposed(arm, level).hardwareHash &&
      typeof fit.stockHash === 'string' &&
      fit.stockHash !== fit.carrierHash &&
      /^[a-f0-9]{64}$/.test(fit.stockHash)
    );
  });
}

/** A loaded stock candidate can opt into the verified pair. All other
 * loadouts, including a single gun on this arm, use their existing fit. */
export function sleeveLaserHardware(
  record: ICandidate,
  variant: IVariant,
  level: MountLevel,
): typeof seatHardware | undefined {
  if (!verifiedSleeveLasers(record, variant))
    throw Error('Invalid sleeve laser on ' + variant.stockId);
  if (variant.sleeveLasers)
    return hardwareFor(measuredArm(record.levels, level)!, level);
}
