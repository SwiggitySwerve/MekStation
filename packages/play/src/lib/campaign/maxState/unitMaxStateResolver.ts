/**
 * Construction-maxima resolution for campaign roster units.
 *
 * `IUnitMaxState` is the "full health" reference a unit's current combat
 * state is diffed against — by the repair-queue builder, the maintenance
 * cap, and (per `R9.roster-damage`) the roster card's damage bar. The
 * values themselves are owned by the unit's construction source, so this
 * module resolves them through the SAME authority combat launch uses:
 * `adaptUnit`, which routes `custom-*` refs to the custom-unit source
 * (`customUnitApiService` in the browser, `readServerCustomCombatDefinition`
 * on the server) and every other ref to `CanonicalUnitService`.
 *
 * Nothing is ever substituted. A unit with no ref, a ref whose source
 * disagrees with the roster's recorded `unitSource`, a canonical miss, or
 * a deleted / invalid custom design all resolve to `null` — the campaign
 * keeps no entry for that unit and consumers render their own explicit
 * "unavailable" branch rather than a stock maximum.
 */

import type { CustomUnitDefinitionReader, IAdaptedUnit } from '@/engine/types';
import type {
  AssignedDesignResult,
  AssignedDesignUnit,
  IAssignedDesignSubject,
} from '@/types/campaign/AssignedDesign';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { adaptAssignedConstruction } from '@/engine/adapters/adaptAssignedDesign';
import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import {
  lacksSeats,
  rememberSeats,
  withSeatsAsSaved,
} from '@/lib/campaign/personnel/knownSeats';
import { isVehicleTrade } from '@/lib/campaign/personnel/vehicleCrew';
import {
  designCrewSize,
  designSeats,
  loadCrewCatalog,
} from '@/lib/campaign/personnel/vehicleCrewSize';
import { refMatchesRecordedSource } from '@/lib/campaign/readiness/rosterDesignReference';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
import { customCombatVersionReader } from '@/services/units/customCombatVersionReader';
import { parseRosterUnitSource } from '@/types/campaign/RosterUnitSource';
import { VTOLLocation } from '@/types/construction/UnitLocation';
import { ammoCapacityByBin } from '@/types/gameplay/AmmoTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isSavedDesignVersion } from '@/types/unit/UnitDefinition';
import { maintenanceQuirksOf } from '@/utils/gameplay/quirkModifiers';
import { loadTogether } from '@/utils/loadTogether';
import { logger } from '@/utils/logger';

import { mountedPartsOf } from '../maintenance/maintenanceParts';
import { crewTradeOf } from '../personnel/crewTrade';
import { lacksSpares, rememberSpares, withSparesAsSaved } from './knownSpares';
import { readUnitDesign } from './readUnitDesign';
import {
  lacksSplitWeapons,
  rememberSplitWeapons,
  sameSplitWeapons,
} from './splitWeapons';
import { facilitiesOf, lacksFacilities } from './unitFacilities';
import { unitNewPrice } from './unitNewPrice';

/**
 * The roster fields maxima resolution needs. Structurally satisfied by
 * `IRosterUnitProjection`; declared narrowly so the resolver does not
 * depend on display fields it never reads.
 */
export type IMaxStateRosterUnit = IAssignedDesignSubject;

type AssignedCopy = NonNullable<IUnitMaxState['assignedCopy']>;

/** The identity an assigned copy is recorded under, or null when there is none. */
export function assignedIdentity(
  unit: IMaxStateRosterUnit,
): Omit<AssignedCopy, 'digest'> | null {
  const source = parseRosterUnitSource(unit.unitSource);
  if (!unit.unitRef || source.kind === 'invalid') return null;
  return {
    unitRef: unit.unitRef,
    unitSource: source.source,
    // The server keys a canonical assignment by ref alone.
    ...(source.source === 'custom' && unit.sourceVersion !== undefined
      ? { sourceVersion: unit.sourceVersion }
      : {}),
  };
}

