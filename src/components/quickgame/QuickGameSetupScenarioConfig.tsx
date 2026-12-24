import { useEffect, useRef } from 'react';

import type {
  IQuickGameInstance,
  IQuickGameScenarioConfig,
} from '@/types/quickgame';

import { BattleConditionsControls } from '@/components/gameplay/BattleConditionsControls';
import { Button, Card, Select } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import {
  BATTLE_SETUP_RULES,
  CORE_RULES,
  CORE_RULES_HEADING,
  isSetupRuleOn,
  ruleGroupTitle,
  withSetupRule,
  type IBattleSetupRule,
} from '@/constants/scenario/battleSetupRules';
import { expectedOpponentBV } from '@/lib/quick-game/quickGameOpponent';
import { useQuickGameSelector } from '@/stores/useQuickGameStore';
import { BiomeType } from '@/types/scenario';
import { plural } from '@/utils/formatting/plural';

import { EnemyControls } from './QuickGameEnemyControls';

type ScenarioConfigUpdate = Partial<IQuickGameScenarioConfig>;
type SetScenarioConfig = (config: ScenarioConfigUpdate) => void;

const BIOME_OPTIONS = Object.values(BiomeType).map((b) => ({
  value: b,
  label: b.charAt(0).toUpperCase() + b.slice(1).replace('_', ' '),
}));

// Per `polish-wave-6.2-gaps` (gaps #4 + #6): scenario archetype + AI tier
// selectors. Both default to the pre-6.2 implicit value so users that
// skip the controls get unchanged behavior.
const SCENARIO_TYPE_OPTIONS = [
  { value: 'Annihilation', label: 'Annihilation' },
  { value: 'CTF', label: 'Capture the Flag' },
  { value: 'Defend', label: 'Defend' },
  { value: 'Breakthrough', label: 'Breakthrough' },
];

const AI_TIER_OPTIONS = [
  { value: 'Green', label: 'Green — gunnery 5 / piloting 6' },
  { value: 'Regular', label: 'Regular — gunnery 4 / piloting 5' },
  { value: 'Veteran', label: 'Veteran — gunnery 3 / piloting 4' },
  { value: 'Elite', label: 'Elite — gunnery 2 / piloting 3' },
];

const DIFFICULTY_LABELS: Record<number, string> = {
  0.5: 'Very Easy',
  0.75: 'Easy',
  1.0: 'Normal',
  1.25: 'Challenging',
  1.5: 'Hard',
  1.75: 'Very Hard',
  2.0: 'Extreme',
};

interface ScenarioControlProps {
  readonly config: IQuickGameScenarioConfig | undefined;
  readonly setScenarioConfig: SetScenarioConfig;
}

function DifficultyControl({
  config,
  setScenarioConfig,
}: ScenarioControlProps): React.ReactElement {
  const difficulty = config?.difficulty ?? 1.0;

  return (
    <div>
      <label
        className="text-text-theme-secondary mb-2 block text-sm font-medium"
        htmlFor="quick-game-difficulty"
      >
        Difficulty
      </label>
      <div className="space-y-2">
        <input
          id="quick-game-difficulty"
          type="range"
          min="0.5"
          max="2"
          step="0.25"
          value={difficulty}
          onChange={(e) =>
            setScenarioConfig({ difficulty: parseFloat(e.target.value) })
          }
          className="w-full accent-cyan-500"
        />
        <div className="text-text-theme-muted flex justify-between text-xs">
          <span>Easy</span>
          <span className="font-medium text-cyan-400">
            {DIFFICULTY_LABELS[difficulty] ?? 'Normal'} (
            {(difficulty * 100).toFixed(0)}% BV)
          </span>
          <span>Hard</span>
        </div>
      </div>
    </div>
  );
}

function BiomeControl({
  config,
  setScenarioConfig,
}: ScenarioControlProps): React.ReactElement {
  return (
    <div>
      <label
        className="text-text-theme-secondary mb-2 block text-sm font-medium"
        htmlFor="quick-game-biome"
      >
        Biome (optional)
      </label>
      <Select
        id="quick-game-biome"
        value={config?.biome ?? ''}
        onChange={(e) =>
          setScenarioConfig({ biome: e.target.value || undefined })
        }
        options={[{ value: '', label: 'Random' }, ...BIOME_OPTIONS]}
      />
    </div>
  );
}

