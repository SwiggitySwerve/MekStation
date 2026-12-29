/**
 * Quick Game Results Sub-Components
 * Extracted sections: ResultBanner, BattleSummary, UnitStatusRow.
 */

import type React from 'react';

import type { ICombatStats, IGameOutcome } from '@/lib/battle-session';
import type { IGameEvent } from '@/types/gameplay';
import type { IQuickGameUnit } from '@/types/quickgame/QuickGameInterfaces';
import type { IKeyMoment } from '@/types/simulation-viewer/IKeyMoment';

import { useBattleViewer } from '@/components/gameplay/battleSidesContext';
import { pickerLook } from '@/components/gameplay/forcePickerLook';
import { UNIT_STATUS_LABEL } from '@/components/gameplay/soloReview/unitStatusWording';
import { Card } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';
import { KindSign, UnitEndSign } from '@/components/ui/LogKind';
import { useQuickGameSelector } from '@/stores/useQuickGameStore';
import { projectUnitPerformance } from '@/utils/gameplay/combatStatistics';

import type { IQuickGameUnitCondition } from './quickGameResults.derived';

import { type IMomentUnit, KeyMomentsCard } from './QuickGameKeyMoments';
import {
  buildKeyMomentFallback,
  buildResultExplanation,
  ResultExplanationCard,
} from './QuickGameResultExplanation';
import { isWreckedCondition } from './quickGameResults.derived';

// =============================================================================
// Result Banner
// =============================================================================

interface ResultBannerProps {
  winner: 'player' | 'opponent' | 'draw';
  reason: string | null;
  outcome?: Pick<IGameOutcome, 'description' | 'reason' | 'turnsPlayed'> | null;
  turnLimit?: number | null;
}

export function ResultBanner({
  winner,
  reason,
  outcome,
  turnLimit,
}: ResultBannerProps): React.ReactElement {
  const config = {
    player: {
      title: 'Victory!',
      color: 'from-emerald-600 to-emerald-800',
      textColor: 'text-emerald-100',
      icon: <AppIcon name="trophy" size="hero" />,
    },
    opponent: {
      title: 'Defeat',
      color: 'from-red-600 to-red-800',
      textColor: 'text-red-100',
      icon: <AppIcon name="error" size="hero" />,
    },
    draw: {
      title: 'Draw',
      color: 'from-amber-600 to-amber-800',
      textColor: 'text-amber-100',
      icon: <AppIcon name="draw" size="hero" />,
    },
  };

  const { title, color, textColor, icon } = config[winner];
  const reasonLabel = formatResultReason({ outcome, reason, turnLimit });

  return (
    <div className={`bg-gradient-to-r ${color} rounded-box p-8 text-center`}>
      <div className={`${textColor} mb-4 flex justify-center`}>{icon}</div>
      <h2 className={`text-page ${textColor} mb-2`}>{title}</h2>
      {reasonLabel && (
        <p className={`${textColor} opacity-80`}>{reasonLabel}</p>
      )}
    </div>
  );
}

function formatResultReason({
  outcome,
  reason,
  turnLimit,
}: {
  readonly outcome:
    | Pick<IGameOutcome, 'description' | 'reason' | 'turnsPlayed'>
    | null
    | undefined;
  readonly reason: string | null;
  readonly turnLimit: number | null | undefined;
}): string | null {
  const effectiveReason = outcome?.reason ?? reason;
  if (!effectiveReason) return null;

  if (effectiveReason === 'turn_limit') {
    const turnsPlayed = outcome?.turnsPlayed;
    if (typeof turnsPlayed === 'number' && turnLimit && turnLimit > 0) {
      return `Turn limit reached (${turnsPlayed}/${turnLimit})`;
    }
    if (typeof turnsPlayed === 'number') {
      return `Turn limit reached (${turnsPlayed})`;
    }
    return 'Turn limit reached';
  }

  if (outcome) {
    return outcome.description;
  }

  return effectiveReason.replace(/_/g, ' ');
}

// =============================================================================
// Battle Summary
// =============================================================================

