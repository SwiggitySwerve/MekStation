/**
 * Encounter Quick Resolve forecasts the battle the pre-battle launch would
 * fight. It reads the same owners as that launch — the reviewed campaign
 * rules, the effective campaign linkage, the linked campaign roster and the
 * assigned-design reader — and refuses whatever the launch would refuse.
 * It never launches, links, publishes or records anything.
 */
import { useCallback, useMemo, useRef } from 'react';

import type { IQuickResolveBattleConfig } from '@/simulation/QuickResolveService';
import type { IEncounter } from '@/types/encounter';
import type { IForce } from '@/types/force';
import type { IPilot } from '@/types/pilot';

import { useLeaveSignal } from '@/hooks/useLeaveSignal';
import { isCoopMissionMatchId } from '@/lib/campaign/coop/coopMissionMatchId';
import {
  buildPreBattleLaunchLinkage,
  resolveLaunchCampaign,
  type IResolvedLaunchCampaign,
} from '@/lib/campaign/encounter/preBattleLaunchLinkage';
import { useEncounterBattleRules } from '@/pages-modules/gameplay/encounters/EncounterBattleRules';
import {
  reviewedEncounterRules,
  type EncounterRulePreview,
} from '@/services/encounter/encounterRulePreview';
import { buildGameConfigFromEncounter } from '@/services/encounter/encounterToGameSession';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

/** A forecast that cannot match the battle the launch would fight. */
export class EncounterForecastRefused extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EncounterForecastRefused';
  }
}

export interface IEncounterForecastInput {
  readonly encounter: IEncounter | null | undefined;
  readonly playerForce: IForce | undefined;
  readonly opponentForce: IForce | undefined;
  readonly pilots: readonly IPilot[];
  readonly routeCampaignId?: string | null;
  readonly routeMissionId?: string | null;
}

interface IForecastRules {
  readonly ready: boolean;
  readonly review?: EncounterRulePreview;
  readonly error?: string;
}

interface IPrepareInput extends IEncounterForecastInput {
  readonly resolved: IResolvedLaunchCampaign;
  readonly rules: IForecastRules;
}

interface IPrepared {
  readonly battle: IQuickResolveBattleConfig;
  /** The exact roster the slots were bound against, if any. */
  readonly roster: unknown;
}

function refuse(message: string): never {
  throw new EncounterForecastRefused(message);
}

/** The saved choice the launch would bind, frozen when the forecast is made. */
function forecastHouseRules(
  { encounter, rules }: IPrepareInput,
  campaignId: string,
) {
  if (rules.error) refuse(rules.error);
  if (!rules.review)
    refuse(
      'Battle rules are still loading. Try Quick Resolve again in a moment.',
    );
  try {
    return reviewedEncounterRules(rules.review, campaignId, encounter?.id);
  } catch {
    refuse(
      'Review the saved battle rules for this encounter before running Quick Resolve.',
    );
  }
}

async function prepareEncounterForecast(
  input: IPrepareInput,
  assertCurrent: () => void,
): Promise<IPrepared> {
  const { encounter, playerForce, opponentForce, pilots, resolved } = input;
  if (!encounter) refuse('Encounter not loaded');
  if (isCoopMissionMatchId(encounter.gameSessionId))
    refuse('Open this mission through the campaign host.');
  if (!playerForce || !opponentForce)
    refuse('Both forces must be configured to Quick Resolve');
  const linkage = buildPreBattleLaunchLinkage({
    encounter,
    campaignId: input.routeCampaignId,
    missionId: input.routeMissionId,
  });
  // Loaded on demand: it brings the unit adapters and the catalog.
  const { prepareEncounterBattle } = await import('./prepareEncounterBattle');
  // From here on it opens the campaign of the battle, in place of the open one.
  assertCurrent();
  const { roster, prepared, engineConfig } = await prepareEncounterBattle({
    playerForce,
    opponentForce,
    pilots,
    resolved,
    encounterId: encounter.id,
    mapConfig: encounter.mapConfig,
    gameConfig: buildGameConfigFromEncounter(encounter, linkage),
    reviewedRules: (id) => forecastHouseRules(input, id),
  });
  return {
    roster,
    battle: {
      playerUnits: prepared.playerAdapted,
      opponentUnits: prepared.opponentAdapted,
      gameUnits: prepared.gameUnits,
      engineConfig,
    },
  };
}

