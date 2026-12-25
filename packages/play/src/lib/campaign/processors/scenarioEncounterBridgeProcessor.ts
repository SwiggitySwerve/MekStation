/**
 * Scenario-Event → Encounter Bridge Processor
 *
 * Builds a launchable `IEncounter` for each of the day's
 * `scenario_generated` events (`getDayEventsSoFar`).
 *
 * The day pipeline is pure (no IO: it runs the same on client and server),
 * so the encounters are stored on the campaign itself, with `campaignMeta`.
 * `launchCampaignEncounter` puts one into the encounter database when the
 * player chooses to play it.
 *
 * Phase: `DayPhase.EVENTS + 10`, after `scenarioGenerationProcessor`
 * (`DayPhase.EVENTS`), so the day's events exist when the bridge runs.
 *
 * Idempotency: keyed on `scenarioId` via `campaign.bridgedScenarioIds`.
 * A scenario already bridged is skipped — re-running a day or replaying
 * the pipeline produces no duplicate encounters.
 *
 * @module lib/campaign/processors/scenarioEncounterBridgeProcessor
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { IEncounter } from '@/types/encounter';

import {
  buildEncounterFromScenario,
  type IScenarioGeneratedPayload,
} from '@/lib/campaign/encounter/buildEncounterFromScenario';

import {
  DayPhase,
  getDayEventsSoFar,
  type IDayEvent,
  type IDayProcessor,
  type IDayProcessorResult,
} from '../dayPipeline';

// =============================================================================
// Campaign Extension
// =============================================================================

/**
 * Campaign fields written by the scenario-encounter bridge. All optional
 * so existing `ICampaign` consumers are unaffected; the bridge narrows
 * when it reads.
 */
export interface IBridgeCampaignExtensions {
  /**
   * Launchable encounters generated from campaign scenarios, keyed by
   * `scenarioId`. Each value carries `campaignMeta` linkage. CP2a
   * renders these; the campaign-linked launch path materialises one
   * into the encounter repository on demand.
   */
  readonly bridgedEncounters?: Readonly<Record<string, IEncounter>>;
  /**
   * Set of `scenarioId`s already bridged to an encounter — the
   * idempotency key. A re-run skips known ids.
   */
  readonly bridgedScenarioIds?: readonly string[];
}

/** Campaign narrowed to the bridge's read/write surface. */
export type ICampaignWithBridgeState = ICampaign & IBridgeCampaignExtensions;

// =============================================================================
// Bridge Phase
// =============================================================================

/**
 * Bridge phase — `DayPhase.EVENTS + 10`. Runs strictly after
 * `scenarioGenerationProcessor` (`DayPhase.EVENTS`), guaranteeing the
 * day's `scenario_generated` events exist when the bridge consumes them.
 */
const SCENARIO_ENCOUNTER_BRIDGE_PHASE: number = DayPhase.EVENTS + 10;

/**
 * Narrow an arbitrary day-event `data` record to the
 * `scenario_generated` payload shape. Guards the bridge against
 * malformed or partial events without throwing.
 */
export function isScenarioGeneratedPayload(
  data: unknown,
): data is IScenarioGeneratedPayload {
  if (typeof data !== 'object' || data === null) return false;
  const payload = data as Partial<IScenarioGeneratedPayload>;
  return (
    typeof payload.scenarioType === 'string' &&
    typeof payload.opForBV === 'number' &&
    typeof payload.teamId === 'string' &&
    typeof payload.contractId === 'string' &&
    typeof payload.contractName === 'string' &&
    typeof payload.scenarioId === 'string' &&
    typeof payload.conditions === 'object' &&
    payload.conditions !== null
  );
}

// =============================================================================
// Pure Bridge Application
// =============================================================================

/**
 * Apply the bridge to a campaign given the day's accumulated events.
 *
 * Pure: returns a new campaign with `bridgedEncounters` /
 * `bridgedScenarioIds` extended, plus the day events surfaced for the
 * UI. A scenario already in `bridgedScenarioIds` is skipped (D3).
 *
 * @param campaign - the campaign being processed
 * @param dayEvents - every event produced by earlier processors this day
 * @param createdAt - ISO timestamp (caller-supplied for determinism)
 */
export function applyScenarioEncounterBridge(
  campaign: ICampaign,
  dayEvents: readonly IDayEvent[],
  createdAt: string,
): IDayProcessorResult {
  const extended = campaign as ICampaignWithBridgeState;
  const alreadyBridged = new Set(extended.bridgedScenarioIds ?? []);
  const nextEncounters: Record<string, IEncounter> = {
    ...(extended.bridgedEncounters ?? {}),
  };
  const newlyBridged: string[] = [];
  const events: IDayEvent[] = [];

  for (const event of dayEvents) {
    if (event.type !== 'scenario_generated') continue;
    const payload = event.data;
    if (!isScenarioGeneratedPayload(payload)) continue;

    // Idempotency (D3): skip a scenario already turned into an encounter.
    if (alreadyBridged.has(payload.scenarioId)) continue;

    const encounter = buildEncounterFromScenario(payload, campaign, createdAt);
    nextEncounters[payload.scenarioId] = encounter;
    alreadyBridged.add(payload.scenarioId);
    newlyBridged.push(payload.scenarioId);

    events.push({
      type: 'scenario_encounter_bridged',
      description: `Battle ready to launch: ${encounter.name}`,
      severity: 'info',
      data: {
        scenarioId: payload.scenarioId,
        contractId: payload.contractId,
        encounterId: encounter.id,
      },
    });
  }

  // No new encounters — return the campaign unchanged so reference
  // equality holds for downstream processors.
  if (newlyBridged.length === 0) {
    return { events: [], campaign };
  }

  const updatedCampaign: ICampaignWithBridgeState = {
    ...extended,
    bridgedEncounters: nextEncounters,
    bridgedScenarioIds: [
      ...(extended.bridgedScenarioIds ?? []),
      ...newlyBridged,
    ],
    updatedAt: createdAt,
  };

  return { events, campaign: updatedCampaign };
}

// =============================================================================
// Day Processor
// =============================================================================

/**
 * Scenario-encounter bridge day processor.
 *
 * Consumes the day's `scenario_generated` events — read from the
 * pipeline's transient day-event accumulator via `getDayEventsSoFar` —
 * and persists one launchable `IEncounter` per event onto the campaign
 * snapshot. Idempotent on `scenarioId`.
 */
export const scenarioEncounterBridgeProcessor: IDayProcessor = {
  id: 'scenario-encounter-bridge',
  phase: SCENARIO_ENCOUNTER_BRIDGE_PHASE,
  displayName: 'Scenario → Encounter Bridge',

  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    return applyScenarioEncounterBridge(
      campaign,
      getDayEventsSoFar(campaign),
      date.toISOString(),
    );
  },
};