function ScenarioTypeControl({
  config,
  setScenarioConfig,
}: ScenarioControlProps): React.ReactElement {
  return (
    <div>
      <label
        className="text-text-theme-secondary mb-2 block text-sm font-medium"
        htmlFor="quick-game-scenario-select"
      >
        Scenario Type
      </label>
      <Select
        id="quick-game-scenario-select"
        data-testid="quick-game-scenario-select"
        value={config?.scenarioType ?? 'Annihilation'}
        onChange={(e) =>
          setScenarioConfig({
            scenarioType: e.target
              .value as IQuickGameScenarioConfig['scenarioType'],
          })
        }
        options={SCENARIO_TYPE_OPTIONS}
      />
      <p className="text-text-theme-muted mt-1 text-xs">
        Sets the terrain, turn limit and enemy strength. Every type is won by
        destroying the enemy force.
      </p>
    </div>
  );
}

function AiTierControl({
  config,
  setScenarioConfig,
}: ScenarioControlProps): React.ReactElement {
  return (
    <div>
      <label
        className="text-text-theme-secondary mb-2 block text-sm font-medium"
        htmlFor="quick-game-ai-tier-select"
      >
        AI Tier
      </label>
      <Select
        id="quick-game-ai-tier-select"
        data-testid="quick-game-ai-tier-select"
        value={config?.aiTier ?? 'Regular'}
        onChange={(e) =>
          setScenarioConfig({
            aiTier: e.target.value as IQuickGameScenarioConfig['aiTier'],
          })
        }
        options={AI_TIER_OPTIONS}
      />
    </div>
  );
}

function BattleModifiersControl({
  config,
  setScenarioConfig,
}: ScenarioControlProps): React.ReactElement {
  return (
    <div>
      <label
        className="text-text-theme-secondary mb-2 block text-sm font-medium"
        htmlFor="quick-game-modifier-count"
      >
        Battle Modifiers
      </label>
      <div className="flex items-center gap-4">
        <input
          id="quick-game-modifier-count"
          type="range"
          min="0"
          max="4"
          step="1"
          value={config?.modifierCount ?? 2}
          onChange={(e) =>
            setScenarioConfig({ modifierCount: parseInt(e.target.value) })
          }
          className="flex-1 accent-cyan-500"
        />
        <span className="text-text-theme-muted w-8 text-right text-sm">
          {config?.modifierCount ?? 2}
        </span>
      </div>
    </div>
  );
}

interface RuleSwitchProps {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}