interface BattleSummaryProps {
  outcome: IGameOutcome | null;
  combatStats: ICombatStats | null;
  keyMoments: readonly IKeyMoment[];
}

export function BattleSummary({
  outcome,
  combatStats,
  keyMoments,
}: BattleSummaryProps): React.ReactElement {
  const game = useQuickGameSelector((state) => state.game);

  if (!game) return <></>;

  const resultExplanation = buildResultExplanation(game, outcome);
  const keyMomentFallback = buildKeyMomentFallback(game, outcome);

  return (
    <div className="space-y-4">
      <ResultExplanationCard explanation={resultExplanation} />

      <Card>
        <div className="border-edge-box border-b p-4">
          <h3 className="text-text-theme-primary font-semibold">
            Battle Statistics
          </h3>
        </div>
        <div className="p-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-text-theme-muted mb-1 text-xs tracking-wide uppercase">
                Your Losses
              </p>
              <p className="text-text-theme-primary">
                {outcome ? `${outcome.playerUnitsDestroyed} destroyed` : '—'}
              </p>
            </div>
            <div>
              <p className="text-text-theme-muted mb-1 text-xs tracking-wide uppercase">
                Enemy Losses
              </p>
              <p className="text-text-theme-primary">
                {outcome ? `${outcome.opponentUnitsDestroyed} destroyed` : '—'}
              </p>
            </div>
            <div>
              <p className="text-text-theme-muted mb-1 text-xs tracking-wide uppercase">
                Turns Played
              </p>
              <p className="text-text-theme-primary">
                {outcome?.turnsPlayed ?? game.turn}
              </p>
            </div>
            <div>
              <p className="text-text-theme-muted mb-1 text-xs tracking-wide uppercase">
                Duration
              </p>
              <p className="text-text-theme-primary">
                {outcome
                  ? `${Math.floor(outcome.durationMs / 60000)} min`
                  : '—'}
              </p>
            </div>
            {combatStats && (
              <>
                <div>
                  <p className="text-text-theme-muted mb-1 text-xs tracking-wide uppercase">
                    Damage Dealt
                  </p>
                  <p className="text-cyan-400">
                    {combatStats.playerDamageDealt}
                  </p>
                </div>
                <div>
                  <p className="text-text-theme-muted mb-1 text-xs tracking-wide uppercase">
                    Damage Taken
                  </p>
                  <p className="text-red-400">
                    {combatStats.opponentDamageDealt}
                  </p>
                </div>
                <div>
                  <p className="text-text-theme-muted mb-1 text-xs tracking-wide uppercase">
                    Critical Hits
                  </p>
                  <p className="text-amber-400">{combatStats.criticalHits}</p>
                </div>
              </>
            )}
          </div>
        </div>
      </Card>

      <KeyMomentsCard
        keyMoments={keyMoments}
        units={
          new Map<string, IMomentUnit>([
            ...game.playerForce.units.map(
              (unit) =>
                [unit.instanceId, { name: unit.name, side: 'Player' }] as const,
            ),
            ...(game.opponentForce?.units ?? []).map(
              (unit) =>
                [
                  unit.instanceId,
                  { name: unit.name, side: 'Opponent' },
                ] as const,
            ),
          ])
        }
        emptyStateDetail={keyMomentFallback}
      />
    </div>
  );
}

// =============================================================================
// Unit Status Row
// =============================================================================

/**
 * Leaving the battle and destruction come from the unit's lifecycle, never
 * from the damage bucket, so a retreated unit cannot read as operational.
 * Without a recorded condition the Quick Game wrapper flags remain the
 * fallback.
 */
