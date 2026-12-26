import React, { useLayoutEffect, useRef, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { Button } from '@/components/ui/Button';
import { revealedWeaponNames } from '@/lib/battle-session/battleWeaponNames';
import {
  GameEventType,
  GameSide,
  GamePhase,
  GameStatus,
  type IGameState,
  type IGameEvent,
  type IInitiativeRolledPayload,
  type IAttackResolvedPayload,
  type IUnitDestroyedPayload,
} from '@/types/gameplay';
import { opposingSide } from '@/utils/gameplay/morale/moraleShift';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { RollText } from '../RollText';
import { shotOutcome, ShotOutcomeKind, type IShotOutcome } from './shotOutcome';
import { attackSentence } from './shotSummary';
import { initiativeRerolls, initiativeScores } from './turnPresentation';
import styles from './VolleyEdge.module.css';

type Names = Readonly<Record<string, string>>;
const strip =
  'bg-surface-raised text-text-theme-secondary border-border-theme flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2 text-sm';
interface IInitiativeProps {
  readonly turn: number;
  readonly events: readonly IGameEvent[];
  readonly winner: GameSide;
  readonly viewer: GameSide | null;
  readonly busy?: boolean;
  /** `aria-describedby` naming why the choice is blocked, if it is. */
  readonly describedBy?: string;
  readonly onChoose: (side: GameSide) => void;
}

export function InitiativeDecision({
  turn,
  events,
  winner,
  viewer,
  busy,
  describedBy,
  onChoose,
}: IInitiativeProps): React.ReactElement {
  const roll = events.findLast(
    (e) => e.turn === turn && e.type === GameEventType.InitiativeRolled,
  )?.payload as IInitiativeRolledPayload | undefined;
  const choosing = winner === viewer;
  const playerFirst = viewer !== GameSide.Opponent;
  const scores = roll && initiativeScores(roll);
  const rerolls =
    roll &&
    initiativeRerolls(roll, (side) =>
      viewer
        ? side === viewer
          ? 'Allied'
          : 'Enemy'
        : side === GameSide.Player
          ? 'Player'
          : 'Opponent',
    );
  return (
    <section className={strip} aria-label="Initiative order">
      <div className="min-w-0 flex-auto" role="status">
        <div className="text-text-theme-primary font-semibold">
          {choosing
            ? 'You won initiative'
            : viewer
              ? 'Enemy choosing the order'
              : 'Waiting for the initiative winner'}
        </div>
        {scores && (
          <p className="tabular-nums">
            {viewer ? 'Allied' : 'Player'}{' '}
            {playerFirst ? scores.player : scores.opponent} ·{' '}
            {viewer ? 'Enemy' : 'Opponent'}{' '}
            {playerFirst ? scores.opponent : scores.player}
          </p>
        )}
        {rerolls && <p>{rerolls}</p>}
      </div>
      {choosing && (
        <>
          <Button
            type="button"
            variant="primary"
            size="sm"
            aria-describedby={describedBy}
            disabled={busy}
            onClick={() => onChoose(winner)}
          >
            Go first
          </Button>
          <Button
            type="button"
            size="sm"
            aria-describedby={describedBy}
            disabled={busy}
            onClick={() => onChoose(opposingSide(winner))}
          >
            Let the enemy go first
          </Button>
          <p className="basis-full text-xs">
            This order applies to movement and attack declarations. Alternate
            one unit at a time.
          </p>
        </>
      )}
    </section>
  );
}

interface IReviewProps {
  readonly state: Pick<
    IGameState,
    'phase' | 'turn' | 'sequencedTurns' | 'status'
  >;
  readonly events: readonly IGameEvent[];
  readonly names: Names;
  readonly weaponNames?: Names;
  readonly compact?: boolean;
  /** A floating review can be tucked away without losing the selected shot. */
  readonly collapsible?: boolean;
}
export interface IShotResult {
  readonly shot: IAttackResolvedPayload;
  readonly sequence: number;
  /** Viewer-safe outcome read from this shot's own visible events. */
  readonly outcome: IShotOutcome;
  destroyed?: boolean;
}

/** Only associate a public loss with the immediately preceding matching hit.
 * A partial log may have removed the real attacker or the entire shot. */
function reviewedShots(
  events: readonly IGameEvent[],
  turn: number,
): IShotResult[] {
  const results: IShotResult[] = [];
  for (const [index, event] of events.entries()) {
    if (event.turn !== turn || event.phase !== GamePhase.WeaponAttack) continue;
    if (event.type === GameEventType.AttackResolved) {
      results.push({
        shot: event.payload as IAttackResolvedPayload,
        sequence: event.sequence,
        outcome: shotOutcome(events, index),
      });
    } else if (event.type === GameEventType.UnitDestroyed) {
      const loss = event.payload as IUnitDestroyedPayload;
      const last = results.at(-1);
      if (
        last?.shot.hit &&
        last.shot.targetId === loss.unitId &&
        (!loss.killerUnitId || loss.killerUnitId === last.shot.attackerId)
      )
        last.destroyed = true;
    }
  }
  return results;
}

export function visibleVolley(
  state: IReviewProps['state'],
  events: readonly IGameEvent[],
): IShotResult[] {
  if (
    !state.sequencedTurns ||
    (state.phase === GamePhase.WeaponAttack &&
      state.status !== GameStatus.Completed)
  )
    return [];
  return reviewedShots(events, state.turn);
}

export function VolleyReview({
  state,
  events,
  names,
  weaponNames,
  compact = false,
  collapsible = false,
}: IReviewProps): React.ReactElement | null {
  const surface = useBattleSurface();
  const volley = surface?.volley;
  const edge = surface?.panel === 'log';
  const [localSelection, setLocalSelection] = useState<number | null>(null);
  const selected = volley?.current?.sequence ?? localSelection;
  const setSelected = volley?.select ?? setLocalSelection;
  const [hiddenTurn, setHiddenTurn] = useState<number | null>(null);
  const previous = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const focusAfterStep = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    // Wait until React has enabled the return direction, even for two shots.
    focusAfterStep.current?.focus({ preventScroll: true });
    focusAfterStep.current = null;
  }, [selected]);

  const shots = volley?.shots ?? visibleVolley(state, events);
  if (!shots.length) return null;
  const collapsed = collapsible && hiddenTurn === state.turn;
  const toggleLabel = collapsed
    ? 'Show Shooting Results'
    : 'Hide Shooting Results';
  const index = Math.max(
    0,
    shots.findIndex((s) => s.sequence === selected),
  );
  function step(button: HTMLButtonElement, to: number) {
    // Don't take keyboard focus on a remote update or an unfocused click.
    if (document.activeElement === button) {
      if (to === 0) focusAfterStep.current = next.current;
      if (to === shots.length - 1) focusAfterStep.current = previous.current;
    }
    setSelected(shots[to].sequence);
  }

  const { shot, destroyed, outcome } = shots[index];
  const weapons = { ...revealedWeaponNames(events), ...weaponNames };
  const target = names[shot.targetId] || 'Target';
  // The sentence already says "hit", so a hit gets a second line only for
  // the cover it went through.
  const hit = outcome.kind === ShotOutcomeKind.Hit;
  const outcomeMark = {
    'data-testid': 'shot-outcome',
    'data-shot-outcome': outcome.kind,
  };
  const ownLine = !hit || !!outcome.detail;
  const finished = edge && state.status === GameStatus.Completed;
  const edgeStyle = finished ? styles.finished : styles.edge;
  const position = (
    <div
      className="text-text-theme-primary font-semibold"
      data-testid="shooting-review-position"
      data-shot-sequence={shots[index].sequence}
      data-weapon-id={shot.attackerId ? shot.weaponId : undefined}
    >
      {!edge && 'Shooting Results · '}
      <span className="whitespace-nowrap">
        {index + 1} of {shots.length}
      </span>
    </div>
  );
  const arrows = (
    <>
      <Button
        type="button"
        size="sm"
        ref={previous}
        aria-label="Previous Shot"
        disabled={index === 0}
        onClick={(event) => step(event.currentTarget, index - 1)}
      >
        {compact || edge ? (
          <AppIcon name="chevron-left" size="inline" />
        ) : (
          'Previous'
        )}
      </Button>
      <Button
        type="button"
        size="sm"
        ref={next}
        aria-label="Next Shot"
        disabled={index === shots.length - 1}
        onClick={(event) => step(event.currentTarget, index + 1)}
      >
        {compact || edge ? (
          <AppIcon name="chevron-right" size="inline" />
        ) : (
          'Next'
        )}
      </Button>
    </>
  );
  return (
    <section
      aria-label="Shooting Results"
      data-map-label-inset={finished || undefined}
      data-layout={edge ? 'edge' : undefined}
      className={edge ? edgeStyle : collapsed ? 'w-fit' : strip}
      data-collapsed={collapsed || undefined}
    >
      {!collapsed && (
        <div
          aria-live="polite"
          aria-atomic="true"
          className="min-w-0 flex-1 basis-56 break-words"
        >
          {finished && shots.length > 1 ? (
            <div
              role="group"
              aria-label="Shot navigation"
              className={styles.pager}
            >
              {position}
              {arrows}
            </div>
          ) : (
            position
          )}
          <p {...(!ownLine && outcomeMark)}>
            {shot.attackerId && (
              <strong>{names[shot.attackerId] ?? 'Attacker'} </strong>
            )}
            <RollText text={attackSentence(shot, names, weapons, outcome)} />
            {destroyed && (
              <strong
                className={finished ? styles.loss : 'text-text-theme-primary'}
              >
                {finished ? ' Target destroyed' : ` · ${target} destroyed`}
              </strong>
            )}
          </p>
          {ownLine && (
            <p className="text-xs" {...outcomeMark}>
              {!hit && (
                <span
                  className="text-text-theme-primary font-medium"
                  data-outcome-label
                >
                  {outcome.label}
                </span>
              )}
              {!hit && outcome.detail && ' · '}
              {outcome.detail}
            </p>
          )}
        </div>
      )}
      {(collapsible || (!finished && shots.length > 1)) && (
        <div className="flex flex-wrap items-center gap-1">
          {!collapsed && !finished && shots.length > 1 && arrows}
          {collapsible && (
            <button
              type="button"
              aria-expanded={!collapsed}
              aria-label={toggleLabel}
              title={toggleLabel}
              className="hover:bg-surface-raised focus-visible:outline-accent flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-md focus-visible:outline-2"
              onClick={() => setHiddenTurn(collapsed ? null : state.turn)}
            >
              <AppIcon name={collapsed ? 'swords' : 'close'} size="inline" />
              {collapsed && (
                <span className="text-xs tabular-nums">{shots.length}</span>
              )}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
