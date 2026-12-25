/**
 * Display helpers for the solo deployment panel. They label server-supplied
 * facts and shape the proposal; every decision and guard stays on the server.
 */
import type { AirRefusals } from '@/lib/campaign/readiness/airReadiness';
import type { MissionReadinessUnitStatus } from '@/lib/campaign/readiness/selectUnitReadiness';
import type {
  ISoloEditedBattle,
  ISoloOffer,
  ISoloOperationDesk,
  ISoloRosterUnit,
  SoloOperation,
} from '@/types/campaign/SoloOperations';
import type { IEnvironmentalConditions } from '@/types/gameplay';

import {
  battleConditions,
  describeBattleConditions,
  describePlanetConditions,
} from '@/constants/scenario/battleConditions';
import { soloDeploymentCapacityError } from '@/lib/campaign/battle/soloDeploymentCapacity';
import { representativeUnitByRef } from '@/lib/campaign/wizard/representativeUnits';
import { victoryConditionLabel } from '@/lib/encounters/victoryConditionLabel';
import {
  battleMissionNamed,
  BATTLE_MISSIONS,
} from '@/lib/quick-game/quickGameScenarios';
import { TerrainPreset, VictoryConditionType } from '@/types/encounter';
import {
  MAX_BATTLE_RADIUS,
  MAX_BATTLE_TURN_LIMIT,
  battleRadiusSchema,
  battleTurnLimitSchema,
} from '@/types/gameplay/BattleLimits';
import {
  minefieldSettingOf,
  type IMinefieldSetting,
} from '@/utils/gameplay/minefields/minefieldSetting';

export type SoloPrepareInput = Omit<SoloOperation, 'expected' | 'commandId'>;

/** A small open map and a short deadline suit one manual unit per side. */
export const SOLO_DEPLOYMENT_DEFAULTS = Object.freeze({
  terrain: TerrainPreset.Clear,
  radius: 5,
  turnLimit: 10,
});

export const TERRAIN_LABEL: Readonly<Record<TerrainPreset, string>> =
  Object.freeze({
    [TerrainPreset.Clear]: 'Clear',
    [TerrainPreset.LightWoods]: 'Light Woods',
    [TerrainPreset.HeavyWoods]: 'Heavy Woods',
    [TerrainPreset.Urban]: 'Urban',
    [TerrainPreset.Rough]: 'Rough',
  });

export const READINESS_LABEL: Readonly<
  Record<MissionReadinessUnitStatus, string>
> = Object.freeze({
  eligible: 'Ready',
  risky: 'Ready with warnings',
  blocked: 'Blocked',
});

export const MATCHED_OPPONENT_LABEL = 'Matched by the server';

export function pilotNameFor(
  desk: Pick<ISoloOperationDesk, 'pilots'>,
  pilotId: string | undefined,
): string {
  if (!pilotId) return 'No pilot assigned';
  return (
    desk.pilots.find((pilot) => pilot.pilotId === pilotId)?.pilotName ??
    'Unknown pilot'
  );
}

/** Roster units in the force, in the force's own order. */
export function forceUnits(
  desk: Pick<ISoloOperationDesk, 'forces' | 'units'>,
  forceId: string,
): ISoloRosterUnit[] {
  const force = desk.forces.find((item) => item.id === forceId);
  if (!force) return [];
  return force.unitIds.flatMap((unitId) =>
    desk.units.filter((unit) => unit.unit.unitId === unitId),
  );
}

export const ORDINARY_PLANET = Object.freeze({
  gravity: 1,
  atmosphere: 'standard',
  temperature: 'normal',
} as const);

/** What a planet sets in a battle there; nothing where all is ordinary. */
export const unusualPlanet = (
  planet: ISoloOffer['planet'],
): Partial<IEnvironmentalConditions> =>
  planet && describePlanetConditions(planet) ? planet : {};

/** The units, with those the planet's air would kill held back. */
export const withAirRefusals = (
  units: readonly ISoloRosterUnit[],
  refusals: AirRefusals | null,
): ISoloRosterUnit[] =>
  units.map((unit) => {
    const message = refusals?.get(unit.unit.unitId);
    return message
      ? {
          ...unit,
          status: 'blocked',
          reasons: [
            ...unit.reasons,
            { code: 'unsurvivable_air', message, severity: 'blocker' },
          ],
        }
      : unit;
  });

/** The first unit the server has not blocked, so one-on-one is the default. */
export function defaultSelection(units: readonly ISoloRosterUnit[]): string[] {
  const ready = units.find((unit) => unit.status !== 'blocked');
  return ready ? [ready.unit.unitId] : [];
}

export function opponentLabel(opponentRef: string | undefined): string {
  if (opponentRef === undefined) return MATCHED_OPPONENT_LABEL;
  return representativeUnitByRef(opponentRef)?.unitName ?? opponentRef;
}

export interface ISoloDeploymentDraft {
  readonly offerId: string;
  readonly forceId: string;
  readonly rosterUnitIds: readonly string[];
  readonly terrain: TerrainPreset;
  readonly radius: string;
  readonly turnLimit: string;
  /** Empty means the server matches the opponent. */
  readonly opponentRef: string;
  /** A Minefields select value; empty is None. */
  readonly minefields?: string;
  /** A mission's name or `CUSTOM_OBJECTIVE`; empty is Destroy All Enemies. */
  readonly objective?: string;
  /** What the custom objective is. */
  readonly customObjective?: string;
  /** Only what the player chose; the rest is ordinary. */
  readonly conditions?: Partial<IEnvironmentalConditions>;
}