function matchesAssignedCopy(
  unit: IMaxStateRosterUnit,
  copy: AssignedCopy,
): boolean {
  const identity = assignedIdentity(unit);
  return (
    !!identity &&
    copy.unitRef === identity.unitRef &&
    copy.unitSource === identity.unitSource &&
    copy.sourceVersion === identity.sourceVersion
  );
}

/** A roster id alone cannot prove a previous writer read the right version. */
export function matchesAssignedMaxima(
  unit: IMaxStateRosterUnit,
  limits: IUnitMaxState,
): boolean {
  if (limits.unitId !== unit.unitId) return false;
  if (limits.assignedCopy)
    return matchesAssignedCopy(unit, limits.assignedCopy);
  const { unitRef, sourceVersion } = unit;
  if (unitRef && !refMatchesRecordedSource(unitRef, unit.unitSource))
    return false;
  if (unit.unitSource !== 'custom' || sourceVersion === undefined)
    return limits.designRevision === undefined;
  return (
    !!unitRef &&
    isSavedDesignVersion(sourceVersion) &&
    limits.designRevision?.unitRef === unitRef &&
    limits.designRevision.version === sourceVersion
  );
}

/**
 * `adaptUnit` / `adaptAssignedConstruction` are called without `initialDamage`,
 * so these are the construction values, not a post-damage snapshot.
 */
export function unitMaxStateFromAdapted(
  unitId: string,
  adapted: IAdaptedUnit,
  provenance: DesignFacts &
    Pick<IUnitMaxState, 'designRevision' | 'assignedCopy'> = {},
): IUnitMaxState {
  const maxAmmoPerBin = ammoCapacityByBin(adapted.ammoConstruction);
  if (!maxAmmoPerBin) throw new Error('Invalid ammunition bin construction');
  const quirks = maintenanceQuirksOf(adapted.unitQuirks ?? []);
  const mountedParts = mountedPartsOf(adapted);
  const { vehicleInit, aerospaceInit, unitType } = adapted;
  const cruiseMP =
    vehicleInit?.motionType === GroundMotionType.VTOL
      ? vehicleInit.originalCruiseMP
      : undefined;
  const safeThrust = aerospaceInit?.safeThrust;
  const limits: IUnitMaxState = {
    unitId,
    ...provenance,
    ...(quirks.length > 0 ? { maintenanceQuirks: quirks } : {}),
    ...(cruiseMP !== undefined ? { cruiseMP } : {}),
    ...(safeThrust !== undefined ? { safeThrust } : {}),
    ...(unitType === UnitType.SMALL_CRAFT ? { thrustPerEngineHit: 1 } : {}),
    maxArmorPerLocation: { ...adapted.armor },
    maxStructurePerLocation: { ...adapted.structure },
    maxAmmoPerBin,
    ...(mountedParts.length > 0 ? { mountedParts } : {}),
  };
  rememberSplitWeapons(limits, adapted);
  return limits;
}

type DesignFacts = Pick<
  IUnitMaxState,
  | 'newPrice'
  | 'crewRole'
  | 'crewSize'
  | 'mechCrew'
  | 'vesselCrew'
  | 'fieldKitchens'
  | 'mashTheatres'
>;

/** What the campaign reads from the raw design next to its limits. */
export function designFacts(design: unknown): DesignFacts {
  const newPrice = unitNewPrice(design);
  const crewRole = crewTradeOf(design);
  const crewSize = designCrewSize(design);
  const { mechCrew, vesselCrew } = designSeats(design);
  return {
    ...(newPrice && { newPrice }),
    ...(crewRole && { crewRole }),
    ...(crewSize && { crewSize }),
    ...(mechCrew !== undefined && { mechCrew }),
    ...(vesselCrew !== undefined && { vesselCrew }),
    ...facilitiesOf(design, crewRole),
  };
}

/**
 * Resolve one roster unit's construction and its maxima, or `null` when
 * the design cannot be resolved.
 *
 * `adaptUnit` returns `null` on a canonical miss and throws on a missing
 * or unsupported custom design; both mean the same thing here, so the
 * throw is caught and reported as "no maxima" rather than failing the
 * whole roster.
 */
