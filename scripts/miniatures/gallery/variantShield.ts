/**
 * The CN11-OE has no right wrist. Only the independently labelled CN11-OD
 * casting can supply both hands and its four distinct torso inserts.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import type {
  IMiniatureAsset,
  IMiniatureBody,
} from '@/components/gameplay/miniatureAssets/pack';
import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';

import {
  LEVELS,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { hardpointTableErrors } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { describeMountStyle } from '@/components/gameplay/miniatureWorkshop/loadout/mountStyle';
import {
  createSourceMountIdAllocator,
  recoveredMountInstanceId,
} from '@/services/units/unitLoaderService/mountInstanceId';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IHeldToolInput } from './heldTool';
import type { IGalleryRoster } from './rosters';

import {
  checkedGalleryUnit,
  physicalSectionsForBody,
} from '../mounts/hardpoints';
import { fittingGate, keepsOnlyGaps } from './fittingIssues';
import { galleryDir, readGalleryLevel } from './inputs';
import { rosterStatus } from './rosters';
import { distance } from './seats';
import {
  shieldLevel,
  shieldParts,
  matchesShieldSource,
} from './shieldAssembly';
import { gripDirections, shieldTurn } from './shieldGrip';
import { shieldInserts } from './shieldWeapons';
import { pairedGrip } from './toolGrip';
import { rosterWithGrip } from './toolPrint';
import { indices } from './verifyClearance';

const carrierId = 'centurion-cn11-oe';
const stock = 'centurion-cn11-od';
const source = 'centurion-cn11-o';

export function canFitVariantShield(
  body: Pick<IMiniatureBody, 'referenceId'>,
): boolean {
  return body.referenceId === 'centurion-cn9-a';
}

export function shieldPrint(
  body: IMiniatureBody,
  carrier: IMiniatureAsset,
  stockId: string,
): IMiniatureAsset | undefined {
  if (
    !canFitVariantShield(body) ||
    carrier.id !== carrierId ||
    stockId !== stock
  )
    return;
  function identified(id: string) {
    const matches = body.models.filter((m) => m.id === id || m.designId === id);
    const [m] = matches;
    if (
      body.variantIds.includes(id) &&
      matches.length === 1 &&
      m.id === id &&
      m.designId === id &&
      m.source === source
    )
      return m;
  }
  const donor = identified(stock);
  if (
    donor &&
    donor.sourceHash !== carrier.sourceHash &&
    isDeepStrictEqual(identified(carrierId), carrier)
  )
    return donor;
}

function stockPair() {
  const cells = checkedGalleryUnit(stock, C.BIPED)
    .criticalSlots as IRawSerializedUnit['criticalSlots'];
  if (!cells) return;
  const specs = [
    ['RIGHT_ARM', 'hatchet', 'Hatchet (OMNIPOD)', 4],
    ['LEFT_ARM', 'mediumshield', 'ISMediumShield (OMNIPOD)', 5],
  ] as const;
  const pair = [];
  for (const [name, equipmentId, label, count] of specs) {
    const location = L[name];
    const slots = cells[name]?.flatMap((s, i) => (s === label ? [i] : []));
    if (
      !slots ||
      slots.length !== count ||
      Object.values(cells)
        .flat()
        .filter((s) => s === label).length !== count
    )
      return;
    const key = recoveredMountInstanceId(equipmentId, [{ location, slots }]);
    pair.push({ location, equipmentId, slots, key });
  }
  return pair;
}

type Weapons = ReturnType<typeof rosterStatus>['weapons'];

/** The casting has a rear lens, a nine-well rack and two forward lenses.
 * Verify the loader's instance order before associating any of those parts. */
function nativeWeapons(weapons: Weapons) {
  const next = createSourceMountIdAllocator();
  return isDeepStrictEqual(
    weapons,
    shieldInserts.map(([name, id, isRearMounted, style]) => ({
      instanceId: next(L[name], id),
      location: L[name],
      isRearMounted,
      style,
    })),
  );
}

type Level = NonNullable<ReturnType<typeof shieldLevel>>['proof'];
interface IShieldFit {
  readonly modelId: string;
  readonly sourceHash: string;
  readonly studio: Level;
  readonly board: Level;
}