const DESTROY_ALL = 'Destroy All Enemies';
export const CUSTOM_OBJECTIVE = VictoryConditionType.Custom;
const CUSTOM_LABEL = 'Custom Objective';

export const OBJECTIVE_OPTIONS = [
  { value: '', label: DESTROY_ALL },
  ...BATTLE_MISSIONS.map(({ label }) => ({ value: label, label })),
  { value: CUSTOM_OBJECTIVE, label: CUSTOM_LABEL },
];

const missionOf = (objective: string | undefined) =>
  BATTLE_MISSIONS.find(({ label }) => label === objective);

/** How the chosen objective is won. */
export function objectiveSummary(objective: string): string {
  if (objective === CUSTOM_OBJECTIVE)
    return 'You decide when it is met. The last side with a unit on the field and the turn limit still end the battle.';
  return (
    missionOf(objective)?.summary ??
    'The last side with a unit on the field wins.'
  );
}

export function objectiveLabel({
  mission,
  customObjective,
}: Pick<SoloOperation, 'mission' | 'customObjective'>): string {
  return customObjective
    ? `${CUSTOM_LABEL}: ${customObjective}`
    : (battleMissionNamed(mission)?.label ?? DESTROY_ALL);
}

/** What the battle under review is now: as proposed, or as edited since. */
export function reviewedBattle(
  settings: SoloOperation,
  edited?: ISoloEditedBattle,
): Pick<SoloOperation, 'radius' | 'terrain' | 'conditions'> & {
  readonly minefields?: IMinefieldSetting | null;
  readonly mapName?: string;
  readonly objective: string;
  readonly turnLimit?: number;
} {
  if (!edited) return { ...settings, objective: objectiveLabel(settings) };
  const { mapConfig, mapName, victoryConditions } = edited;
  const limit = ({ type }: { type: VictoryConditionType }) =>
    type === VictoryConditionType.TurnLimit;
  return {
    ...mapConfig,
    mapName,
    turnLimit: victoryConditions.find(limit)?.turnLimit,
    objective: victoryConditions
      .filter((condition) => !limit(condition))
      .map((condition) =>
        condition.type === VictoryConditionType.Custom && condition.description
          ? objectiveLabel({ customObjective: condition.description })
          : victoryConditionLabel(condition),
      )
      .join(', '),
  };
}

/** Whether a custom objective was chosen but not described. */
export function lacksObjective({
  objective,
  customObjective,
}: Pick<ISoloDeploymentDraft, 'objective' | 'customObjective'>): boolean {
  return objective === CUSTOM_OBJECTIVE && !customObjective?.trim();
}

/** The heading of the folded conditions, with what is chosen in them. */
export function conditionsTitle(
  conditions: Partial<IEnvironmentalConditions>,
): string {
  return Object.keys(conditions).length > 0
    ? `Battle Conditions · ${describeBattleConditions(conditions)}`
    : 'Battle Conditions';
}

export function radiusError(text: string): string | undefined {
  return battleRadiusSchema.safeParse(Number(text)).success && text.trim()
    ? undefined
    : `Enter a whole number of hexes from 1 to ${MAX_BATTLE_RADIUS}.`;
}

export function turnLimitError(text: string): string | undefined {
  return battleTurnLimitSchema(1).safeParse(Number(text)).success && text.trim()
    ? undefined
    : `Enter a whole number of turns from 1 to ${MAX_BATTLE_TURN_LIMIT}.`;
}

/**
 * Why the selection cannot deploy on the chosen map, using the server's own
 * formation and placement capacity. An invalid radius reports separately.
 */
export function selectionError(
  count: number,
  radiusText: string,
): string | undefined {
  if (radiusError(radiusText)) return undefined;
  return soloDeploymentCapacityError(count, Number(radiusText));
}

/** The proposal for the server, or undefined while the form is incomplete. */
export function prepareInput(
  draft: ISoloDeploymentDraft,
): SoloPrepareInput | undefined {
  if (
    !draft.offerId ||
    !draft.forceId ||
    draft.rosterUnitIds.length === 0 ||
    radiusError(draft.radius) ||
    turnLimitError(draft.turnLimit) ||
    lacksObjective(draft) ||
    selectionError(draft.rosterUnitIds.length, draft.radius)
  )
    return undefined;
  const minefields = minefieldSettingOf(draft.minefields ?? '');
  const mission = missionOf(draft.objective)?.mission;
  const { conditions = {}, customObjective } = draft;
  return {
    offerId: draft.offerId,
    forceId: draft.forceId,
    rosterUnitIds: [...draft.rosterUnitIds],
    terrain: draft.terrain,
    radius: Number(draft.radius),
    turnLimit: Number(draft.turnLimit),
    ...(draft.opponentRef ? { opponentRef: draft.opponentRef } : {}),
    ...(minefields ? { minefields } : {}),
    ...(mission ? { mission } : {}),
    ...(draft.objective === CUSTOM_OBJECTIVE && customObjective
      ? { customObjective: customObjective.trim() }
      : {}),
    ...(Object.keys(conditions).length > 0
      ? { conditions: battleConditions(conditions) }
      : {}),
  };
}
