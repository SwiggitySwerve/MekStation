import { type ReactElement } from 'react';

import { Input, Select } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { Switch } from '@/components/ui/Switch';
import {
  BATTLE_SETUP_RULES,
  CORE_RULES,
  CORE_RULES_HEADING,
  isSetupRuleOn,
  ruleGroupTitle,
  withSetupRule,
  type IBattleSetupRule,
} from '@/constants/scenario/battleSetupRules';
import {
  battleMissionNamed,
  BATTLE_MISSIONS,
  INTERDICTION,
} from '@/lib/quick-game/quickGameScenarios';
import {
  CUSTOM_OBJECTIVE_MAX_LENGTH,
  victoryDecidedByNote,
  VictoryConditionType,
  type IVictoryCondition,
} from '@/types/encounter';
import { FORCED_WITHDRAWAL } from '@/utils/gameplay/morale/forcedWithdrawal';

import { WholeNumberField } from './WholeNumberField';

/** A primary objective; a mission is chosen by its name. */
type PrimaryVictoryConditionType =
  | VictoryConditionType.DestroyAll
  | VictoryConditionType.Cripple
  | VictoryConditionType.Retreat
  | VictoryConditionType.Custom
  | `mission:${string}`;

interface ScenarioRulesEditorProps {
  victoryConditions: readonly IVictoryCondition[];
  optionalRules: readonly string[];
  onChange: (next: {
    readonly victoryConditions?: readonly IVictoryCondition[];
    readonly optionalRules?: readonly string[];
  }) => void;
  disabled?: boolean;
}

export const SCENARIO_OPTIONAL_RULES: readonly IBattleSetupRule[] = [
  ...BATTLE_SETUP_RULES,
  {
    id: 'tacops_los1',
    label: 'Diagrammed Line of Sight',
    description:
      'Hills, woods and buildings block a shot only when they rise into the straight line between the two units.',
  },
  // MegaMek's leg damage option also adds up hip and leg actuator damage for
  // every 'Mech (BipedMek.java:109,251). Only this landing roll is built.
  {
    id: 'tacops_leg_damage',
    label: 'Hip Damage in AirMek Landings',
    description:
      "Affects only Land-Air 'Mechs: landing from AirMek mode with a destroyed hip takes a piloting roll, and a failed roll means a fall.",
  },
  {
    id: 'tacops_trip_attack',
    label: 'Trip Attacks',
    description:
      "In the physical attack phase a 'Mech may trip a standing 'Mech next to it: a hit does no damage, but the target falls unless it makes a piloting roll.",
  },
  {
    id: 'tacops_grappling',
    label: 'Grappling',
    description:
      "In the physical attack phase a 'Mech may grab a 'Mech next to it: a hit does no damage, but moves the attacker into that hex and turns the target to face it.",
  },
];

const PRIMARY_VICTORY_OPTIONS: readonly {
  readonly type: PrimaryVictoryConditionType;
  readonly label: string;
}[] = [
  { type: VictoryConditionType.DestroyAll, label: 'Destroy All Enemies' },
  { type: VictoryConditionType.Cripple, label: 'Cripple Enemy Force' },
  { type: VictoryConditionType.Retreat, label: 'Force Enemy Retreat' },
  ...BATTLE_MISSIONS.map(({ label }) => ({
    type: `mission:${label}` as const,
    label,
  })),
  { type: VictoryConditionType.Custom, label: 'Custom Objective' },
];

/** Turns a mission starts with where the encounter had no limit. */
const MISSION_TURNS = 15;

const missionOf = (primaryType: PrimaryVictoryConditionType) =>
  [...BATTLE_MISSIONS, INTERDICTION].find(
    ({ label }) => primaryType === `mission:${label}`,
  );

/** The convoy's fight has no last turn unless one is set. */
const needsTurnLimit = (mission: ReturnType<typeof missionOf>): boolean =>
  !!mission && mission !== INTERDICTION;

