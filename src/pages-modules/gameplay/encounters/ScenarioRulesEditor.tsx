import { Fragment, type ReactElement } from 'react';

import { Card, Checkbox, Input, Select } from '@/components/ui';
import {
  BATTLE_SETUP_RULES,
  CORE_BATTLE_RULES,
  CORE_RULES_HEADING,
} from '@/constants/scenario/battleSetupRules';
import {
  unjudgedVictoryNote,
  VictoryConditionType,
  type IVictoryCondition,
} from '@/types/encounter';
import { FORCED_WITHDRAWAL } from '@/utils/gameplay/morale/forcedWithdrawal';

type PrimaryVictoryConditionType =
  | VictoryConditionType.DestroyAll
  | VictoryConditionType.Cripple
  | VictoryConditionType.Retreat
  | VictoryConditionType.Custom;

interface ScenarioRulesEditorProps {
  victoryConditions: readonly IVictoryCondition[];
  optionalRules: readonly string[];
  onChange: (next: {
    readonly victoryConditions?: readonly IVictoryCondition[];
    readonly optionalRules?: readonly string[];
  }) => void;
  disabled?: boolean;
}

interface ScenarioRuleOption {
  readonly id: string;
  readonly label: string;
  readonly description: string;
}

function isCoreRule(ruleId: string): boolean {
  return CORE_BATTLE_RULES.some(({ id }) => id === ruleId);
}

export const SCENARIO_OPTIONAL_RULES: readonly ScenarioRuleOption[] = [
  // The Core rules come last, together under their heading.
  ...BATTLE_SETUP_RULES.filter(({ id }) => !isCoreRule(id)),
  {
    id: 'tacops_los1',
    label: 'TacOps LOS diagram',
    description: 'Use the represented TacOps line-of-sight diagram branch.',
  },
  {
    id: 'tacops_leg_damage',
    label: 'TacOps leg damage',
    description: 'Carry the TacOps leg-damage flag into movement validation.',
  },
  {
    id: 'tacops_trip_attack',
    label: 'TacOps trip attacks',
    description: 'Allow represented trip attack eligibility checks.',
  },
  {
    id: 'tacops_grappling',
    label: 'TacOps grappling',
    description: 'Allow represented grappling attack eligibility checks.',
  },
  ...CORE_BATTLE_RULES,
];

const PRIMARY_VICTORY_OPTIONS: readonly {
  readonly type: PrimaryVictoryConditionType;
  readonly label: string;
}[] = [
  { type: VictoryConditionType.DestroyAll, label: 'Destroy All Enemies' },
  { type: VictoryConditionType.Cripple, label: 'Cripple Enemy Force' },
  { type: VictoryConditionType.Retreat, label: 'Force Enemy Retreat' },
  { type: VictoryConditionType.Custom, label: 'Custom Objective' },
];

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
        description: customDescription || 'Custom objective',
      });
      break;
    case VictoryConditionType.DestroyAll:
    default:
      next.push({ type: VictoryConditionType.DestroyAll });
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
  const unjudged = unjudgedVictoryNote(primaryType);
  // Force Enemy Retreat turns Forced Withdrawal on by itself.
  const setByObjective = (ruleId: string) =>
    ruleId === FORCED_WITHDRAWAL &&
    primaryType === VictoryConditionType.Retreat;

  const emitVictoryConditions = (
    patch: Partial<{
      readonly primaryType: PrimaryVictoryConditionType;
      readonly threshold: number;
      readonly turnLimit: number;
    }>,
  ) => {
    onChange({
      victoryConditions: buildVictoryConditions({
        primaryType: patch.primaryType ?? primaryType,
        threshold: patch.threshold ?? threshold,
        turnLimit: patch.turnLimit ?? turnLimit,
        customDescription,
      }),
    });
  };

  const toggleOptionalRule = (ruleId: string, checked: boolean) => {
    const next = checked
      ? Array.from(new Set([...optionalRules, ruleId]))
      : optionalRules.filter((rule) => rule !== ruleId);
    onChange({ optionalRules: next });
  };

  return (
    <Card className="mb-6" data-testid="scenario-rules-editor">
      <div className="p-4">
        <h3 className="text-text-theme-secondary mb-3 text-sm font-medium">
          Scenario Rules
        </h3>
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
            options={PRIMARY_VICTORY_OPTIONS.filter(
              ({ type }) =>
                type === primaryType || unjudgedVictoryNote(type) === null,
            ).map(({ type, label }) => ({ value: type, label }))}
          />

          <Input
            label="Max Turns"
            variant="compact"
            id="turn-limit-input"
            data-testid="turn-limit-input"
            type="number"
            min={0}
            max={99}
            value={turnLimit}
            disabled={disabled}
            onChange={(event) =>
              emitVictoryConditions({
                turnLimit: clampInteger(Number(event.target.value), 0, 99),
              })
            }
          />

          {primaryType === VictoryConditionType.Cripple ? (
            <Input
              label="Cripple Threshold %"
              variant="compact"
              id="cripple-threshold-input"
              data-testid="cripple-threshold-input"
              type="number"
              min={1}
              max={100}
              value={threshold}
              disabled={disabled}
              onChange={(event) =>
                emitVictoryConditions({
                  threshold: clampInteger(Number(event.target.value), 1, 100),
                })
              }
            />
          ) : null}
        </div>

        {primaryType === VictoryConditionType.Cripple && (
          <p className="text-text-theme-muted mt-3 text-xs">
            A side loses once {threshold}% of its units are crippled, destroyed
            or gone.
          </p>
        )}
        {primaryType === VictoryConditionType.Retreat && (
          <p className="text-text-theme-muted mt-3 text-xs">
            A side loses once all of its units are withdrawing, destroyed or
            gone. Forced Withdrawal is on.
          </p>
        )}
        {unjudged && (
          <p
            role="note"
            className="mt-3 text-sm text-amber-300"
            data-testid="unjudged-victory-note"
          >
            {unjudged}
          </p>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
          {SCENARIO_OPTIONAL_RULES.map((rule) => (
            <Fragment key={rule.id}>
              {rule.id === CORE_BATTLE_RULES[0].id && (
                <h4 className="col-span-full text-sm font-semibold">
                  {CORE_RULES_HEADING}
                </h4>
              )}
              <Checkbox
                className="border-border-theme-subtle bg-surface-raised/40 rounded border p-3"
                data-testid={`optional-rule-${rule.id}`}
                checked={
                  setByObjective(rule.id) || optionalRules.includes(rule.id)
                }
                disabled={disabled || setByObjective(rule.id)}
                onChange={(checked) => toggleOptionalRule(rule.id, checked)}
                // Both lines are the name, so both are part of the label.
                label={
                  <span>
                    <span className="block font-medium">{rule.label}</span>
                    <span className="text-text-theme-muted block text-xs">
                      {rule.description}
                    </span>
                  </span>
                }
              />
            </Fragment>
          ))}
        </div>
      </div>
    </Card>
  );
}