export async function resolveUnitConstruction(
  unit: IMaxStateRosterUnit,
  readCustom?: CustomUnitDefinitionReader,
): Promise<{
  readonly design: IAdaptedUnit;
  readonly limits: IUnitMaxState;
} | null> {
  const unitRef = unit.unitRef;
  if (!unitRef) return null;
  try {
    if (!refMatchesRecordedSource(unitRef, unit.unitSource)) return null;
    const version = unit.sourceVersion;
    let reader = readCustom;
    const pinned = version !== undefined && isCustomCombatReference(unitRef);
    if (pinned) {
      // A latest-only reader cannot prove it supplied the assigned revision.
      if (readCustom) return null;
      reader = customCombatVersionReader(version);
    }
    const adapted = await adaptUnit(unitRef, {}, reader);
    if (!adapted) return null;
    const design =
      adapted.customUnitDefinition ??
      (await getCanonicalUnitService().getById(unitRef));
    await loadCrewCatalog(design);
    return {
      design: adapted,
      limits: unitMaxStateFromAdapted(unit.unitId, adapted, {
        ...(pinned && { designRevision: { unitRef, version } }),
        ...designFacts(design),
      }),
    };
  } catch (error) {
    logger.warn('Could not resolve campaign repair limits', {
      unitId: unit.unitId,
      unitRef,
      version: unit.sourceVersion,
      error,
    });
    return null;
  }
}

/** The maxima alone; see `resolveUnitConstruction`. */
export async function resolveUnitMaxState(
  unit: IMaxStateRosterUnit,
  readCustom?: CustomUnitDefinitionReader,
): Promise<IUnitMaxState | null> {
  return (await resolveUnitConstruction(unit, readCustom))?.limits ?? null;
}

/** Whether a VTOL or aircraft was saved without the movement of its design. */
const lacksMovement = ({
  maxStructurePerLocation,
  cruiseMP,
  safeThrust,
}: IUnitMaxState): boolean =>
  (VTOLLocation.ROTOR in maxStructurePerLocation && cruiseMP === undefined) ||
  ('si' in maxStructurePerLocation && safeThrust === undefined);

/** The design's movement, when the saved maxima are still the design's. */
async function movementOf(
  unit: IMaxStateRosterUnit,
  limits: IUnitMaxState,
  readCustom?: CustomUnitDefinitionReader,
): Promise<Partial<IUnitMaxState> | undefined> {
  const design = await resolveUnitMaxState(unit, readCustom);
  if (!design || !samePoints(design, limits)) return;
  const { cruiseMP, safeThrust, thrustPerEngineHit } = design;
  return {
    ...(cruiseMP !== undefined && { cruiseMP }),
    ...(safeThrust !== undefined && { safeThrust }),
    ...(thrustPerEngineHit !== undefined && { thrustPerEngineHit }),
  };
}

/**
 * A saved entry given the price, upkeep facts, 'Mech engine part, suit part
 * (with the part prices that go with it), crew trade, vehicle crew size or
 * design movement it lacks, else null.
 * Limits and a saved price are kept; a saved custom version is read at that
 * version.
 */
