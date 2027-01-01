import { useEffect, useId, useRef } from 'react';

import type {
  IQuickGameInstance,
  IQuickGameScenarioConfig,
} from '@/types/quickgame';

import { BattleConditionsControls } from '@/components/gameplay/BattleConditionsControls';
import { CoreRuleFolds } from '@/components/gameplay/CoreRuleFolds';
import { HiddenInformationSelect } from '@/components/gameplay/HiddenInformationSelect';
import { MatchActionBar } from '@/components/multiplayer/MatchActionBar';
import { Button, Card, Select } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { Switch } from '@/components/ui/Switch';
import {
  BATTLE_SETUP_RULES,
  isSetupRuleOn,
  ruleGroupTitle,
  withSetupRule,
  type IBattleSetupRule,
} from '@/constants/scenario/battleSetupRules';
import { expectedOpponentBV } from '@/lib/quick-game/quickGameOpponent';
import {
  QUICK_GAME_SCENARIOS,
  quickGameScenario,
} from '@/lib/quick-game/quickGameScenarios';
import { useQuickGameSelector } from '@/stores/useQuickGameStore';
import { BiomeType } from '@/types/scenario';
import { plural } from '@/utils/formatting/plural';

import { EnemyControls } from './QuickGameEnemyControls';
import { QuickGameError } from './QuickGameError';

type ScenarioConfigUpdate = Partial<IQuickGameScenarioConfig>;
type SetScenarioConfig = (config: ScenarioConfigUpdate) => void;

const BIOME_OPTIONS = Object.values(BiomeType).map((b) => ({
  value: b,
  label: b.charAt(0).toUpperCase() + b.slice(1).replace('_', ' '),
}));

const SCENARIO_TYPE_OPTIONS = Object.entries(QUICK_GAME_SCENARIOS).map(
  ([value, { label }]) => ({ value, label }),
);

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
        className="text-text-theme-secondary mb-2 block text-sm font-normal"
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
          <span className="font-normal text-cyan-400">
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
        className="text-text-theme-secondary mb-2 block text-sm font-normal"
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
        className="text-text-theme-secondary mb-2 block text-sm font-normal"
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
        {quickGameScenario(config).summary}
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
        className="text-text-theme-secondary mb-2 block text-sm font-normal"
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
        className="text-text-theme-secondary mb-2 block text-sm font-normal"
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

function NegativeModifiersToggle({
  config,
  setScenarioConfig,
}: ScenarioControlProps): React.ReactElement {
  return (
    <Switch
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
    <Switch
      key={rule.id}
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
      <Disclosure
        title={ruleGroupTitle('Optional Rules', BATTLE_SETUP_RULES, chosen)}
      >
        <div className="space-y-4">{BATTLE_SETUP_RULES.map(ruleSwitch)}</div>
      </Disclosure>
      <CoreRuleFolds folded stored={chosen} renderRule={ruleSwitch} />
    </>
  );
}

function ScenarioControlsCard({
  config,
  setScenarioConfig,
}: ScenarioControlProps): React.ReactElement {
  return (
    <Card className="mb-4">
      <div className="space-y-6">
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
        <HiddenInformationSelect
          value={config?.hiddenInformation}
          onChange={(hiddenInformation) =>
            setScenarioConfig({ hiddenInformation })
          }
        />
        <BattleModifiersControl
          config={config}
          setScenarioConfig={setScenarioConfig}
        />
        <NegativeModifiersToggle
          config={config}
          setScenarioConfig={setScenarioConfig}
        />
        <div>
          <BattleRulesControl
            config={config}
            setScenarioConfig={setScenarioConfig}
          />
        </div>
      </div>
    </Card>
  );
}

/** Both sides' value, in view while the settings change the enemy's. */
function ForceSummary({
  game,
}: {
  readonly game: IQuickGameInstance | null;
}): React.ReactElement {
  return (
    <dl className="grid grid-cols-2 gap-4 text-sm">
      <div>
        <dt className="text-text-theme-muted">Your Force</dt>
        <dd className="text-text-theme-primary">
          {plural(game?.playerForce.units.length ?? 0, 'unit')},{' '}
          {game?.playerForce.totalBV.toLocaleString()} BV
        </dd>
      </div>
      <div>
        <dt className="text-text-theme-muted">Expected Opposition</dt>
        <dd className="text-text-theme-primary">
          ~
          {expectedOpponentBV(
            game?.playerForce.totalBV ?? 0,
            game?.scenarioConfig,
          ).toLocaleString()}{' '}
          BV
        </dd>
      </div>
    </dl>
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
  const statusId = useId();

  useEffect(() => {
    if (wasLoadingRef.current && !isLoading && !error && game?.scenario) {
      nextStep();
    }
    wasLoadingRef.current = isLoading;
  }, [isLoading, error, game?.scenario, nextStep]);

  const config = game?.scenarioConfig;

  // Per `polish-wave-6.2-gaps` (gaps #4 + #6): scenario archetype + AI tier
  // selectors. Both default to the pre-6.2 implicit value so users that
  // skip the controls get unchanged behavior.

  return (
    <div className="mx-auto max-w-2xl p-4 sm:max-md:px-6 md:pb-6 [&_:is(button,summary,input,select)]:md:scroll-mb-40">
      <div className="mb-6">
        <h2 className="text-text-theme-primary text-section mb-2">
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

      <MatchActionBar data-testid="quick-game-actions">
        <div className="w-full min-w-0 space-y-2">
          <ForceSummary game={game} />
          <QuickGameError title="No opponent drawn" />
          <p
            id={statusId}
            role="status"
            className="text-text-theme-secondary text-sm"
          >
            {isLoading && 'Drawing an opponent. Back stops it.'}
          </p>
          <div className="flex items-center justify-between gap-2">
            <Button variant="ghost" onClick={previousStep}>
              Back
            </Button>
            <Button
              variant="primary"
              onClick={generateScenario}
              className="!transition-none"
              isLoading={isLoading}
              aria-describedby={isLoading ? statusId : undefined}
              data-testid="generate-scenario-btn"
            >
              {isLoading ? 'Drawing…' : 'Draw Opponent'}
            </Button>
          </div>
        </div>
      </MatchActionBar>
    </div>
  );
}
