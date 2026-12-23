/**
 * Quick Game Review Component
 * Displays scenario summary and allows starting the game.
 */

import { Button, Card } from '@/components/ui';
import { SvgIcon } from '@/components/ui/SvgIcon';
import { describeBattleConditions } from '@/constants/scenario/battleConditions';
import { BATTLE_SETUP_RULES } from '@/constants/scenario/battleSetupRules';
import { getAppliedModifiers } from '@/constants/scenario/modifiers';
import { FACTION_NAMES } from '@/constants/scenario/rats';
import { resolveQuickGameEnemy } from '@/lib/quick-game/quickGameEnemyFaction';
import { quickGameConditions } from '@/lib/quick-game/quickGameOpponent';
import { useQuickGameSelector } from '@/stores/useQuickGameStore';
import { type IQuickGameInstance } from '@/types/quickgame';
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
}

function ForceDisplay({
  title,
  force,
  isOpponent,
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
        </div>
      </div>
    </Card>
  );
}

// =============================================================================
// Modifier Display
// =============================================================================

/** The optional rules this game is played with, by name. */
function chosenRules(
  { scenarioConfig }: IQuickGameInstance,
  turnLimit: number,
): string[] {
  return BATTLE_SETUP_RULES.filter(
    ({ id }) =>
      scenarioConfig.optionalRules?.includes(id) &&
      (id !== TURN_LIMIT_BY_DAMAGE || turnLimit > 0),
  ).map(({ label }) => label);
}

/**
 * What ends a Quick Game. The template's own objective is not used: no Quick
 * Game battle has a base, convoy or map edge to judge.
 */
function quickGameVictoryConditions(
  turnLimit: number,
  byDamage: boolean,
): readonly string[] {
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
                  <SvgIcon
                    size="inline"
                    className="h-3 w-3"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M5 13l4 4L19 7"
                    />
                  </SvgIcon>
                ) : modifier.effect === 'negative' ? (
                  <SvgIcon
                    size="inline"
                    className="h-3 w-3"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </SvgIcon>
                ) : (
                  <SvgIcon
                    size="inline"
                    className="h-3 w-3"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M20 12H4"
                    />
                  </SvgIcon>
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
              <p className="text-text-theme-primary">Destroy All Enemies</p>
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
        <ForceDisplay title="Your Force" force={game.playerForce} />
        <ForceDisplay
          title="Opposition"
          force={game.opponentForce}
          isOpponent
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
              scenario.turnLimit,
              game.scenarioConfig.optionalRules?.includes(
                TURN_LIMIT_BY_DAMAGE,
              ) ?? false,
            ).map((condition) => (
              <li key={condition} className="flex items-start gap-2 text-sm">
                <SvgIcon
                  size="inline"
                  className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-400"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                  />
                </SvgIcon>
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
