/**
 * Quick Game Review Component
 * Displays scenario summary and allows starting the game.
 */

import { useId, useState } from 'react';

import { Button, Card } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { describeBattleConditions } from '@/constants/scenario/battleConditions';
import { changedRuleLabels } from '@/constants/scenario/battleSetupRules';
import { getAppliedModifiers } from '@/constants/scenario/modifiers';
import { enemyFactionName } from '@/constants/scenario/rats';
import { quickGameReinforcements } from '@/lib/quick-game/quickGameAsFought';
import { resolveQuickGameEnemy } from '@/lib/quick-game/quickGameEnemyFaction';
import { quickGameConditions } from '@/lib/quick-game/quickGameOpponent';
import {
  quickGameConvoySide,
  quickGameScenario,
  type IQuickGameScenario,
} from '@/lib/quick-game/quickGameScenarios';
import { useQuickGameSelector } from '@/stores/useQuickGameStore';
import { type IQuickGameInstance } from '@/types/quickgame';
import { plural } from '@/utils/formatting/plural';
import {
  hiddenInformationOf,
  hiddenInformationSummary,
} from '@/utils/gameplay/hiddenInformation';
import { missionGoal } from '@/utils/gameplay/objectives/battleMissionText';
import { TURN_LIMIT_BY_DAMAGE } from '@/utils/gameplay/turnLimitOutcome';

import { QuickGameError } from './QuickGameError';
import { QuickGameForceBalance } from './QuickGameForceBalance';
import { ForceDisplay } from './QuickGameForceDisplay';

// =============================================================================
// Modifier Display
// =============================================================================

/** The mission's goal as the player has it. */
function objectiveTitle({ mission }: IQuickGameScenario): string {
  return mission
    ? missionGoal({ units: {} }, mission, 'player').label
    : 'Destroy All Enemies';
}

/** The optional rules the player changed, by name. A mission decides its own
 * last turn, so the damage rule does nothing there. */
function chosenRules(
  { scenarioConfig }: IQuickGameInstance,
  turnLimit: number,
): readonly string[] {
  return changedRuleLabels(
    scenarioConfig.optionalRules?.filter(
      (id) =>
        id !== TURN_LIMIT_BY_DAMAGE ||
        (turnLimit > 0 && !quickGameScenario(scenarioConfig).mission),
    ),
  );
}

/**
 * What ends a Quick Game: its mission where it has one, which also decides the
 * last turn, otherwise destroyed forces and the turn limit.
 */
function quickGameVictoryConditions(
  { summary, wipeOut }: IQuickGameScenario,
  turnLimit: number,
  byDamage: boolean,
): readonly string[] {
  if (wipeOut)
    return [summary, wipeOut, `The battle lasts ${plural(turnLimit, 'turn')}.`];
  return [
    'Destroy every enemy unit or force it off the map.',
    ...(turnLimit > 0
      ? [
          byDamage
            ? `After turn ${turnLimit} the side that dealt more damage wins.`
            : `After turn ${turnLimit} the battle is a draw if both sides still stand.`,
        ]
      : []),
  ];
}

const cardTitle =
  'border-edge-box text-text-theme-primary mb-3 border-b pb-3 font-semibold';