export function fitVariantShield(
  input: IHeldToolInput,
  tonnage: number,
  gate = fittingGate(),
):
  | {
      readonly roster: IGalleryRoster;
      readonly status: ReturnType<typeof rosterStatus>;
      readonly proof: IShieldFit;
    }
  | undefined {
  const { asset, geometry, roster } = input;
  if (
    asset.id !== stock ||
    asset.designId !== stock ||
    asset.source !== source ||
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    !isDeepStrictEqual(
      geometry.sections,
      physicalSectionsForBody(stock, C.BIPED),
    ) ||
    roster.heldTool ||
    roster.secondTool ||
    roster.unresolved.length ||
    LEVELS.some((level) => indices(input[level]) !== 3 * asset[level].triangles)
  )
    return;
  const pair = stockPair();
  const { weapons, issues } = rosterStatus(roster, false);
  if (!pair || issues !== 1 || !nativeWeapons(weapons)) return;
  const [axe, guard] = pair;
  const visible = roster.loadout.filter((m) =>
    ['shield', 'melee'].includes(describeMountStyle(m).style.family),
  );
  if (
    visible.length !== 2 ||
    !roster.warnings.includes('missing-style:' + axe.key) ||
    !roster.warnings.includes('fitting:' + guard.key) ||
    pair.some(({ key, equipmentId, location, slots }) => {
      const [m] = visible.filter((p) => p.instanceId === key);
      return (
        !m ||
        m.equipmentId !== equipmentId ||
        m.location !== location ||
        m.isRearMounted !== false ||
        m.splitSlots ||
        m.spreadSlots ||
        !isDeepStrictEqual(m.slots, slots)
      );
    })
  )
    return;
  const high = shieldParts(input.studio);
  const low = high && shieldParts(input.board, high.casting);
  if (
    !high ||
    !low ||
    distance(high.adjusted.grip.origin, low.adjusted.grip.origin) >
      0.01 * high.height
  )
    return;
  const studio = shieldLevel(
    input,
    MountLevel.Studio,
    high,
    weapons,
    axe.key,
    guard.key,
    tonnage,
    gate,
  );
  const board =
    studio &&
    shieldLevel(
      input,
      MountLevel.Board,
      low,
      weapons,
      axe.key,
      guard.key,
      tonnage,
      gate,
    );
  if (
    !studio ||
    !board ||
    !pairedGrip(studio.hatchet, board.hatchet, high.height)
  )
    return;
  const fitted = rosterWithGrip(roster, studio.hatchet);
  const status = rosterStatus(fitted, false);
  if (fitted.heldTool !== axe.key || status.issues) return;
  // The native hand belongs to this proof. Never count it on the OE carrier.
  const cleaned: IGalleryRoster = { ...roster, warnings: fitted.warnings };
  return {
    roster: cleaned,
    status,
    proof: {
      modelId: stock,
      sourceHash: asset.sourceHash,
      studio: studio.proof,
      board: board.proof,
    },
  };
}

/** Check inexpensive claims first, then rebuild both native prints from
 * their verified GLBs. Worker replay also checks the canonical loadout. */
export function verifiedVariantShield(
  body: IMiniatureBody,
  asset: IMiniatureAsset,
  variant: {
    readonly stockId: string;
    readonly shieldFit?: IShieldFit;
    readonly clear: boolean;
    readonly heldTool?: string;
    readonly secondTool?: string;
    readonly weapons: Weapons;
    readonly warnings: readonly string[];
    readonly unresolved: readonly string[];
    readonly studio: readonly string[];
    readonly board: readonly string[];
  },
): boolean {
  const { stockId, shieldFit: proof, weapons } = variant;
  // Without the fit the OE carrier still has no style for the hatchet.
  if (proof === undefined)
    return !(
      canFitVariantShield(body) &&
      asset.id === carrierId &&
      stockId === stock &&
      !variant.warnings?.some((w) => w.startsWith('missing-style:'))
    );
  const donor = shieldPrint(body, asset, stockId);
  if (
    !donor ||
    !proof ||
    proof.modelId !== stock ||
    proof.sourceHash !== donor.sourceHash ||
    variant.heldTool ||
    variant.secondTool ||
    variant.unresolved.length ||
    !nativeWeapons(weapons)
  )
    return false;
  const pair = stockPair();
  if (
    !pair ||
    !keepsOnlyGaps(
      variant,
      pair.map((p) => p.key),
    ) ||
    variant.warnings.some((w) => w.startsWith('missing-style:')) ||
    !variant.warnings.includes('fitting:' + pair[1].key)
  )
    return false;
  const sections = physicalSectionsForBody(stock, C.BIPED);
  for (const level of LEVELS) {
    const fit = proof[level];
    if (
      !fit ||
      fit.inputHash !== donor[level].sha256 ||
      fit.guns?.length !== shieldInserts.length ||
      fit.losses?.length !== 10 ||
      fit.hatchet?.instanceId !== pair[0].key ||
      fit.hatchet.owner !== S.RIGHT_HAND ||
      fit.hatchet.gripDirections !== gripDirections ||
      fit.shield?.instanceId !== pair[1].key ||
      fit.shield.owner !== S.LEFT_HAND ||
      fit.shield.contacts !== 12 ||
      fit.shield.adjustment !== shieldTurn ||
      fit.table?.chassisId !== stock ||
      fit.table.configuration !== C.BIPED ||
      fit.table.rigid ||
      !isDeepStrictEqual(fit.table.sections, sections) ||
      hardpointTableErrors(fit.table).length
    )
      return false;
  }
  const high = shieldParts(
    readGalleryLevel(donor, MountLevel.Studio, galleryDir),
  );
  if (
    !high ||
    !matchesShieldSource(
      high,
      proof.studio,
      weapons,
      MountLevel.Studio,
      body.tonnage,
    )
  )
    return false;
  const low = shieldParts(
    readGalleryLevel(donor, MountLevel.Board, galleryDir),
    high.casting,
  );
  return (
    !!low &&
    matchesShieldSource(
      low,
      proof.board,
      weapons,
      MountLevel.Board,
      body.tonnage,
    )
  );
}
