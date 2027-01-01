import type { CustomUnitDefinitionReader, IAdaptedUnit } from '@/engine/types';
import type {
  AssignedDesignUnit,
  AssignedDesignResult,
  IAssignedCatalogUnit,
} from '@/types/campaign/AssignedDesign';
import type {
  BattleUnitManifest,
  BattleUnitManifestEntry,
} from '@/types/campaign/BattleUnitManifest';
import type { IBattleAlly } from '@/types/campaign/ContractBattle';
import type { IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';

import { DEFAULT_PILOT_SKILLS } from '@/constants/PilotConstants';
import { adaptAssignedConstruction } from '@/engine/adapters/adaptAssignedDesign';
import { adaptUnit } from '@/engine/adapters/CompendiumAdapter';
import { detachCustomCombatSnapshot } from '@/engine/InteractiveSession.recovery';
import { allyAssignments } from '@/lib/battle-session/allyAssignments';
import { UNKNOWN_PILOT_REF } from '@/lib/campaign/pilotRefPlaceholder';
import { refMatchesRecordedSource } from '@/lib/campaign/readiness/rosterDesignReference';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { isCustomCombatReference } from '@/services/units/customCombatDefinition';
import { customCombatVersionReader } from '@/services/units/customCombatVersionReader';
import {
  GameSide,
  type IGameCreatedPayload,
  type IGameUnit,
} from '@/types/gameplay';
import { assertFamilyInCampaign } from '@/types/unit/CombatUnitFamily';
import { parseUnitReference } from '@/types/unit/UnitIndex';
import { sameNormalizedUnitIdentity } from '@/types/unit/UnitReference';
import { arrivalsOfSide } from '@/utils/gameplay/arrivalTurn';
import { projectAssignedPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';
import { assertSkirmishUnitReference } from '@/utils/gameplay/preBattleSessionBuilder';
import { itemAt } from '@/utils/indexed';
import { composeUnitName } from '@/utils/unit/composeUnitName';

import { assignedPilot } from './assignedPilot';

type ForceAssignment = IForce['assignments'][number];
type AssignedForceUnit = ForceAssignment & { unitId: string };

/** The roster fields that prove which design revision a slot fights as. */
export type CampaignRosterBinding = AssignedDesignUnit;

type CampaignDesignReader = (
  unit: AssignedDesignUnit,
) => AssignedDesignResult | Promise<AssignedDesignResult>;

type CampaignDefinitionReader = (
  unit: CampaignRosterBinding,
) => CustomUnitDefinitionReader;

interface IBuildPreparedBattleDataInput {
  /** A server can resolve unbound opponents from its local catalog. */
  adaptUnbound?: typeof adaptUnit;
  readCampaignDesign?: CampaignDesignReader;
  /** Node launches supply the construction admitted before encounter creation. */
  campaignDefinitionReader?: CampaignDefinitionReader;
  playerForce: IForce | undefined;
  opponentForce: IForce | undefined;
  pilots: readonly IPilot[];
  /**
   * Roster of the campaign this launch is linked to. Omitted for launches
   * with no campaign (skirmish). `null` means the launch is linked to a
   * campaign whose roster is not loaded, so no roster-linked slot can prove
   * its assigned revision.
   */
  campaignRoster?: readonly CampaignRosterBinding[] | null;
  /** The battle's optional rules; they decide whether pilots start with Edge. */
  readonly optionalRules?: readonly string[];
  /** Units beside the player's force that the computer plays. */
  readonly allies?: readonly IBattleAlly[];
  /** The encounter's late units (`IMapConfiguration.arrivals`). */
  readonly arrivals?: Readonly<Record<string, number>> | null;
  /** Aircraft that start on the ground (`IMapConfiguration.onGround`). */
  readonly onGround?: readonly string[] | null;
  /** Who starts in which vehicle (`IMapConfiguration.aboard`). */
  readonly aboard?: Readonly<Record<string, string>> | null;
}

export interface IPreparedBattleData {
  assignedCatalogUnits?: readonly IAssignedCatalogUnit[];
  playerAdapted: IAdaptedUnit[];
  opponentAdapted: IAdaptedUnit[];
  gameUnits: IGameUnit[];
  /**
   * T1: roster unit per player session unit, keyed by the exact session id
   * built here. Campaign-side only; never part of `gameUnits`.
   */
  unitManifest: BattleUnitManifest;
}

function hasAssignedUnit(
  assignment: ForceAssignment,
): assignment is AssignedForceUnit {
  return typeof assignment.unitId === 'string' && assignment.unitId.length > 0;
}

function getAssignedPilot(
  pilotId: string | null,
  pilots: readonly IPilot[],
): IPilot | undefined {
  return assignedPilot(pilotId, (id) => pilots.find((item) => item.id === id));
}

function getAssignedPilotDisplayName(
  pilotId: string | null,
  pilots: readonly IPilot[],
): string | undefined {
  const pilot = getAssignedPilot(pilotId, pilots);
  return pilot?.callsign ?? pilot?.name;
}

function buildSessionUnitId(
  side: GameSide,
  slotIndex: number,
  unitRef: string,
): string {
  return `${side}-${slotIndex + 1}-${unitRef}`;
}

/** The units as this battle names them, an aircraft of `onGround` landed. */
function withSessionScopedAdaptedUnitIds(
  assignments: readonly AssignedForceUnit[],
  adaptedUnits: readonly IAdaptedUnit[],
  side: GameSide,
  onGround: readonly string[] | null | undefined,
): IAdaptedUnit[] {
  return adaptedUnits.map((unit, index) => {
    const slot = assignments[index];
    return {
      ...unit,
      id: buildSessionUnitId(side, index, slot?.unitId ?? unit.id),
      ...(unit.aerospaceInit &&
        slot &&
        onGround?.includes(slot.id) && {
          aerospaceInit: { ...unit.aerospaceInit, altitude: 0 },
        }),
    };
  });
}

/**
 * A roster-linked slot fights as the revision its campaign roster unit was
 * assigned, never the library's latest save. The roster unit is found by
 * exact id and must name the same reference and source as the slot. A
 * custom unit with a pinned `sourceVersion` reads exactly that version;
 * unlinked slots, canonical units and unversioned legacy custom units keep
 * the default reader.
 */
function rosterBinding(
  assignment: AssignedForceUnit,
  campaignRoster: readonly CampaignRosterBinding[] | null | undefined,
): CampaignRosterBinding | undefined {
  const rosterUnitId = assignment.rosterUnitId;
  if (campaignRoster === undefined || !rosterUnitId) return undefined;
  if (campaignRoster === null) {
    throw new Error(
      `Roster unit '${rosterUnitId}' cannot launch: the linked campaign roster is not loaded`,
    );
  }
  const matches = campaignRoster.filter((unit) => unit.unitId === rosterUnitId);
  const [rosterUnit, duplicate] = matches;
  if (!rosterUnit || duplicate) {
    throw new Error(
      `Roster unit '${rosterUnitId}' is not uniquely present in the linked campaign roster`,
    );
  }
  if (
    !rosterUnit.unitRef ||
    !sameNormalizedUnitIdentity(rosterUnit.unitRef, assignment.unitId)
  ) {
    throw new Error(
      `Roster unit '${rosterUnitId}' is assigned '${rosterUnit.unitRef ?? 'no unit'}', not '${assignment.unitId}'`,
    );
  }
  if (!refMatchesRecordedSource(assignment.unitId, rosterUnit.unitSource)) {
    throw new Error(
      `Roster unit '${rosterUnitId}' source does not match reference '${assignment.unitId}'`,
    );
  }
  return rosterUnit;
}

function legacyReader(
  rosterUnit: CampaignRosterBinding | undefined,
  read?: CampaignDefinitionReader,
): CustomUnitDefinitionReader | undefined {
  if (!rosterUnit?.unitRef || !isCustomCombatReference(rosterUnit.unitRef))
    return undefined;
  if (read) return read(rosterUnit);
  if (rosterUnit.sourceVersion === undefined) return undefined;
  return customCombatVersionReader(rosterUnit.sourceVersion);
}

async function adaptAssignments(
  assignments: readonly AssignedForceUnit[],
  side: GameSide,
  pilots: readonly IPilot[],
  adaptUnbound: typeof adaptUnit,
  campaignRoster?: readonly CampaignRosterBinding[] | null,
  campaignDefinitionReader?: CampaignDefinitionReader,
  readCampaignDesign?: CampaignDesignReader,
  assignedCatalogUnits?: IAssignedCatalogUnit[],
  resolvedUnitRefs?: (string | undefined)[],
): Promise<IAdaptedUnit[]> {
  const adaptedUnits: IAdaptedUnit[] = [];

  for (const assignment of assignments) {
    assertSkirmishUnitReference(assignment.unitId);
    const { gunnery, piloting } =
      getAssignedPilot(assignment.pilotId, pilots)?.skills ??
      DEFAULT_PILOT_SKILLS;
    const options = { side, gunnery, piloting };
    const unit = rosterBinding(assignment, campaignRoster);
    const resolvedRef = unit?.unitRef ?? assignment.unitId;
    resolvedUnitRefs?.push(unit?.unitRef);
    if (unit)
      assertFamilyInCampaign(
        resolvedRef,
        parseUnitReference(resolvedRef).family,
      );
    const saved =
      unit && readCampaignDesign ? await readCampaignDesign(unit) : undefined;
    if (saved?.kind === 'refused') throw new Error(saved.message);
    if (unit && saved?.kind === 'bound' && saved.unitSource === 'canonical') {
      const { unitId, unitRef, unitSource, sourceVersion } = unit;
      assignedCatalogUnits?.push({
        sessionUnitId: buildSessionUnitId(
          side,
          adaptedUnits.length,
          assignment.unitId,
        ),
        unit: { unitId, unitRef, unitSource, sourceVersion },
        digest: saved.digest,
      });
    }
    const adapted =
      saved?.kind === 'bound'
        ? adaptAssignedConstruction(resolvedRef, saved, options)
        : await adaptUnbound(
            resolvedRef,
            options,
            legacyReader(unit, campaignDefinitionReader),
          );

    if (!adapted)
      throw new Error(`Unit not found in catalog: ${assignment.unitId}`);
    adaptedUnits.push(adapted);
  }

  return adaptedUnits;
}

// The construction a custom unit launched with, detached so recovery replays
// that revision even after the library's latest save changes.
function frozenCustomDefinition(
  adapted: IAdaptedUnit | undefined,
): Pick<IGameUnit, 'customUnitDefinition'> {
  return adapted?.customUnitDefinition === undefined
    ? {}
    : {
        customUnitDefinition: detachCustomCombatSnapshot(
          adapted.customUnitDefinition,
        ),
      };
}

/** The design's own name; undefined when the catalog does not list it. */
async function designName(
  unitRef: string,
  adapted: Pick<IAdaptedUnit, 'customUnitDefinition'> | undefined,
): Promise<string | undefined> {
  // A small unit's file may say "model" where others say "variant".
  const custom:
    | { chassis: string; variant?: string; model?: unknown }
    | undefined = adapted?.customUnitDefinition;
  if (custom)
    return composeUnitName(
      custom.chassis,
      String(custom.variant ?? custom.model ?? ''),
    );
  const { id, family } = parseUnitReference(unitRef);
  const index = await getCanonicalUnitService().getIndex(
    family ? { family } : {},
  );
  return index.find((entry) => entry.id === id)?.name;
}

/**
 * The opening with each unit under its design's name, where the battle has its
 * pilot's: for words about the unit itself. Nothing to record.
 */
export async function withDesignNames(
  opening: IGameCreatedPayload,
): Promise<IGameCreatedPayload> {
  const units = await Promise.all(
    opening.units.map(async (unit) => ({
      ...unit,
      name: (await designName(unit.unitRef, unit)) ?? unit.name,
    })),
  );
  return { ...opening, units };
}

/**
 * What the battle records each unit as: its pilot's name, or without a pilot
 * its design's name.
 */
function recordedNames(
  assignments: readonly AssignedForceUnit[],
  adapted: readonly IAdaptedUnit[],
  pilots: readonly IPilot[],
): Promise<string[]> {
  return Promise.all(
    assignments.map(
      async ({ pilotId, unitId }, index) =>
        getAssignedPilotDisplayName(pilotId, pilots) ??
        (await designName(unitId, adapted[index])) ??
        unitId,
    ),
  );
}

/** One side's battle unit: its slot, its ref and its pilot's numbers. */
function buildGameUnit(
  side: GameSide,
  assignment: AssignedForceUnit,
  index: number,
  name: string | undefined,
  unitRef: string,
  adapted: IAdaptedUnit | undefined,
  pilots: readonly IPilot[],
  optionalRules: readonly string[] | undefined,
  arrivalOf: ReturnType<typeof arrivalsOfSide>,
  carrierId: string | undefined,
): IGameUnit {
  const pilot = getAssignedPilot(assignment.pilotId, pilots);
  const { gunnery, piloting } = pilot?.skills ?? DEFAULT_PILOT_SKILLS;
  const toughness = pilot?.rpgToughness;
  return {
    id: buildSessionUnitId(side, index, assignment.unitId),
    name: name ?? assignment.unitId,
    side,
    unitRef,
    pilotRef: assignment.pilotId ?? UNKNOWN_PILOT_REF,
    gunnery,
    piloting,
    pilotToughness:
      typeof toughness === 'number' && Number.isFinite(toughness)
        ? toughness
        : undefined,
    ...projectAssignedPilotAbilities(pilot, optionalRules, assignment.position),
    ...frozenCustomDefinition(adapted),
    ...arrivalOf(assignment.id),
    ...(carrierId !== undefined && { startAboard: carrierId }),
  };
}

function buildGameUnits(
  playerAssignments: readonly AssignedForceUnit[],
  opponentAssignments: readonly AssignedForceUnit[],
  playerAdapted: readonly IAdaptedUnit[],
  opponentAdapted: readonly IAdaptedUnit[],
  pilots: readonly IPilot[],
  playerNames: readonly string[],
  opponentNames: readonly string[],
  playerResolvedUnitRefs: readonly (string | undefined)[] = [],
  optionalRules?: readonly string[],
  arrivals?: Readonly<Record<string, number>> | null,
  aboard?: Readonly<Record<string, string>> | null,
): IGameUnit[] {
  const arrivalIn = (side: readonly AssignedForceUnit[]) =>
    arrivalsOfSide(
      side.map(({ id }) => id),
      arrivals,
      aboard,
    );
  const carrierIn = (
    side: GameSide,
    assignments: readonly AssignedForceUnit[],
    { id }: AssignedForceUnit,
  ): string | undefined => {
    const at = assignments.findIndex((carrier) => carrier.id === aboard?.[id]);
    return at < 0
      ? undefined
      : buildSessionUnitId(side, at, itemAt(assignments, at).unitId);
  };
  const playerArrival = arrivalIn(playerAssignments);
  const opponentArrival = arrivalIn(opponentAssignments);
  return [
    ...playerAssignments.map((assignment, index) =>
      buildGameUnit(
        GameSide.Player,
        assignment,
        index,
        playerNames[index],
        playerResolvedUnitRefs[index] ?? assignment.unitId,
        playerAdapted[index],
        pilots,
        optionalRules,
        playerArrival,
        carrierIn(GameSide.Player, playerAssignments, assignment),
      ),
    ),
    ...opponentAssignments.map((assignment, index) =>
      buildGameUnit(
        GameSide.Opponent,
        assignment,
        index,
        opponentNames[index],
        assignment.unitId,
        opponentAdapted[index],
        pilots,
        optionalRules,
        opponentArrival,
        carrierIn(GameSide.Opponent, opponentAssignments, assignment),
      ),
    ),
  ];
}

// Same assignments, same order, same id builder as `buildGameUnits`, so
// every key is the exact session id string that unit carries. A player
// assignment with no roster link gets no entry (unknown, never guessed).
function buildPlayerUnitManifest(
  playerAssignments: readonly AssignedForceUnit[],
): BattleUnitManifest {
  const manifest: Record<string, BattleUnitManifestEntry> = {};
  playerAssignments.forEach((assignment, index) => {
    if (!assignment.rosterUnitId) return;
    manifest[buildSessionUnitId(GameSide.Player, index, assignment.unitId)] = {
      rosterUnitId: assignment.rosterUnitId,
    };
  });
  return manifest;
}

export function getAssignedUnitIds(force: IForce | undefined): string[] {
  const unitIds: string[] = [];

  if (!force) {
    return unitIds;
  }

  for (const assignment of force.assignments) {
    if (assignment.unitId) {
      unitIds.push(assignment.unitId);
    }
  }

  return unitIds;
}

export async function buildPreparedBattleData({
  adaptUnbound = adaptUnit,
  readCampaignDesign,
  playerForce,
  opponentForce,
  pilots,
  campaignRoster,
  campaignDefinitionReader,
  optionalRules,
  allies = [],
  arrivals,
  onGround,
  aboard,
}: IBuildPreparedBattleDataInput): Promise<IPreparedBattleData> {
  const forceAssignments =
    playerForce?.assignments.filter(hasAssignedUnit) ?? [];
  // The allies come last, so the units of the force keep their ids.
  const playerAssignments = [
    ...forceAssignments,
    ...allyAssignments(allies, forceAssignments.length),
  ];
  const opponentAssignments =
    opponentForce?.assignments.filter(hasAssignedUnit) ?? [];

  const assignedCatalogUnits: IAssignedCatalogUnit[] = [];
  const playerResolvedUnitRefs: (string | undefined)[] = [];
  const playerAdapted = await adaptAssignments(
    playerAssignments,
    GameSide.Player,
    pilots,
    adaptUnbound,
    campaignRoster,
    campaignDefinitionReader,
    readCampaignDesign,
    assignedCatalogUnits,
    playerResolvedUnitRefs,
  );
  const opponentAdapted = await adaptAssignments(
    opponentAssignments,
    GameSide.Opponent,
    pilots,
    adaptUnbound,
  );
  const playerSessionAdapted = withSessionScopedAdaptedUnitIds(
    playerAssignments,
    playerAdapted,
    GameSide.Player,
    onGround,
  );
  const opponentSessionAdapted = withSessionScopedAdaptedUnitIds(
    opponentAssignments,
    opponentAdapted,
    GameSide.Opponent,
    onGround,
  );

  const gameUnits = buildGameUnits(
    playerAssignments,
    opponentAssignments,
    playerSessionAdapted,
    opponentSessionAdapted,
    pilots,
    await recordedNames(playerAssignments, playerAdapted, pilots),
    await recordedNames(opponentAssignments, opponentAdapted, pilots),
    playerResolvedUnitRefs,
    optionalRules,
    arrivals,
    aboard,
  );
  const allyIds = new Set(
    playerSessionAdapted.slice(forceAssignments.length).map(({ id }) => id),
  );

  return {
    ...(assignedCatalogUnits.length ? { assignedCatalogUnits } : {}),
    playerAdapted: playerSessionAdapted,
    opponentAdapted: opponentSessionAdapted,
    gameUnits: gameUnits.map((unit) =>
      allyIds.has(unit.id) ? { ...unit, playedBy: 'computer' as const } : unit,
    ),
    unitManifest: {
      ...buildPlayerUnitManifest(playerAssignments),
      ...Object.fromEntries(
        Array.from(allyIds, (id) => [id, { notOnRoster: true as const }]),
      ),
    },
  };
}
