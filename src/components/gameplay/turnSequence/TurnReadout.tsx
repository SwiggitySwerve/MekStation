import React, { useLayoutEffect, useRef, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';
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

import { BattleStep } from '../compactBattle/BattlePlayback';
import { useBattleSurface } from '../compactBattle/BattleSurface';
import { BattleAction, BattleWindow } from '../compactBattle/BattleWindow';
import { RollText } from '../RollText';
import { shotOutcome, ShotOutcomeKind, type IShotOutcome } from './shotOutcome';
import { attackSummary } from './shotSummary';
import { initiativeRerolls, initiativeScores } from './turnPresentation';
import { useShotReceiptDock } from './useShotReceiptDock';
import styles from './VolleyEdge.module.css';

type Names = Readonly<Record<string, string>>;
const strip = 'flex flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1 text-sm';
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
    <BattleWindow
      at="orders"
      role="region"
      className={strip}
      aria-label="Initiative order"
    >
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
          <BattleAction
            icon="skip-forward"
            label="Let the enemy go first"
            aria-describedby={describedBy}
            disabled={busy}
            onClick={() => onChoose(opposingSide(winner))}
          />
          <BattleAction
            icon="first"
            label="Go first"
            tone="primary"
            aria-describedby={describedBy}
            disabled={busy}
            onClick={() => onChoose(winner)}
          />
          <p className="basis-full text-xs">Skip lets the enemy go first.</p>
        </>
      )}
    </BattleWindow>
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
  const index = Math.max(
    0,
    shots.findIndex((s) => s.sequence === selected),
  );
  const finished = edge && state.status === GameStatus.Completed;
  const receipt = useShotReceiptDock(
    edge && !finished ? shots[index]?.shot : undefined,
  );
  if (!shots.length) return null;
  const collapsed = collapsible && hiddenTurn === state.turn;
  const toggleLabel = collapsed
    ? 'Show Shooting Results'
    : 'Hide Shooting Results';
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
  const attacker = shot.attackerId && (
    <strong>{names[shot.attackerId] ?? 'Attacker'}</strong>
  );
  // The finished receipt has two lines below its arrows on small screens.
  // Keep the damage with the count unless that space announces a loss.
  const summary = attackSummary(
    shot,
    names,
    weapons,
    outcome,
    finished && !destroyed ? 'heading' : 'inline',
  );
  // The sentence already says "hit", so a hit gets a second line only for
  // the cover it went through.
  const hit = outcome.kind === ShotOutcomeKind.Hit;
  const outcomeMark = {
    'data-testid': 'shot-outcome',
    'data-shot-outcome': outcome.kind,
  };
  const briefMiss = outcome.kind === ShotOutcomeKind.Miss;
  const inlineMiss = edge && !finished && briefMiss;
  const ownLine = !inlineMiss && (!hit || !!outcome.detail);
  const edgeStyle = finished ? styles.finished : styles.edge;
  const position = (
    <div
      className={
        edge && !finished && shots.length === 1
          ? 'sr-only'
          : 'text-text-theme-primary font-semibold'
      }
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
      <BattleStep
        ref={previous}
        direction="previous"
        label="Previous Shot"
        disabled={index === 0}
        onClick={(event) => step(event.currentTarget, index - 1)}
      />
      <BattleStep
        ref={next}
        direction="next"
        label="Next Shot"
        disabled={index === shots.length - 1}
        onClick={(event) => step(event.currentTarget, index + 1)}
      />
    </>
  );
  const sentence = (
    <p {...((finished ? hit : !ownLine) && outcomeMark)}>
      {!finished && attacker && <>{attacker} </>}
      {summary.action}
      {summary.roll && (
        <>
          {' '}
          <span className={styles.comparison}>
            <RollText text={summary.roll.trim()} />
          </span>
        </>
      )}
      {summary.detail}
      {finished && attacker && (
        <span className={styles.source}> From {attacker}</span>
      )}
      {inlineMiss && outcome.detail && (
        <span data-outcome-label> · {outcome.detail}</span>
      )}
      {destroyed && !finished && (
        <strong className="text-text-theme-primary">
          {' '}
          · {target} destroyed
        </strong>
      )}
    </p>
  );
  const report = (
    <>
      {sentence}
      {finished ? (
        !briefMiss &&
        outcome.detail && <p className="text-xs">{outcome.detail}</p>
      ) : ownLine ? (
        <p className="text-xs" {...outcomeMark}>
          {!hit && (
            <span
              className="text-text-theme-primary font-normal"
              data-outcome-label
            >
              {outcome.label}
            </span>
          )}
          {!hit && outcome.detail && ' · '}
          {outcome.detail}
        </p>
      ) : null}
    </>
  );
  return (
    <section
      ref={receipt}
      aria-label="Shooting Results"
      data-map-label-inset={edge || undefined}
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
          {finished || (edge && shots.length > 1) ? (
            <div
              className={styles.pager}
              role="group"
              aria-label="Shot navigation"
            >
              <div className={styles.summary}>
                {position}
                {finished && destroyed ? (
                  <strong className={styles.loss}>Target destroyed</strong>
                ) : summary.damage !== undefined ? (
                  <strong className={styles.damage}>
                    {summary.damage}{' '}
                    <LogSign icon="impact" word="damage" title="Damage" />
                  </strong>
                ) : finished && !hit ? (
                  <span data-outcome-label {...outcomeMark}>
                    {briefMiss && outcome.detail
                      ? outcome.detail
                      : outcome.label}
                  </span>
                ) : null}
              </div>
              {shots.length > 1 && arrows}
            </div>
          ) : (
            position
          )}
          {/* Reset scrolling on a new shot without remounting the focused arrow. */}
          {edge ? (
            <div
              key={shots[index].sequence}
              className={styles.description}
              data-testid="shot-description"
            >
              {report}
            </div>
          ) : (
            report
          )}
        </div>
      )}
      {(collapsible || (!edge && shots.length > 1)) && (
        <div className="flex flex-wrap items-center gap-1">
          {!collapsed && !edge && shots.length > 1 && arrows}
          {collapsible && (
            <button
              type="button"
              aria-expanded={!collapsed}
              aria-label={toggleLabel}
              title={toggleLabel}
              className="focus-visible:outline-accent rounded-control flex min-h-11 min-w-11 items-center justify-center gap-1 focus-visible:outline-2"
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
