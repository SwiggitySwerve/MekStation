/**
 * Quick Game Review Component
 * Displays scenario summary and allows starting the game.
 */

import { useId } from 'react';

import { MatchActionBar } from '@/components/multiplayer/MatchActionBar';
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
  quickGameMapWords,
  quickGameScenario,
  type IQuickGameScenario,
} from '@/lib/quick-game/quickGameScenarios';
import { useQuickGameSelector } from '@/stores/useQuickGameStore';
import { isQuickGameMapMade, type IQuickGameInstance } from '@/types/quickgame';
import { plural } from '@/utils/formatting/plural';
import {
  hiddenInformationOf,
  hiddenInformationSummary,
} from '@/utils/gameplay/hiddenInformation';
import { missionGoal } from '@/utils/gameplay/objectives/battleMissionText';
import { TURN_LIMIT_BY_DAMAGE } from '@/utils/gameplay/turnLimitOutcome';

import { QuickGameForceBalance } from './QuickGameForceBalance';
import { ForceDisplay } from './QuickGameForceDisplay';
import { QuickGameMapCard } from './QuickGameMapCard';
import { useQuickGameMap } from './useQuickGameMap';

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

function ModifierDisplay(): React.ReactElement {
  const game = useQuickGameSelector((state) => state.game);
  const modifiers = getAppliedModifiers(
    game?.scenario?.modifiers ?? [],
    game?.scenario?.turnLimit ?? 0,
  );

  if (modifiers.length === 0) {
    return (
      <Card className="bg-surface-base/50">
        <div className="text-text-theme-muted p-4 text-center text-sm">
          No battle modifiers active
        </div>
      </Card>
    );
  }

  return (
    <Card>
      <div className="border-edge-box border-b p-4">
        <h3 className="text-text-theme-primary font-semibold">
          Battle Modifiers
        </h3>
      </div>
      <div className="space-y-2 p-4">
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
  const map = useQuickGameMap(game);
  const noMapReason = useId();

  const handleAutoResolve = () => {
    if (startGame()) {
      void startBattle();
    }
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
  const generated = !!game.scenarioConfig.battlefield;
  const noMap = map.drawing || !isQuickGameMapMade(game);
  // A generated map is named once it is drawn, never after the preset.
  const ground =
    generated && !scenario.battlefield
      ? {
          name: 'Generated Map',
          // The card below says that it is being drawn.
          detail: map.failed ? 'Not made' : '',
        }
      : quickGameMapWords(scenario);
  const played = quickGameScenario(game.scenarioConfig);
  const convoySide = quickGameConvoySide(game.scenarioConfig);

  return (
    <div className="mx-auto max-w-4xl p-4 sm:max-md:px-6">
      <div className="mb-6">
        <h2 className="text-text-theme-primary text-section mb-2">
          Review Scenario
        </h2>
        <p className="text-text-theme-muted text-sm">
          Review the generated battle scenario before starting.
        </p>
      </div>

      {/* Scenario overview */}
      <Card className="mb-6 border-cyan-500/30 bg-gradient-to-r from-cyan-900/20 to-purple-900/20">
        <div className="p-6">
          <div className="mb-4 flex items-start justify-between">
            <div>
              <h3 className="text-text-theme-primary text-card">
                {scenario.template.name}
              </h3>
            </div>
            <div className="text-right">
              <p className="text-text-theme-muted text-xs">Turn Limit</p>
              <p className="text-text-theme-primary font-normal">
                {scenario.turnLimit === 0
                  ? 'Unlimited'
                  : plural(scenario.turnLimit, 'turn')}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 text-sm">
            <div>
              <p className="text-text-theme-muted">Map</p>
              <p className="text-text-theme-primary">{ground.name}</p>
              <p className="text-text-theme-muted text-xs capitalize">
                {ground.detail}
              </p>
              <p
                className="text-text-theme-muted text-xs"
                data-testid="quick-game-conditions"
              >
                {describeBattleConditions(quickGameConditions(game))}
              </p>
            </div>
            <div>
              <p className="text-text-theme-muted">Objective</p>
              <p className="text-text-theme-primary">
                {objectiveTitle(played)}
              </p>
              {rules.length > 0 && (
                <p className="text-text-theme-muted text-xs">
                  {rules.join(', ')}
                </p>
              )}
            </div>
            <div>
              <p className="text-text-theme-muted">Enemy Faction</p>
              <p className="text-text-theme-primary">
                {enemyFactionName(faction, era)}
              </p>
              <p className="text-text-theme-muted text-xs">{era}</p>
            </div>
          </div>
        </div>
      </Card>

      {generated && <QuickGameMapCard game={game} map={map} busy={isLoading} />}

      {/* Forces comparison */}
      <div className="mb-6 grid gap-4 md:grid-cols-2">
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
          hasConvoy={convoySide === 'opponent'}
          reinforcements={quickGameReinforcements(scenario, 'opponent')}
        />
      </div>

      <QuickGameForceBalance />

      {/* Modifiers */}
      <div className="mb-6">
        <ModifierDisplay />
      </div>

      {/* Victory conditions */}
      <Card className="mb-6">
        <div className="border-edge-box border-b p-4">
          <h3 className="text-text-theme-primary font-semibold">
            Victory Conditions
          </h3>
        </div>
        <div className="p-4">
          <ul className="space-y-2">
            {quickGameVictoryConditions(
              played,
              scenario.turnLimit,
              game.scenarioConfig.optionalRules?.includes(
                TURN_LIMIT_BY_DAMAGE,
              ) ?? false,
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
        </div>
      </Card>

      <Button variant="secondary" onClick={previousStep} className="mb-6">
        Back to Configuration
      </Button>

      {/* In view from the start: with a map the page is several screens long. */}
      <MatchActionBar data-testid="quick-game-start-bar">
        {/* A button that is off stands beside its reason. */}
        {noMap && (
          <p id={noMapReason} className="text-text-theme-muted text-sm">
            {map.failed
              ? 'A battle needs a map. Choose New Map.'
              : 'Waiting for the map.'}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-3 md:ml-auto">
          <Button
            variant="secondary"
            onClick={() => void startSpectatorMode()}
            disabled={isLoading || noMap}
            aria-describedby={noMap ? noMapReason : undefined}
            data-testid="watch-ai-battle-btn"
          >
            Watch AI Battle
          </Button>
          <Button
            variant="secondary"
            onClick={() => void startInteractiveSkirmish()}
            disabled={isLoading || noMap}
            aria-describedby={noMap ? noMapReason : undefined}
            data-testid="interactive-skirmish-btn"
          >
            Interactive Skirmish
          </Button>
          <Button
            variant="primary"
            onClick={handleAutoResolve}
            disabled={isLoading || noMap}
            aria-describedby={noMap ? noMapReason : undefined}
            data-testid="start-game-btn"
          >
            Auto-Resolve
          </Button>
        </div>
      </MatchActionBar>
    </div>
  );
}