/**
 * Everything a prepared forecast depends on, by identity. Store updates
 * replace these objects, so any change makes an earlier forecast stale.
 */
export type EncounterForecastSelection = readonly unknown[];

/** The part fixed before preparation starts; the roster is bound during it. */
const INPUT_PARTS = 7;

export function isSameForecastSelection(
  a: EncounterForecastSelection | null | undefined,
  b: EncounterForecastSelection | null | undefined,
  parts = Number.POSITIVE_INFINITY,
): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return a.every(
    (value, index) => index >= parts || Object.is(value, b[index]),
  );
}

export interface IPreparedEncounterForecast {
  readonly battle: IQuickResolveBattleConfig;
  readonly selection: EncounterForecastSelection;
}

export interface IEncounterForecast {
  /** What a forecast prepared now would depend on. */
  readonly selection: EncounterForecastSelection;
  /**
   * Prepare from the current selection, or throw a refusal. Null once the
   * player left the encounter or asked again: nobody waits for that answer.
   */
  readonly prepare: () => Promise<IPreparedEncounterForecast | null>;
  /** The battle-rule review is loaded, refused, or not needed. */
  readonly settled: boolean;
}

export function useEncounterForecast(
  input: IEncounterForecastInput,
): IEncounterForecast {
  const {
    encounter,
    playerForce,
    opponentForce,
    pilots,
    routeCampaignId,
    routeMissionId,
  } = input;
  const linkageCampaignId = encounter
    ? buildPreBattleLaunchLinkage({
        encounter,
        campaignId: routeCampaignId,
        missionId: routeMissionId,
      }).campaignId
    : null;
  const resolved = useMemo(
    () => resolveLaunchCampaign(linkageCampaignId, playerForce, opponentForce),
    [linkageCampaignId, playerForce, opponentForce],
  );
  const rules = useEncounterBattleRules(encounter?.id, resolved);
  const rosterUnits = useCampaignRosterStore((state) => state.units);
  const rosterBound =
    !!resolved.campaignId &&
    !!playerForce?.assignments?.some(
      (slot) => slot.unitId && slot.rosterUnitId,
    );

  // Pilots are compared by content: callers may rebuild the list per render.
  const pilotsKey = useMemo(() => JSON.stringify(pilots), [pilots]);
  const selection = useMemo<EncounterForecastSelection>(
    () => [
      encounter,
      playerForce,
      opponentForce,
      pilotsKey,
      routeCampaignId ?? null,
      routeMissionId ?? null,
      rules.review,
      rosterBound ? rosterUnits : null,
    ],
    [
      encounter,
      playerForce,
      opponentForce,
      pilotsKey,
      routeCampaignId,
      routeMissionId,
      rules.review,
      rosterBound,
      rosterUnits,
    ],
  );
  const latest = useRef(selection);
  latest.current = selection;
  const request = useRef({ input, resolved, rules });
  request.current = { input, resolved, rules };

  const untilLeft = useLeaveSignal(encounter?.id);
  const prepare =
    useCallback(async (): Promise<IPreparedEncounterForecast | null> => {
      const left = untilLeft();
      const started = latest.current;
      const {
        input: current,
        resolved: campaign,
        rules: review,
      } = request.current;
      const assertCurrent = () => {
        left.throwIfAborted();
        if (!isSameForecastSelection(started, latest.current, INPUT_PARTS))
          refuse(
            'The encounter changed while Quick Resolve was preparing. Run it again for a current forecast.',
          );
      };
      try {
        const { battle, roster } = await prepareEncounterForecast(
          { ...current, resolved: campaign, rules: review },
          assertCurrent,
        );
        assertCurrent();
        return {
          battle,
          selection: [...started.slice(0, INPUT_PARTS), roster ?? null],
        };
      } catch (error) {
        if (left.aborted) return null;
        throw error;
      }
    }, [untilLeft]);

  const settled =
    resolved.conflict || !resolved.campaignId || rules.ready || !!rules.error;
  return { selection, prepare, settled };
}