function clampInteger(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function primaryVictoryCondition(
  conditions: readonly IVictoryCondition[],
): IVictoryCondition {
  return (
    conditions.find(
      (condition) => condition.type !== VictoryConditionType.TurnLimit,
    ) ?? {
      type: VictoryConditionType.DestroyAll,
    }
  );
}

function turnLimitFrom(conditions: readonly IVictoryCondition[]): number {
  return (
    conditions.find(
      (condition) => condition.type === VictoryConditionType.TurnLimit,
    )?.turnLimit ?? 0
  );
}

function buildVictoryConditions({
  primaryType,
  threshold,
  turnLimit,
  customDescription,
}: {
  readonly primaryType: PrimaryVictoryConditionType;
  readonly threshold: number;
  readonly turnLimit: number;
  readonly customDescription: string;
}): readonly IVictoryCondition[] {
  const next: IVictoryCondition[] = [];
  const chosen = missionOf(primaryType);
  if (chosen && needsTurnLimit(chosen))
    return [
      { type: VictoryConditionType.Mission, mission: chosen.mission },
      {
        type: VictoryConditionType.TurnLimit,
        turnLimit: clampInteger(turnLimit || MISSION_TURNS, 1, 99),
      },
    ];

  switch (primaryType) {
    case VictoryConditionType.Cripple:
      next.push({
        type: VictoryConditionType.Cripple,
        threshold: clampInteger(threshold, 1, 100),
      });
      break;
    case VictoryConditionType.Retreat:
      next.push({ type: VictoryConditionType.Retreat });
      break;
    case VictoryConditionType.Custom:
      next.push({
        type: VictoryConditionType.Custom,
        description: customDescription,
      });
      break;
    case VictoryConditionType.DestroyAll:
    default:
      next.push(
        chosen
          ? { type: VictoryConditionType.Mission, mission: chosen.mission }
          : { type: VictoryConditionType.DestroyAll },
      );
      break;
  }

  if (turnLimit > 0) {
    next.push({
      type: VictoryConditionType.TurnLimit,
      turnLimit: clampInteger(turnLimit, 1, 99),
    });
  }

  return next;
}

function normalizedPrimaryType(
  condition: IVictoryCondition,
): PrimaryVictoryConditionType {
  const mission = battleMissionNamed(condition.mission);
  if (mission) return `mission:${mission.label}`;
  if (
    condition.type === VictoryConditionType.Cripple ||
    condition.type === VictoryConditionType.Retreat ||
    condition.type === VictoryConditionType.Custom
  ) {
    return condition.type;
  }
  return VictoryConditionType.DestroyAll;
}

export function ScenarioRulesEditor({
  victoryConditions,
  optionalRules,
  onChange,
  disabled = false,
}: ScenarioRulesEditorProps): ReactElement {
  const primary = primaryVictoryCondition(victoryConditions);
  const primaryType = normalizedPrimaryType(primary);
  const threshold = primary.threshold ?? 50;
  const turnLimit = turnLimitFrom(victoryConditions);
  const customDescription = primary.description ?? '';
  const mission = missionOf(primaryType);
  const decidedBy = victoryDecidedByNote(primary.type);
  // Force Enemy Retreat turns Forced Withdrawal on by itself.
  const setByObjective = (ruleId: string) =>
    ruleId === FORCED_WITHDRAWAL &&
    primaryType === VictoryConditionType.Retreat;

  const emitVictoryConditions = (
    patch: Partial<{
      readonly primaryType: PrimaryVictoryConditionType;
      readonly threshold: number;
      readonly turnLimit: number;
      readonly customDescription: string;
    }>,
  ) => {
    onChange({
      victoryConditions: buildVictoryConditions({
        primaryType: patch.primaryType ?? primaryType,
        threshold: patch.threshold ?? threshold,
        turnLimit: patch.turnLimit ?? turnLimit,
        customDescription: patch.customDescription ?? customDescription,
      }),
    });
  };

  const ruleRow = (rule: IBattleSetupRule) => (
    <Switch
      key={rule.id}
      label={rule.label}
      description={rule.description}
      data-testid={`optional-rule-${rule.id}`}
      checked={setByObjective(rule.id) || isSetupRuleOn(rule, optionalRules)}
      disabled={disabled || setByObjective(rule.id)}
      onChange={(checked) =>
        onChange({
          optionalRules: withSetupRule(rule, checked, optionalRules),
        })
      }
    />
  );

  return (
    <div data-testid="scenario-rules-editor">
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Select
          label="Primary Objective"
          variant="compact"
          id="victory-condition-select"
          data-testid="victory-condition-select"
          value={primaryType}
          disabled={disabled}
          onChange={(event) =>
            emitVictoryConditions({
              primaryType: event.target.value as PrimaryVictoryConditionType,
            })
          }
          options={[
            ...PRIMARY_VICTORY_OPTIONS,
            // Not offered: no other encounter has the trucks.
            ...(mission === INTERDICTION
              ? [{ type: primaryType, label: INTERDICTION.label }]
              : []),
          ].map(({ type, label }) => ({ value: type, label }))}
        />

        <WholeNumberField
          label="Max Turns"
          variant="compact"
          id="turn-limit-input"
          data-testid="turn-limit-input"
          min={needsTurnLimit(mission) ? 1 : 0}
          max={99}
          placeholder="No limit"
          emptyValue={needsTurnLimit(mission) ? undefined : 0}
          value={turnLimit}
          disabled={disabled}
          onValue={(turns) => emitVictoryConditions({ turnLimit: turns })}
        />

        {primaryType === VictoryConditionType.Cripple ? (
          <WholeNumberField
            label="Cripple Threshold %"
            variant="compact"
            id="cripple-threshold-input"
            data-testid="cripple-threshold-input"
            min={1}
            max={100}
            value={threshold}
            disabled={disabled}
            onValue={(percent) => emitVictoryConditions({ threshold: percent })}
          />
        ) : null}
      </div>

      {primaryType === VictoryConditionType.Cripple && (
        <p className="text-text-theme-muted mt-3 text-xs">
          A side loses once {threshold}% of its units are crippled, destroyed or
          gone.
        </p>
      )}
      {primaryType === VictoryConditionType.Retreat && (
        <p className="text-text-theme-muted mt-3 text-xs">
          A side loses once all of its units are withdrawing, destroyed or gone.
          Forced Withdrawal is on.
        </p>
      )}
      {mission && (
        <p
          className="text-text-theme-muted mt-3 text-xs"
          data-testid="mission-summary"
        >
          {mission.summary} {mission.wipeOut}
        </p>
      )}
      {primaryType === VictoryConditionType.Custom && (
        <div className="mt-3 max-w-2xl">
          <Input
            label="Objective Description"
            variant="compact"
            id="custom-objective-input"
            data-testid="custom-objective-input"
            required
            maxLength={CUSTOM_OBJECTIVE_MAX_LENGTH}
            value={customDescription}
            error={
              customDescription.trim()
                ? undefined
                : 'Describe the custom objective.'
            }
            disabled={disabled}
            onChange={(event) =>
              emitVictoryConditions({ customDescription: event.target.value })
            }
          />
          <p
            role="note"
            className="text-text-theme-muted mt-2 text-xs"
            data-testid="custom-objective-note"
          >
            {decidedBy}
          </p>
        </div>
      )}

      <div className="mt-6 max-w-2xl space-y-6">
        {SCENARIO_OPTIONAL_RULES.map(ruleRow)}
        <Disclosure
          title={ruleGroupTitle(CORE_RULES_HEADING, CORE_RULES, optionalRules)}
        >
          <div className="space-y-6">{CORE_RULES.map(ruleRow)}</div>
        </Disclosure>
      </div>
    </div>
  );
}
