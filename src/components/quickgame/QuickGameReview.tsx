/**
 * Quick Game Review Component
 * Displays scenario summary and allows starting the game.
 */

import { useId, useState } from 'react';

import { MatchActionBar } from '@/components/multiplayer/MatchActionBar';
import { Badge, Button, Card } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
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
import { type IBattleModifier } from '@/types/scenario';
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
import { QuickGameMapCard } from './QuickGameMapCard';
import { useQuickGameMap } from './useQuickGameMap';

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

/** What the turn limit does without a mission, which decides that itself. */
function turnLimitResult(turnLimit: number, byDamage: boolean): string {
  return byDamage
    ? `After turn ${turnLimit} the side that dealt more damage wins.`
    : `After turn ${turnLimit} the battle is a draw if both sides still stand.`;
}

const SIDES = {
  both: { label: 'Both Sides', badge: 'slate' },
  player: { label: 'For You', badge: 'cyan' },
  opponent: { label: 'Against You', badge: 'red' },
} as const;

/** Whom a modifier helps. Weather, mines and the turn limit meet both sides. */
function modifierSide({ effect, implementation }: IBattleModifier) {
  const shared =
    implementation.conditions !== undefined ||
    implementation.minefields !== undefined ||
    implementation.type === 'objective_modifier';
  if (shared || effect === 'neutral') return SIDES.both;
  return effect === 'positive' ? SIDES.player : SIDES.opponent;
}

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
      <h3 className="text-text-theme-primary mb-3 font-semibold">
        Battle Modifiers
      </h3>
      {modifiers.map((modifier) => {
        const side = modifierSide(modifier);
        return (
          <Disclosure
            key={modifier.id}
            title={
              <>
                <span className="text-text-theme-primary mr-auto">
                  {modifier.name}
                </span>
                <Badge variant={side.badge} size="sm">
                  {side.label}
                </Badge>
              </>
            }
          >
            <p className="text-text-theme-secondary text-sm">
              {modifier.description}
            </p>
          </Disclosure>
        );
      })}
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

/** The ways to fight, as their buttons and the waiting text name them. */
const STARTS = {
  watch: 'Watch AI Battle',
  auto: 'Auto-Resolve',
  play: 'Interactive Skirmish',
} as const;
type Start = keyof typeof STARTS;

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
  const isStoringBattle = useQuickGameSelector(
    (state) => state.isStoringBattle,
  );

  const drawAnotherOpponent = useQuickGameSelector(
    (state) => state.drawAnotherOpponent,
  );
  const stopDrawing = useQuickGameSelector((state) => state.stopDrawing);
  const statusId = useId();
  const victoryId = useId();
  // The store says that something is under way, not what the player pressed.
  // Leaving the page ends a start that is not stored yet, so without a press
  // here it is a draw.
  const [pressed, setPressed] = useState<'draw' | Start>();
  const start = pressed === 'draw' ? undefined : pressed;
  const drawing = isLoading && !isStoringBattle && !start;
  const waiting = isStoringBattle
    ? 'Saving the battle. It opens once it is saved.'
    : drawing
      ? 'Drawing a new opponent. This one stays until it is ready.'
      : isLoading && start
        ? `Starting ${STARTS[start]}. Back to Configuration stops it.`
        : undefined;
  // No battle before its map is made.
  const noMap =
    game && (map.drawing || !isQuickGameMapMade(game))
      ? map.failed
        ? 'A battle needs a map. Choose New Map.'
        : 'Waiting for the map.'
      : undefined;
  const reason = (waiting ?? noMap) && statusId;

  /** One of the starts: only the pressed one shows that it is under way. */
  const startButton = (
    mode: Start,
    begin: () => void,
    props: Pick<
      React.ComponentProps<typeof Button>,
      'variant' | 'className'
    > & { readonly 'data-testid': string },
  ) => {
    const running = isLoading && start === mode;
    return (
      <Button
        {...props}
        onClick={() => {
          setPressed(mode);
          begin();
        }}
        isLoading={running}
        disabled={isLoading || !!noMap}
        aria-describedby={reason}
      >
        {running ? (isStoringBattle ? 'Saving…' : 'Starting…') : STARTS[mode]}
      </Button>
    );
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
    <div className="mx-auto max-w-4xl p-4 sm:max-md:px-6 md:pb-6 [&_:is(button,summary,input,select)]:md:scroll-mb-40">
      <h2 className="text-text-theme-primary text-section mb-4">
        Review Scenario
      </h2>

      {/* Scenario overview */}
      <Card className="mb-4">
        <h3 className="text-text-theme-primary text-card mb-3">
          {scenario.template.name}
        </h3>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Fact term="Map" value={ground.name}>
            <dd className={`${factDetail} capitalize`}>{ground.detail}</dd>
            <dd className={factDetail} data-testid="quick-game-conditions">
              {describeBattleConditions(quickGameConditions(game))}
            </dd>
          </Fact>
          <Fact term="Objective" value={objectiveTitle(played)}>
            {!played.mission && (
              <dd className={factDetail}>Destroyed or forced off the map</dd>
            )}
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
          >
            {scenario.turnLimit > 0 && !played.mission && (
              <dd className={factDetail}>
                {turnLimitResult(
                  scenario.turnLimit,
                  game.scenarioConfig.optionalRules?.includes(
                    TURN_LIMIT_BY_DAMAGE,
                  ) ?? false,
                )}
              </dd>
            )}
          </Fact>
        </dl>
        {/* Without a mission the facts above say all of it. */}
        {played.mission && (
          <section aria-labelledby={victoryId} className="mt-4">
            <h4
              id={victoryId}
              className="text-text-theme-primary text-sm font-semibold"
            >
              Victory Conditions
            </h4>
            <ul className="text-text-theme-secondary mt-1 list-disc pl-4 text-sm">
              <li>{played.summary}</li>
              {played.wipeOut && <li>{played.wipeOut}</li>}
            </ul>
          </section>
        )}
      </Card>

      {generated && <QuickGameMapCard game={game} map={map} busy={isLoading} />}

      <QuickGameForceBalance
        drawing={drawing}
        lockedBy={waiting && statusId}
        failed={pressed === 'draw'}
        onDraw={() => {
          setPressed('draw');
          drawAnotherOpponent();
        }}
        onStop={stopDrawing}
      />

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
          replacing={drawing}
          pilotTier={game.scenarioConfig.aiTier ?? 'Regular'}
          hasConvoy={convoySide === 'opponent'}
          reinforcements={quickGameReinforcements(scenario, 'opponent')}
        />
      </div>

      <ModifierDisplay />

      <MatchActionBar data-testid="quick-game-actions">
        <div className="w-full min-w-0 space-y-2">
          {pressed !== 'draw' && (
            <QuickGameError title={start && `${STARTS[start]} did not start`} />
          )}
          <p
            id={statusId}
            role="status"
            className="text-text-theme-secondary text-sm"
          >
            {waiting ??
              noMap ??
              'Watch it, skip to the result, or play it yourself.'}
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
            {startButton('watch', () => void startSpectatorMode(), {
              'data-testid': 'watch-ai-battle-btn',
            })}
            {startButton(
              'auto',
              () => {
                if (startGame()) void startBattle();
              },
              { 'data-testid': 'start-game-btn' },
            )}
            {startButton('play', () => void startInteractiveSkirmish(), {
              variant: 'primary',
              className: 'supports-[reading-flow:grid-rows]:max-sm:order-1',
              'data-testid': 'interactive-skirmish-btn',
            })}
          </div>
        </div>
      </MatchActionBar>
    </div>
  );
}