function RuleSwitch({
  id,
  label,
  description,
  checked,
  onChange,
}: RuleSwitchProps): React.ReactElement {
  return (
    <div className="flex items-center justify-between gap-4">
      <div>
        <label
          className="text-text-theme-secondary text-sm font-medium"
          htmlFor={id}
        >
          {label}
        </label>
        <p className="text-text-theme-muted mt-0.5 text-xs">{description}</p>
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-cyan-500' : 'bg-surface-raised'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-5' : ''
          }`}
        />
      </button>
    </div>
  );
}

function NegativeModifiersToggle({
  config,
  setScenarioConfig,
}: ScenarioControlProps): React.ReactElement {
  return (
    <RuleSwitch
      id="quick-game-negative-modifiers"
      label="Allow Negative Modifiers"
      description="Include modifiers that work against you"
      checked={config?.allowNegativeModifiers ?? true}
      onChange={(allowNegativeModifiers) =>
        setScenarioConfig({ allowNegativeModifiers })
      }
    />
  );
}

function BattleRulesControl({
  config,
  setScenarioConfig,
}: ScenarioControlProps): React.ReactElement {
  const chosen = config?.optionalRules ?? [];
  const ruleSwitch = (rule: IBattleSetupRule) => (
    <RuleSwitch
      key={rule.id}
      id={`quick-game-${rule.id}`}
      label={rule.label}
      description={rule.description}
      checked={isSetupRuleOn(rule, chosen)}
      onChange={(checked) =>
        setScenarioConfig({
          optionalRules: withSetupRule(rule, checked, chosen),
        })
      }
    />
  );
  return (
    <>
      {BATTLE_SETUP_RULES.map(ruleSwitch)}
      <Disclosure
        title={ruleGroupTitle(CORE_RULES_HEADING, CORE_RULES, chosen)}
      >
        <div className="space-y-6">{CORE_RULES.map(ruleSwitch)}</div>
      </Disclosure>
    </>
  );
}

function ScenarioControlsCard({
  config,
  setScenarioConfig,
}: ScenarioControlProps): React.ReactElement {
  return (
    <Card className="mb-6">
      <div className="space-y-6 p-4">
        <DifficultyControl
          config={config}
          setScenarioConfig={setScenarioConfig}
        />
        <EnemyControls config={config} setScenarioConfig={setScenarioConfig} />
        <BiomeControl config={config} setScenarioConfig={setScenarioConfig} />
        <BattleConditionsControls
          conditions={config?.conditions}
          onChange={(conditions) => setScenarioConfig({ conditions })}
          openLabel="From Battle Modifiers"
        />
        <ScenarioTypeControl
          config={config}
          setScenarioConfig={setScenarioConfig}
        />
        <AiTierControl config={config} setScenarioConfig={setScenarioConfig} />
        <BattleModifiersControl
          config={config}
          setScenarioConfig={setScenarioConfig}
        />
        <NegativeModifiersToggle
          config={config}
          setScenarioConfig={setScenarioConfig}
        />
        <BattleRulesControl
          config={config}
          setScenarioConfig={setScenarioConfig}
        />
      </div>
    </Card>
  );
}

function ForceSummaryCard({
  game,
}: {
  readonly game: IQuickGameInstance | null;
}): React.ReactElement {
  return (
    <Card className="bg-surface-base/50 mb-6">
      <div className="p-4">
        <h3 className="text-text-theme-secondary mb-2 text-sm font-medium">
          Force Summary
        </h3>
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <p className="text-text-theme-muted">Your Force</p>
            <p className="text-text-theme-primary">
              {plural(game?.playerForce.units.length ?? 0, 'unit')},{' '}
              {game?.playerForce.totalBV.toLocaleString()} BV
            </p>
          </div>
          <div>
            <p className="text-text-theme-muted">Expected Opposition</p>
            <p className="text-text-theme-primary">
              ~
              {expectedOpponentBV(
                game?.playerForce.totalBV ?? 0,
                game?.scenarioConfig,
              ).toLocaleString()}{' '}
              BV
            </p>
          </div>
        </div>
      </div>
    </Card>
  );
}

export function ScenarioConfigStep(): React.ReactElement {
  const game = useQuickGameSelector((state) => state.game);
  const setScenarioConfig = useQuickGameSelector(
    (state) => state.setScenarioConfig,
  );
  const generateScenario = useQuickGameSelector(
    (state) => state.generateScenario,
  );
  const previousStep = useQuickGameSelector((state) => state.previousStep);
  const nextStep = useQuickGameSelector((state) => state.nextStep);
  const isLoading = useQuickGameSelector((state) => state.isLoading);
  const error = useQuickGameSelector((state) => state.error);
  const wasLoadingRef = useRef(false);

  useEffect(() => {
    if (wasLoadingRef.current && !isLoading && !error && game?.scenario) {
      nextStep();
    }
    wasLoadingRef.current = isLoading;
  }, [isLoading, error, game?.scenario, nextStep]);

  const config = game?.scenarioConfig;

  const handleGenerate = () => {
    generateScenario();
  };

  // Per `polish-wave-6.2-gaps` (gaps #4 + #6): scenario archetype + AI tier
  // selectors. Both default to the pre-6.2 implicit value so users that
  // skip the controls get unchanged behavior.

  return (
    <div className="mx-auto max-w-2xl p-4">
      <div className="mb-6">
        <h2 className="text-text-theme-primary mb-2 text-xl font-semibold">
          Configure Scenario
        </h2>
        <p className="text-text-theme-muted text-sm">
          Set the difficulty and parameters for your battle.
        </p>
      </div>

      <ScenarioControlsCard
        config={config}
        setScenarioConfig={setScenarioConfig}
      />

      <ForceSummaryCard game={game} />

      <div className="flex justify-between">
        <Button variant="secondary" onClick={previousStep}>
          Back
        </Button>
        <Button
          variant="primary"
          onClick={handleGenerate}
          disabled={isLoading}
          data-testid="generate-scenario-btn"
        >
          {isLoading ? 'Generating...' : 'Generate Scenario'}
        </Button>
      </div>
    </div>
  );
}
