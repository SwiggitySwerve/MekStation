/**
 * Force Summary Builder
 *
 * Page-side glue between the canonical unit/pilot stores and the pure
 * `deriveForceSummary` aggregator. Loads each assigned unit's full
 * data (heat sinks, weapons, tonnage), looks up the assigned pilot's
 * skills + SPAs, and produces a list of `IForceSummaryUnitInput` ready
 * for the aggregator.
 *
 * The pre-battle page calls `buildForceSummaryInput` for both sides and
 * passes the resulting `IForceSummary` values to the
 * `ForceComparisonPanel`. Re-running the builder when an assignment
 * changes is what satisfies the `onForcesChange` re-derivation
 * contract (spec § 7.3).
 */

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { AssignedDesignUnit } from '@/types/campaign/AssignedDesign';
import type { IBattleAlly } from '@/types/campaign/ContractBattle';
import type { IAssignment, IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';

import { DEFAULT_GUNNERY, DEFAULT_PILOTING } from '@/constants/PilotConstants';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { allyAssignments } from '@/lib/battle-session/allyAssignments';
import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { withCrewSkills } from '@/lib/campaign/personnel/vehicleCrew';
import { getOwnedSPADefinition, spaNoEffect } from '@/lib/spa';
import {
  type CampaignDesignReader,
  resolveBrowserForceUnit,
} from '@/services/units/assignedUnitLookup';
import { resolveDesignFamily } from '@/services/units/designFamily';
import { hydrateHeatSinksFromFullUnit } from '@/simulation/runner/UnitHydrationMovement';
import { installCampaignPersistenceWiring } from '@/stores/campaign/campaignPersistenceWiring';
import {
  hasUnsettledCampaignPersistence,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';
import { GameSide } from '@/types/gameplay';
import { isSkirmishFamily } from '@/types/unit/CombatUnitFamily';
import { toKnownNonNegativeStat } from '@/types/unit/UnitReference';
import { calculateUnitBV } from '@/utils/construction/bvAdapter';
import {
  type IForcePilotSpa,
  type IForceSummary,
  type IForceSummaryInput,
  type IForceSummaryUnitInput,
  deriveForceSummary,
} from '@/utils/gameplay/forceSummary';
import { infantryKind } from '@/utils/gameplay/infantry/identity';
import { weaponsWithArrays } from '@/utils/gameplay/machineGunArrays';

// =============================================================================
// Types
// =============================================================================

/** Input bundle for `buildForceSummaryInput`. */
export interface IBuildForceSummaryArgs {
  readonly side: GameSide;
  readonly force: IForce | undefined;
  readonly pilots: readonly IPilot[];
  /**
   * Optional pre-loaded full units keyed by id. When provided, the
   * builder skips canonical/custom service fetches — useful for tests
   * and server-side rendering.
   */
  readonly preloadedUnits?: ReadonlyMap<string, IFullUnit>;
  /** Linked campaign id for roster-bound assigned design snapshots. */
  readonly campaignId?: string | null;
  /**
   * Campaign roster bindings for roster-linked slots. `null` signals a
   * campaign link whose roster is unavailable so bound slots fail closed
   * instead of substituting latest library/catalog designs.
   */
  readonly campaignRoster?: readonly AssignedDesignUnit[] | null;
  /** Optional assigned-design reader override (defaults to `fetchAssignedDesign`). */
  readonly readCampaignDesign?: CampaignDesignReader;
}

// =============================================================================
// Helpers
// =============================================================================

/** Assigned pilot SPAs → names, marked when no battle reads them. */
function pilotSpas(pilot: IPilot | undefined): IForcePilotSpa[] {
  if (!pilot) return [];
  const out: IForcePilotSpa[] = [];
  for (const ref of pilot.abilities) {
    const spa = getOwnedSPADefinition(ref.abilityId);
    if (!spa) continue;
    const noEffect = spaNoEffect(ref.abilityId);
    out.push({
      spaId: ref.abilityId,
      name: noEffect
        ? `${spa.displayName} (${noEffect.mark})`
        : spa.displayName,
    });
  }
  return out;
}

function invalidUnitInput(unitId: string): IForceSummaryUnitInput {
  return {
    unitId,
    designation: unitId,
    battleValue: 0,
    tonnage: 0,
    heatSinks: 0,
    heatSinkType: 'single',
    gunnery: null,
    piloting: null,
    weapons: [],
    spas: [],
    invalid: true,
  };
}

function unitDesignation(unit: IFullUnit, fallbackUnitId: string): string {
  const chassis = typeof unit.chassis === 'string' ? unit.chassis.trim() : '';
  const model =
    typeof unit.variant === 'string' && unit.variant.trim().length > 0
      ? unit.variant.trim()
      : typeof unit.model === 'string'
        ? unit.model.trim()
        : '';
  const explicitName = typeof unit.name === 'string' ? unit.name.trim() : '';
  return (
    [chassis, model].filter(Boolean).join(' ') || explicitName || fallbackUnitId
  );
}

/**
 * Build one force-summary unit input from an assignment + pilot lookup +
 * full unit record. Returns an `invalid` placeholder when the unit
 * could not be loaded or fails validation so the aggregator can flag
 * and skip it without breaking sibling slots.
 */
function toUnitInput(
  assignment: IAssignment,
  pilots: readonly IPilot[],
  unit: IFullUnit | null,
): IForceSummaryUnitInput {
  const unitId = assignment.unitId ?? assignment.id;
  if (!unit) {
    return invalidUnitInput(unitId);
  }

  try {
    // Every catalog/custom family has a BV projection. Only playable families
    // have the combat adapter used to estimate a turn's damage.
    const family = resolveDesignFamily(unit);
    if (!family) {
      return invalidUnitInput(unitId);
    }

    const battleValue = toKnownNonNegativeStat(calculateUnitBV(unit));
    if (battleValue === null) {
      return invalidUnitInput(unitId);
    }

    // MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 TestInfantry.java:550-556:
    // Conventional infantry has no authored chassis tonnage tag (0t in index).
    // A battle armor definition's `tonnage` is its squad size, so neither adds
    // tons to the force.
    const rawTonnage = infantryKind({ unitType: family }) ? 0 : unit.tonnage;
    const tonnage = toKnownNonNegativeStat(rawTonnage);
    if (tonnage === null) {
      return invalidUnitInput(unitId);
    }

    const adapted = isSkirmishFamily(family)
      ? adaptUnitFromData(unit, { family })
      : undefined;
    // A unit with no heat scale has no heat sinks to assume.
    const heat = hydrateHeatSinksFromFullUnit(unit, adapted?.heatSinks ?? 0);
    const pilot = assignment.pilotId
      ? pilots.find((p) => p.id === assignment.pilotId)
      : undefined;

    return {
      unitId,
      designation: unitDesignation(unit, unitId),
      battleValue,
      tonnage,
      heatSinks: heat.count,
      heatSinkType: heat.kind,
      gunnery: pilot?.skills.gunnery ?? null,
      piloting: pilot?.skills.piloting ?? null,
      ...(assignment.pilotId && !pilot && { pilotNotLoaded: true }),
      weapons: weaponsWithArrays(adapted?.weapons ?? []).map((w) => ({
        damage: w.damage,
      })),
      ...(!adapted && { damageUnavailable: true }),
      spas: pilotSpas(pilot),
    };
  } catch {
    return invalidUnitInput(unitId);
  }
}

// =============================================================================
// Public API
// =============================================================================

/**
 * Build the input bundle for `deriveForceSummary` from the page-level
 * data the encounter screen already has (`IForce`, `IPilot[]`).
 *
 * Loads assigned campaign snapshots, custom units, and canonical unit
 * data per-assignment in parallel; missing/invalid units become `invalid`
 * placeholders so the aggregator surfaces a warning without throwing or
 * breaking sibling slots (spec § 9.3).
 */
export async function buildForceSummaryInput(
  args: IBuildForceSummaryArgs,
): Promise<IForceSummaryInput> {
  if (!args.force) {
    return { side: args.side, units: [] };
  }

  const assignments = args.force.assignments.filter((a) => Boolean(a.unitId));
  const lookupOptions = {
    preloadedUnits: args.preloadedUnits,
    campaignId: args.campaignId,
    campaignRoster: args.campaignRoster,
    readCampaignDesign: args.readCampaignDesign,
  };

  const units = await Promise.all(
    assignments.map(async (assignment): Promise<IForceSummaryUnitInput> => {
      const unitId = assignment.unitId!;
      try {
        const unit = await resolveBrowserForceUnit(assignment, lookupOptions);
        return toUnitInput(assignment, args.pilots, unit);
      } catch {
        return invalidUnitInput(unitId);
      }
    }),
  );

  return { side: args.side, units };
}

function nonEmptyCampaignId(value: string | null | undefined): string | null {
  return typeof value === 'string' && value.trim().length > 0
    ? value.trim()
    : null;
}

/**
 * Resolve browser-safe campaign snapshot context (`campaignId`,
 * `campaignRoster`, `readCampaignDesign`) for a force on the pre-battle page.
 * Unlinked forces return `{}` so ordinary custom/canonical resolution runs.
 */
async function resolvePreBattleCampaignContext(
  linkageCampaignId: string | null | undefined,
  force: IForce | undefined,
): Promise<
  Pick<
    IBuildForceSummaryArgs,
    'campaignId' | 'campaignRoster' | 'readCampaignDesign'
  >
> {
  if (!force?.assignments.some((slot) => slot.unitId && slot.rosterUnitId)) {
    return {};
  }
  const fromLinkage = nonEmptyCampaignId(linkageCampaignId);
  let effectiveCampaignId = fromLinkage;
  if (!effectiveCampaignId) {
    const slotCampaignIds = new Set<string>();
    for (const assignment of force.assignments) {
      const slotCampaignId = nonEmptyCampaignId(assignment.campaignId);
      if (assignment.unitId && assignment.rosterUnitId && slotCampaignId) {
        slotCampaignIds.add(slotCampaignId);
      }
    }
    effectiveCampaignId =
      slotCampaignIds.size === 1 ? Array.from(slotCampaignIds)[0] : null;
  }
  if (!effectiveCampaignId) {
    return { campaignRoster: null };
  }

  const readCampaignDesign: CampaignDesignReader = (unit) =>
    fetchAssignedDesign(effectiveCampaignId, unit);

  const roster = useCampaignRosterStore.getState();
  const live = getCampaignStore().getState().campaign;
  if (
    (roster.campaignId && roster.campaignId !== effectiveCampaignId) ||
    (live && live.id !== effectiveCampaignId)
  ) {
    return {
      campaignId: effectiveCampaignId,
      campaignRoster: null,
      readCampaignDesign,
    };
  }
  if (roster.campaignId === effectiveCampaignId && live) {
    return {
      campaignId: effectiveCampaignId,
      campaignRoster: roster.units,
      readCampaignDesign,
    };
  }
  if (hasUnsettledCampaignPersistence()) {
    return {
      campaignId: effectiveCampaignId,
      campaignRoster: null,
      readCampaignDesign,
    };
  }
  installCampaignPersistenceWiring();
  if (
    !(await useCampaignPersistenceStore
      .getState()
      .loadCampaign(effectiveCampaignId))
  ) {
    return {
      campaignId: effectiveCampaignId,
      campaignRoster: null,
      readCampaignDesign,
    };
  }
  const loaded = useCampaignRosterStore.getState();
  const campaignRoster =
    loaded.campaignId === effectiveCampaignId &&
    getCampaignStore().getState().campaign?.id === effectiveCampaignId
      ? loaded.units
      : null;
  return {
    campaignId: effectiveCampaignId,
    campaignRoster,
    readCampaignDesign,
  };
}

/** The pilots with the skills their units take into battle. */
function inTheirSeats(
  pilots: readonly IPilot[],
  units: Parameters<typeof withCrewSkills>[1],
): readonly IPilot[] {
  const { campaign } = getCampaignStore().getState();
  return withCrewSkills(
    pilots,
    units,
    campaign?.unitMaxStates,
    useCampaignRosterStore.getState().pilots,
    campaign?.options ?? {},
  );
}

/** An employer's unit as the briefing lists it. */
export interface IBriefedAlly {
  readonly name: string;
  readonly battleValue: number;
}

/** The employer's units, with the skills they fight at. */
async function allyInputs(
  allies: readonly IBattleAlly[],
): Promise<readonly IForceSummaryUnitInput[]> {
  return Promise.all(
    allyAssignments(allies, 0).map(async (slot) => ({
      ...toUnitInput(
        slot,
        [],
        await resolveBrowserForceUnit(slot, {}).catch(() => null),
      ),
      gunnery: DEFAULT_GUNNERY,
      piloting: DEFAULT_PILOTING,
    })),
  );
}

export async function buildPreBattleForceSummaries({
  playerForce,
  opponentForce,
  pilots,
  campaignId,
  allies = [],
}: {
  readonly playerForce: IForce | undefined;
  readonly opponentForce: IForce | undefined;
  readonly pilots: readonly IPilot[];
  readonly campaignId?: string | null;
  /** Units beside the player's force; its summary counts them. */
  readonly allies?: readonly IBattleAlly[];
}): Promise<{
  readonly playerSummary: IForceSummary | null;
  readonly opponentSummary: IForceSummary | null;
  readonly briefedAllies: readonly IBriefedAlly[];
}> {
  const playerCampaignContext = await resolvePreBattleCampaignContext(
    campaignId,
    playerForce,
  );
  const [playerInput, allyUnits, opponentSummary] = await Promise.all([
    playerForce
      ? buildForceSummaryInput({
          side: GameSide.Player,
          force: playerForce,
          pilots: playerCampaignContext.campaignRoster
            ? inTheirSeats(pilots, playerCampaignContext.campaignRoster)
            : pilots,
          ...playerCampaignContext,
        })
      : Promise.resolve(null),
    allyInputs(allies),
    opponentForce
      ? buildForceSummary({
          side: GameSide.Opponent,
          force: opponentForce,
          pilots,
        })
      : Promise.resolve(null),
  ]);
  return {
    playerSummary:
      playerInput &&
      deriveForceSummary({
        ...playerInput,
        units: [...playerInput.units, ...allyUnits],
      }),
    opponentSummary,
    briefedAllies: allyUnits.map(({ battleValue }, index) => ({
      name: allies[index].name,
      battleValue,
    })),
  };
}

/**
 * Convenience: build + derive in one call. Returns the final
 * `IForceSummary` ready to hand to the panel.
 */
export async function buildForceSummary(
  args: IBuildForceSummaryArgs,
): Promise<IForceSummary> {
  const input = await buildForceSummaryInput(args);
  return deriveForceSummary(input);
}