async function withMissingFacts(
  unit: IMaxStateRosterUnit,
  limits: IUnitMaxState,
  readCustom?: CustomUnitDefinitionReader,
): Promise<IUnitMaxState | null> {
  if (lacksSplitWeapons(limits)) {
    const read = await resolveUnitMaxState(unit, readCustom);
    if (read) sameSplitWeapons(read, limits);
  }
  const { unitRef, sourceVersion } = unit;
  const saved = limits.newPrice;
  const mech = saved?.priceGroup?.startsWith('mech');
  const squad = saved?.priceGroup === 'battleArmor';
  const platoon = saved?.priceGroup === 'infantry';
  const priced =
    saved?.upkeep &&
    (saved.enginePart || !mech) &&
    (saved.suitPart || !squad) &&
    (saved.upkeep.infantryMotion || !platoon);
  const still = lacksMovement(limits);
  const uncounted =
    isVehicleTrade(limits.crewRole) && limits.crewSize === undefined;
  const unfed = lacksFacilities(limits);
  const whole = priced && limits.crewRole && !uncounted && !unfed && !still;
  // The server cannot read an unlinked custom design, so none is seated here.
  const seatsUnread = unit.unitSource !== 'custom' && lacksSeats(limits);
  const sparesUnread = mech && lacksSpares(limits);
  if (!unitRef || (whole && !seatsUnread && !sparesUnread)) return null;
  try {
    const design = await readUnitDesign({ unitRef, sourceVersion }, readCustom);
    await loadCrewCatalog(design);
    const {
      newPrice,
      crewRole,
      crewSize,
      mechCrew,
      vesselCrew,
      ...facilities
    } = designFacts(design);
    const seats =
      unit.unitSource === 'custom' ? {} : { crewRole, mechCrew, vesselCrew };
    rememberSeats(limits, seats);
    rememberSpares(limits, newPrice?.spares);
    if (whole) return null;
    const { enginePart = saved?.enginePart, upkeep = saved?.upkeep } =
      newPrice ?? {};
    // Nothing new to add when neither can be read from the design.
    const suitPart = saved?.suitPart ? undefined : newPrice?.suitPart;
    const same =
      enginePart === saved?.enginePart && upkeep === saved?.upkeep && !suitPart;
    const price = !saved
      ? newPrice
      : same || priced
        ? undefined
        : {
            ...saved,
            ...(enginePart && { enginePart }),
            ...(upkeep && { upkeep }),
            ...(suitPart && {
              suitPart,
              partPrices: { ...newPrice?.partPrices, ...saved.partPrices },
            }),
          };
    const trade = limits.crewRole ? undefined : crewRole;
    const movement = still
      ? await movementOf(unit, limits, readCustom)
      : undefined;
    const size = limits.crewSize === undefined ? crewSize : undefined;
    const counted =
      lacksFacilities({ ...limits, crewRole: limits.crewRole ?? trade }) &&
      Object.keys(facilities).length > 0;
    if (!price && !trade && !size && !counted && !movement) return null;
    const next: IUnitMaxState = {
      ...limits,
      ...movement,
      ...(price && { newPrice: price }),
      ...(trade && { crewRole: trade }),
      ...(size && { crewSize: size }),
      ...(counted && facilities),
    };
    // Under what is written, so after everything a save does not get is gone.
    const written = withSparesAsSaved(limits, next);
    rememberSpares(written, newPrice?.spares);
    rememberSeats(written, seats);
    return written;
  } catch (error) {
    logger.warn('Could not read the price and trade of a campaign unit', {
      unitRef,
      error,
    });
    return null;
  }
}

/**
 * Resolve maxima for every roster unit that has no entry yet.
 *
 * Returns newly resolved entries, and verified entries that lacked a new price,
 * a 'Mech engine part, a suit part, a crew trade, a vehicle's crew size or the
 * design's movement, with their maxima unchanged. Units that cannot be resolved are absent from the result.
 */
export async function resolveMissingUnitMaxStates(
  units: readonly IMaxStateRosterUnit[],
  existing: Readonly<Record<string, IUnitMaxState>> | undefined,
  readCustom?: CustomUnitDefinitionReader,
): Promise<Record<string, IUnitMaxState>> {
  // A repeated roster id is only read when the entry before it gave nothing.
  const byId = new Map<string, IMaxStateRosterUnit[]>();
  for (const unit of units)
    byId.set(unit.unitId, [...(byId.get(unit.unitId) ?? []), unit]);
  const entries = await loadTogether([...byId], async ([unitId, same]) => {
    const limits = existing?.[unitId];
    for (const unit of same) {
      const found =
        limits && matchesAssignedMaxima(unit, limits)
          ? await withMissingFacts(unit, limits, readCustom)
          : await resolveUnitMaxState(unit, readCustom);
      if (found) return [[unitId, found] as const];
    }
    return [];
  });
  return Object.fromEntries(entries.flat());
}