function unitStatusSign(
  unit: IQuickGameUnit,
  condition: IQuickGameUnitCondition | undefined,
): React.ReactElement {
  const survived = <KindSign kind="intact" word="Survived" />;
  if (!condition) {
    if (unit.isDestroyed) return <UnitEndSign code="destroyed" />;
    if (unit.isWithdrawn)
      return <UnitEndSign code="withdrawn" word="Withdrawn" />;
    // The battle ended before its turn came.
    if (unit.arrivesOnTurn !== undefined)
      return <KindSign kind="notFought" word="Never Arrived" />;
    return survived;
  }

  const { standing, damage } = condition;
  if (standing.kind === 'destroyed') return <UnitEndSign code="destroyed" />;
  if (standing.kind === 'exited') {
    const exit = (
      <UnitEndSign
        code={standing.reason}
        word={UNIT_STATUS_LABEL[standing.reason]}
      />
    );
    return standing.destroyed ? (
      <>
        {exit} <UnitEndSign code="destroyed" />
      </>
    ) : (
      exit
    );
  }
  if (!damage) return survived;
  const word = damage.status.replace(/_/g, ' ');
  if (damage.status === 'heavy_damage')
    return <KindSign kind="damaged" word={word} />;
  if (damage.status === 'critical')
    return <KindSign kind="warning" word={word} />;
  return <UnitEndSign code={damage.status} word={word} />;
}

export function UnitStatusRow({
  unit,
  forceType,
  events,
  condition,
}: {
  unit: IQuickGameUnit;
  forceType: 'player' | 'opponent';
  events: readonly IGameEvent[];
  condition?: IQuickGameUnitCondition;
}): React.ReactElement {
  const look = pickerLook(forceType, useBattleViewer());
  const performance = projectUnitPerformance(events, unit.instanceId);

  const statusSign = unitStatusSign(unit, condition);
  const intact = condition !== undefined && !isWreckedCondition(condition);
  const damage = intact ? condition.damage : null;
  const conditionUnknown = intact && !condition.damage;

  return (
    <div className="border-edge-box hover:bg-surface-base/30 border-b px-4 py-3 transition-colors last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        {/* A name too long for the row gets a line of its own. */}
        <div className="max-w-full">
          <p className="text-text-theme-primary font-normal break-words">
            {unit.name}
          </p>
          <div className="text-text-theme-muted flex items-center gap-2 text-xs">
            {unit.pilotName && (
              <span className="min-w-0 break-words">{unit.pilotName}</span>
            )}
            <span className={look.text}>
              {forceType === 'player' ? 'Player' : 'OpFor'}
            </span>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-4">
          <div className="text-text-theme-muted text-right text-xs">
            <p>
              {performance.damageDealt}{' '}
              <LogSign icon="impact" word="dmg dealt" title="Damage Dealt" />
            </p>
            <p>
              {performance.kills}{' '}
              <KindSign
                kind="destroyed"
                word={performance.kills === 1 ? 'kill' : 'kills'}
              />
            </p>
          </div>
          <span>{statusSign}</span>
        </div>
      </div>

      {conditionUnknown && (
        <p className="text-text-theme-muted mt-2 text-xs">
          Armor and structure unavailable for this unit.
        </p>
      )}

      {damage && (
        <div className="mt-2 flex gap-4">
          <ConditionBar
            icon="shield"
            label="Armor"
            remainingPercent={100 - damage.armorDamagePercent}
            barColor="bg-cyan-500"
          />
          <ConditionBar
            icon="structure"
            label="Structure"
            remainingPercent={100 - damage.structureDamagePercent}
            barColor="bg-amber-500"
          />
        </div>
      )}
    </div>
  );
}

function ConditionBar({
  icon,
  label,
  remainingPercent,
  barColor,
}: {
  readonly icon: 'shield' | 'structure';
  readonly label: string;
  readonly remainingPercent: number;
  readonly barColor: string;
}): React.ReactElement {
  return (
    <div className="flex-1">
      <div className="mb-1 flex items-center justify-between text-xs">
        <LogSign
          icon={icon}
          word={label}
          title={label}
          className="text-text-theme-muted"
        />
        <span className="text-text-theme-muted">
          {Math.round(remainingPercent)}%
        </span>
      </div>
      <div className="bg-surface-raised h-1.5 overflow-hidden rounded-full">
        <div
          className={`h-full rounded-full ${barColor} transition-all`}
          style={{ width: `${remainingPercent}%` }}
        />
      </div>
    </div>
  );
}