function ModifierDisplay(): React.ReactElement {
  const game = useQuickGameSelector((state) => state.game);
  const modifiers = getAppliedModifiers(
    game?.scenario?.modifiers ?? [],
    game?.scenario?.turnLimit ?? 0,
  );

  if (modifiers.length === 0) {
    return (
      <Card className="text-text-theme-muted mb-4 text-sm">
        No battle modifiers active
      </Card>
    );
  }

  return (
    <Card className="mb-4">
      <h3 className={cardTitle}>Battle Modifiers</h3>
      <div className="space-y-2">
        {modifiers.map((modifier) => (
          <div
            key={modifier.id}
            className={`rounded-control p-3 ${
              modifier.effect === 'positive'
                ? 'border border-emerald-700/50 bg-emerald-900/30'
                : modifier.effect === 'negative'
                  ? 'border border-red-700/50 bg-red-900/30'
                  : 'border-edge-box bg-surface-base border'
            }`}
          >
            <div className="flex items-start gap-2">
              <div
                className={`rounded-tag mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center ${
                  modifier.effect === 'positive'
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : modifier.effect === 'negative'
                      ? 'bg-red-500/20 text-red-400'
                      : 'bg-surface-raised text-text-theme-muted'
                }`}
              >
                {modifier.effect === 'positive' ? (
                  <AppIcon name="check" size="inline" />
                ) : modifier.effect === 'negative' ? (
                  <AppIcon name="close" size="inline" />
                ) : (
                  <AppIcon name="remove" size="inline" />
                )}
              </div>
              <div>
                <p className="text-text-theme-primary text-sm font-normal">
                  {modifier.name}
                </p>
                <p className="text-text-theme-muted mt-0.5 text-xs">
                  {modifier.description}
                </p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function Fact({
  term,
  value,
  children,
}: {
  readonly term: string;
  readonly value: string;
  /** Smaller lines about the value, each a `dd`. */
  readonly children?: React.ReactNode;
}): React.ReactElement {
  return (
    <div>
      <dt className="text-text-theme-muted text-xs">{term}</dt>
      <dd className="text-text-theme-primary text-sm">{value}</dd>
      {children}
    </div>
  );
}

const factDetail = 'text-text-theme-muted text-xs';

// =============================================================================
// Main Review Component
// =============================================================================

export function QuickGameReview(): React.ReactElement {
  const game = useQuickGameSelector((state) => state.game);
  const previousStep = useQuickGameSelector((state) => state.previousStep);
  const startGame = useQuickGameSelector((state) => state.startGame);
  const startBattle = useQuickGameSelector((state) => state.startBattle);
  const startSpectatorMode = useQuickGameSelector(
    (state) => state.startSpectatorMode,
  );
  const startInteractiveSkirmish = useQuickGameSelector(
    (state) => state.startInteractiveSkirmish,
  );
  const isLoading = useQuickGameSelector((state) => state.isLoading);
  const isStoringBattle = useQuickGameSelector(
    (state) => state.isStoringBattle,
  );

  const drawAnotherOpponent = useQuickGameSelector(
    (state) => state.drawAnotherOpponent,
  );
  const statusId = useId();
  // The store says that something is under way, not what the player pressed.
  // Leaving the page ends a start that is not stored yet, so without a press
  // here it is a draw.
  const [pressed, setPressed] = useState<'draw' | 'start'>();
  const drawing = isLoading && !isStoringBattle && pressed !== 'start';
  const waiting = isStoringBattle
    ? 'Saving the battle. It opens once it is saved.'
    : drawing
      ? 'Ready to start once the new opponent is drawn.'
      : isLoading
        ? 'Starting the battle. Back to Configuration stops it.'
        : undefined;
  const reason = waiting && statusId;

  const handleAutoResolve = () => {
    setPressed('start');
    if (startGame()) void startBattle();
  };

  if (!game || !game.scenario || !game.opponentForce) {
    return (
      <div className="mx-auto max-w-4xl p-4">
        <Card className="p-8 text-center">
          <p className="text-text-theme-muted">Scenario not generated yet.</p>
          <Button variant="secondary" onClick={previousStep} className="mt-4">
            Go Back
          </Button>
        </Card>
      </div>
    );
  }

  const scenario = game.scenario;
  const { faction, era } = resolveQuickGameEnemy(game.scenarioConfig);
  const hidden = hiddenInformationSummary(
    hiddenInformationOf(game.scenarioConfig.hiddenInformation ?? ''),
  );
  const rules = [
    ...chosenRules(game, scenario.turnLimit),
    ...(hidden ? [hidden] : []),
  ];
  const played = quickGameScenario(game.scenarioConfig);
  const convoySide = quickGameConvoySide(game.scenarioConfig);

  return (
    <div className="mx-auto max-w-4xl p-4">
      <div className="mb-4">
        <h2 className="text-text-theme-primary text-section mb-2">
          Review Scenario
        </h2>
        <p className="text-text-theme-muted text-sm">
          Check both forces, then choose how to play the battle.
        </p>
      </div>

      {/* Scenario overview */}
      <Card className="mb-4 border-cyan-500/30 bg-gradient-to-r from-cyan-900/20 to-purple-900/20">
        <h3 className="text-text-theme-primary text-card mb-3">
          {scenario.template.name}
        </h3>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Fact term="Map" value={scenario.mapPreset.name}>
            <dd className={`${factDetail} capitalize`}>
              {scenario.mapPreset.biome}
            </dd>
            <dd className={factDetail} data-testid="quick-game-conditions">
              {describeBattleConditions(quickGameConditions(game))}
            </dd>
          </Fact>
          <Fact term="Objective" value={objectiveTitle(played)}>
            {rules.length > 0 && (
              <dd className={factDetail}>{rules.join(', ')}</dd>
            )}
          </Fact>
          <Fact term="Enemy Faction" value={enemyFactionName(faction, era)}>
            <dd className={factDetail}>{era}</dd>
          </Fact>
          <Fact
            term="Turn Limit"
            value={
              scenario.turnLimit === 0
                ? 'Unlimited'
                : plural(scenario.turnLimit, 'turn')
            }
          />
        </dl>
      </Card>

      {/* Forces comparison */}
      <div className="mb-4 grid gap-4 md:grid-cols-2">
        <ForceDisplay
          title="Your Force"
          force={game.playerForce}
          hasConvoy={convoySide === 'player'}
          reinforcements={quickGameReinforcements(scenario, 'player')}
        />
        <ForceDisplay
          title="Opposition"
          force={game.opponentForce}
          isOpponent
          pilotTier={game.scenarioConfig.aiTier ?? 'Regular'}
          hasConvoy={convoySide === 'opponent'}
          reinforcements={quickGameReinforcements(scenario, 'opponent')}
        />
      </div>

      <QuickGameForceBalance
        busy={
          drawing
            ? 'Drawing a new opponent.'
            : isLoading
              ? 'Not while a battle is starting.'
              : undefined
        }
        failed={pressed === 'draw'}
        onDraw={() => {
          setPressed('draw');
          drawAnotherOpponent();
        }}
      />

      {/* Modifiers */}
      <ModifierDisplay />

      {/* Victory conditions */}
      <Card className="mb-4">
        <h3 className={cardTitle}>Victory Conditions</h3>
        <ul className="space-y-2">
          {quickGameVictoryConditions(
            played,
            scenario.turnLimit,
            game.scenarioConfig.optionalRules?.includes(TURN_LIMIT_BY_DAMAGE) ??
              false,
          ).map((condition) => (
            <li key={condition} className="flex items-start gap-2 text-sm">
              <AppIcon
                name="check-circle"
                size="inline"
                className="mt-0.5 text-emerald-400"
              />
              <span className="text-text-theme-secondary">{condition}</span>
            </li>
          ))}
        </ul>
      </Card>

      {pressed !== 'draw' && <QuickGameError className="mb-2" />}
      {/* Its line is kept free, so the buttons do not move under a finger. */}
      <p
        id={statusId}
        role="status"
        className="text-text-theme-secondary mb-2 min-h-4 text-xs sm:text-right"
      >
        {waiting}
      </p>
      {/* Move Back to the second row only if focus can follow the grid. */}
      <div className="grid grid-cols-2 gap-2 max-sm:[reading-flow:grid-rows] sm:flex">
        <Button
          variant="ghost"
          onClick={previousStep}
          disabled={isStoringBattle}
          aria-describedby={isStoringBattle ? reason : undefined}
          className="supports-[reading-flow:grid-rows]:max-sm:order-1 sm:mr-auto"
        >
          Back to Configuration
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setPressed('start');
            void startSpectatorMode();
          }}
          disabled={isLoading}
          aria-describedby={reason}
          data-testid="watch-ai-battle-btn"
        >
          Watch AI Battle
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            setPressed('start');
            void startInteractiveSkirmish();
          }}
          disabled={isLoading}
          aria-describedby={reason}
          data-testid="interactive-skirmish-btn"
        >
          Interactive Skirmish
        </Button>
        <Button
          variant="primary"
          onClick={handleAutoResolve}
          disabled={isLoading}
          aria-describedby={reason}
          className="supports-[reading-flow:grid-rows]:max-sm:order-1"
          data-testid="start-game-btn"
        >
          Auto-Resolve
        </Button>
      </div>
    </div>
  );
}
