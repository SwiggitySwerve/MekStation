/**
 * Quick Game Review Component
 * Displays scenario summary and allows starting the game.
 */

import { Button, Card } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { describeBattleConditions } from '@/constants/scenario/battleConditions';
import { changedRuleLabels } from '@/constants/scenario/battleSetupRules';
import { getAppliedModifiers } from '@/constants/scenario/modifiers';
import { FACTION_NAMES } from '@/constants/scenario/rats';
import { quickGameReinforcements } from '@/lib/quick-game/quickGameAsFought';
import { resolveQuickGameEnemy } from '@/lib/quick-game/quickGameEnemyFaction';
import { quickGameConditions } from '@/lib/quick-game/quickGameOpponent';
import {
  quickGameConvoySide,
  quickGameScenario,
  type IQuickGameScenario,
} from '@/lib/quick-game/quickGameScenarios';
import { useQuickGameSelector } from '@/stores/useQuickGameStore';
import {
  type IQuickGameInstance,
  type IQuickGameUnit,
} from '@/types/quickgame';
import { missionGoal } from '@/utils/gameplay/objectives/battleMissionText';
import { TURN_LIMIT_BY_DAMAGE } from '@/utils/gameplay/turnLimitOutcome';

import { QuickGameForceBalance } from './QuickGameForceBalance';

// =============================================================================
// Force Display Component
// =============================================================================

interface ForceDisplayProps {
  title: string;
  force: {
    name: string;
    units: readonly {
      instanceId: string;
      name: string;
      chassis: string;
      variant: string;
      bv: number;
      tonnage: number;
      gunnery: number;
      piloting: number;
      pilotName?: string;
    }[];
    totalBV: number;
    totalTonnage: number;
  };
  isOpponent?: boolean;
  /** This side also brings the trucks the launch adds. */
  hasConvoy?: boolean;
  /** Units that join this side during the battle. */
  reinforcements: readonly IQuickGameUnit[];
}

function ForceDisplay({
  title,
  force,
  isOpponent,
  hasConvoy,
  reinforcements,
}: ForceDisplayProps): React.ReactElement {
  return (
    <Card className={isOpponent ? 'border-red-500/30' : 'border-cyan-500/30'}>
      <div className="border-border-theme border-b p-4">
        <div className="flex items-center justify-between">
          <h3
            className={`font-medium ${isOpponent ? 'text-red-400' : 'text-cyan-400'}`}
          >
            {title}
          </h3>
          <div className="text-text-theme-muted text-sm">
            <span
              className={`font-medium ${isOpponent ? 'text-red-400' : 'text-cyan-400'}`}
            >
              {force.totalBV.toLocaleString()}
            </span>{' '}
            BV / {force.totalTonnage} tons
          </div>
        </div>
      </div>

      <div className="p-4">
        <div className="space-y-2">
          {force.units.map((unit) => (
            <div
              key={unit.instanceId}
              className="bg-surface-base flex items-center justify-between rounded p-2"
            >
              <div>
                <p className="text-text-theme-primary text-sm">{unit.name}</p>
                <p className="text-text-theme-muted text-xs">
                  {unit.pilotName && `${unit.pilotName} - `}
                  {unit.gunnery}/{unit.piloting}
                </p>
              </div>
              <div className="text-text-theme-muted text-right text-xs">
                <p>{unit.tonnage}t</p>
                <p>{unit.bv.toLocaleString()} BV</p>
              </div>
            </div>
          ))}
          {reinforcements.map((unit) => (
            <div
              key={unit.instanceId}
              className="bg-surface-base rounded p-2"
              data-testid="reinforcement-row"
            >
              <p className="text-text-theme-primary text-sm">{unit.name}</p>
              <p className="text-text-theme-muted text-xs">
                Arrives on turn {unit.arrivesOnTurn}. {unit.gunnery}/
                {unit.piloting}, {unit.bv.toLocaleString()} BV, not counted
                above.
              </p>
            </div>
          ))}
          {hasConvoy && (
            <div className="bg-surface-base rounded p-2">
              <p className="text-text-theme-primary text-sm">4 Convoy Trucks</p>
              <p className="text-text-theme-muted text-xs">
                Flatbed Truck, 4/5. Not counted in Battle Value.
              </p>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}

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
    return [summary, wipeOut, `The battle lasts ${turnLimit} turns.`];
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
      <div className="border-border-theme border-b p-4">
        <h3 className="text-text-theme-primary font-medium">
          Battle Modifiers
        </h3>
      </div>
      <div className="space-y-2 p-4">
        {modifiers.map((modifier) => (
          <div
            key={modifier.id}
            className={`rounded p-3 ${
              modifier.effect === 'positive'
                ? 'border border-emerald-700/50 bg-emerald-900/30'
                : modifier.effect === 'negative'
                  ? 'border border-red-700/50 bg-red-900/30'
                  : 'border-border-theme bg-surface-base border'
            }`}
          >
            <div className="flex items-start gap-2">
              <div
                className={`mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded ${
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
                <p className="text-text-theme-primary text-sm font-medium">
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
  const rules = chosenRules(game, scenario.turnLimit);
  const played = quickGameScenario(game.scenarioConfig);
  const convoySide = quickGameConvoySide(game.scenarioConfig);

  return (
    <div className="mx-auto max-w-4xl p-4">
      <div className="mb-6">
        <h2 className="text-text-theme-primary mb-2 text-xl font-semibold">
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
              <h3 className="text-text-theme-primary text-lg font-semibold">
                {scenario.template.name}
              </h3>
            </div>
            <div className="text-right">
              <p className="text-text-theme-muted text-xs">Turn Limit</p>
              <p className="text-text-theme-primary font-medium">
                {scenario.turnLimit === 0
                  ? 'Unlimited'
                  : `${scenario.turnLimit} turns`}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-4 text-sm">
            <div>
              <p className="text-text-theme-muted">Map</p>
              <p className="text-text-theme-primary">
                {scenario.mapPreset.name}
              </p>
              <p className="text-text-theme-muted text-xs capitalize">
                {scenario.mapPreset.biome}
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
                {FACTION_NAMES[faction] ?? faction}
              </p>
              <p className="text-text-theme-muted text-xs">{era}</p>
            </div>
          </div>
        </div>
      </Card>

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
        <div className="border-border-theme border-b p-4">
          <h3 className="text-text-theme-primary font-medium">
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

      {/* Navigation */}
      <div className="flex flex-wrap justify-between gap-3">
        <Button variant="secondary" onClick={previousStep}>
          Back to Configuration
        </Button>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            onClick={() => void startSpectatorMode()}
            disabled={isLoading}
            data-testid="watch-ai-battle-btn"
          >
            Watch AI Battle
          </Button>
          <Button
            variant="secondary"
            onClick={() => void startInteractiveSkirmish()}
            disabled={isLoading}
            data-testid="interactive-skirmish-btn"
          >
            Interactive Skirmish
          </Button>
          <Button
            variant="primary"
            onClick={handleAutoResolve}
            disabled={isLoading}
            data-testid="start-game-btn"
          >
            Auto-Resolve
          </Button>
        </div>
      </div>
    </div>
  );
}