/** Reads one persisted roster unit's assigned copy (`fetchAssignedDesign`). */
export type AssignedDesignLookup = (
  unit: AssignedDesignUnit,
) => Promise<AssignedDesignResult>;

const KEEP = Symbol('keep');

function hasRecordedSource(
  unit: IMaxStateRosterUnit,
): unit is IMaxStateRosterUnit & AssignedDesignUnit {
  return parseRosterUnitSource(unit.unitSource).kind !== 'invalid';
}

type BoundCopy = Extract<AssignedDesignResult, { kind: 'bound' }>;

type ReadCopy = ReturnType<typeof copyReader>;

/**
 * Reads equal copies once, for the units of one load. Copies are compared
 * whole, because a digest is only what the answer claims. They are parsed
 * JSON, and so are the facts, of which each unit gets its own.
 */
function copyReader() {
  const reads = new Map<string, ReturnType<typeof read>>();
  const read = async (unitRef: string, copy: BoundCopy) => {
    const adapted = adaptAssignedConstruction(unitRef, copy);
    await loadCrewCatalog(copy.design);
    return { adapted, facts: JSON.stringify(designFacts(copy.design)) };
  };
  return async (unitRef: string, copy: BoundCopy) => {
    const key = JSON.stringify([unitRef, copy.unitSource, copy.design]);
    const pending = reads.get(key) ?? read(unitRef, copy);
    reads.set(key, pending);
    const { adapted, facts } = await pending;
    return { adapted, facts: JSON.parse(facts) as DesignFacts };
  };
}

async function limitsFromAssignedCopy(
  unit: IMaxStateRosterUnit,
  copy: BoundCopy,
  readCopy: ReadCopy,
): Promise<IUnitMaxState | null> {
  const identity = assignedIdentity(unit);
  if (!identity || copy.unitSource !== identity.unitSource) return null;
  try {
    const { adapted, facts } = await readCopy(identity.unitRef, copy);
    return unitMaxStateFromAdapted(unit.unitId, adapted, {
      assignedCopy: { ...identity, digest: copy.digest },
      ...facts,
    });
  } catch (error) {
    logger.warn('Could not read repair limits from the assigned design', {
      unitId: unit.unitId,
      unitRef: identity.unitRef,
      error,
    });
    return null;
  }
}

function sameValues(
  a: Readonly<Record<string, number>>,
  b: Readonly<Record<string, number>>,
): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && a[key] === b[key])
  );
}

/** Whether two entries hold the same armor, structure and ammunition. */
function samePoints(a: IUnitMaxState, b: IUnitMaxState): boolean {
  return (
    sameValues(a.maxArmorPerLocation, b.maxArmorPerLocation) &&
    sameValues(a.maxStructurePerLocation, b.maxStructurePerLocation) &&
    sameValues(a.maxAmmoPerBin, b.maxAmmoPerBin)
  );
}

export function sameMaxima(a: IUnitMaxState, b: IUnitMaxState): boolean {
  return (
    samePoints(a, b) &&
    // Limits saved before quirks were kept take them on the next load.
    String(a.maintenanceQuirks ?? '') === String(b.maintenanceQuirks ?? '')
  );
}

async function nextAssignedLimits(
  unit: IMaxStateRosterUnit,
  limits: IUnitMaxState | undefined,
  lookup: AssignedDesignLookup,
  readCopy: ReadCopy,
): Promise<IUnitMaxState | null | typeof KEEP> {
  // A client can copy the digest without preserving the associated numbers.
  let answer: AssignedDesignResult;
  if (!unit.unitRef) {
    // An unlinked placeholder is never assigned a copy.
    answer = { kind: 'unbound' };
  } else if (!hasRecordedSource(unit)) {
    answer = { kind: 'refused', message: 'invalid recorded source' };
  } else {
    try {
      answer = await lookup(unit);
    } catch (error) {
      answer = { kind: 'refused', message: String(error) };
    }
  }
  if (answer.kind === 'unbound') {
    if (limits?.assignedCopy) return null;
    if (limits && matchesAssignedMaxima(unit, limits))
      return (await withMissingFacts(unit, limits)) ?? KEEP;
    return resolveUnitMaxState(unit);
  }
  if (answer.kind === 'bound') {
    const read = await limitsFromAssignedCopy(unit, answer, readCopy);
    if (!read || !limits) return read;
    const spares = read.newPrice?.spares;
    const next = withSeatsAsSaved(limits, withSparesAsSaved(limits, read));
    // Under what is written: without the seats, which are gone only now.
    rememberSpares(next, spares);
    rememberSeats(limits, read);
    // Equal values need no write: a write on load moves the campaign head.
    const same =
      limits.unitId === unit.unitId &&
      (!limits.assignedCopy ||
        (matchesAssignedMaxima(unit, limits) &&
          limits.assignedCopy.digest === answer.digest)) &&
      sameMaxima(next, limits) &&
      // Limits saved without the design's movement take it on this load.
      next.cruiseMP === limits.cruiseMP &&
      next.safeThrust === limits.safeThrust &&
      next.crewRole === limits.crewRole &&
      // A size the catalog cannot give now keeps the one already saved.
      (next.crewSize === undefined || next.crewSize === limits.crewSize) &&
      next.mechCrew === limits.mechCrew &&
      JSON.stringify(next.vesselCrew) === JSON.stringify(limits.vesselCrew) &&
      next.fieldKitchens === limits.fieldKitchens &&
      next.mashTheatres === limits.mashTheatres &&
      // Limits saved with fewer mounted items, or none, take them on this load.
      next.mountedParts?.length === limits.mountedParts?.length &&
      next.newPrice?.cBills === limits.newPrice?.cBills &&
      next.newPrice?.enginePart === limits.newPrice?.enginePart &&
      next.newPrice?.suitPart === limits.newPrice?.suitPart &&
      // A price saved without the facts of upkeep takes them on this load.
      !next.newPrice?.upkeep === !limits.newPrice?.upkeep &&
      // So do the facts pay by unit type asks.
      next.newPrice?.upkeep?.lam === limits.newPrice?.upkeep?.lam &&
      next.newPrice?.upkeep?.industrial ===
        limits.newPrice?.upkeep?.industrial &&
      next.newPrice?.upkeep?.infantryMotion ===
        limits.newPrice?.upkeep?.infantryMotion;
    if (!same) return next;
    rememberSpares(limits, spares);
    sameSplitWeapons(read, limits);
    return KEEP;
  }
  logger.warn('Assigned design refused; repair limits withheld', {
    unitId: unit.unitId,
    unitRef: unit.unitRef,
    message: answer.message,
  });
  return null;
}

/**
 * Reconcile a persisted roster's maxima with its assigned design copies.
 *
 * The copy is the authority, so a deleted or edited library design and an
 * edited or removed built-in cannot move a unit's limits. Verify stored
 * limits on load, even when the client recorded the expected digest. Only an unbound
 * unit uses the legacy resolution. A refused, unverifiable or failed read
 * never falls back to the latest design: the unit has no limits.
 *
 * Returns only the changes: new limits, or `null` to drop an entry. An
 * empty map means nothing changed.
 */
export async function reconcileAssignedUnitMaxStates(
  units: readonly IMaxStateRosterUnit[],
  existing: Readonly<Record<string, IUnitMaxState>> | undefined,
  lookup: AssignedDesignLookup,
): Promise<ReadonlyMap<string, IUnitMaxState | null>> {
  const byId = new Map<string, IMaxStateRosterUnit>();
  for (const unit of units)
    if (!byId.has(unit.unitId)) byId.set(unit.unitId, unit);
  const changes = new Map<string, IUnitMaxState | null>();
  const readCopy = copyReader();
  const answers = await Promise.all(
    [...byId.values()].map(async (unit) => {
      const limits = existing?.[unit.unitId];
      const next = await nextAssignedLimits(unit, limits, lookup, readCopy);
      return [unit.unitId, next === null && !limits ? KEEP : next] as const;
    }),
  );
  for (const [unitId, next] of answers)
    if (next !== KEEP) changes.set(unitId, next);
  return changes;
}
