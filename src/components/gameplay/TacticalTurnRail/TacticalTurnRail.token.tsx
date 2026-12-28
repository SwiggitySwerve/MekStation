import React from 'react';

import type { GamePhase } from '@/types/gameplay/GameSessionCoreTypes';
/**
 * RailToken — one selectable cell in the battle header's compact unit grid.
 *
 * A cell shows the unit's short unique name and marks inspectable wrecks.
 * Filled cells can still act, hollow checked cells have acted and dashed
 * cells cannot act. The accessible name and tooltip include the status.
 * Active (inset force ring, live dot, `aria-current`), selected (amber
 * outline, `aria-pressed`) and keyboard focus (strong outline) stay distinct.
 */

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

import type {
  IRailUnit,
  TacticalTurnRailProps,
  UnitRailStatus,
} from './TacticalTurnRail.types';

import { useBattleSurface } from '../compactBattle/BattleSurface';
import { RecordMark } from '../compactBattle/RecordButton';
import { splitShortLabel } from './TacticalTurnRail.labels';
import { railStatusLabel } from './TacticalTurnRail.status';
import {
  FORCE_ACTIVE_CLASS,
  FORCE_DOT_CLASS,
  FORCE_FILL_CLASS,
  FORCE_RULE_CLASS,
  STATUS_AVAILABILITY,
  STATUS_CELL_CLASS,
  type ForceTone,
} from './TacticalTurnRail.tokens';

const UNAVAILABLE_ICON: Partial<Record<UnitRailStatus, AppIconName>> = {
  destroyed: 'close',
  withdrawn: 'arrow-right',
  captured: 'prisoner',
  skipped: 'remove',
};

const GLYPH_CLASS = '!h-2 !w-2';

interface RailTokenProps {
  readonly unit: IRailUnit;
  readonly tone: ForceTone;
  readonly isSelected: boolean;
  readonly onClick?: (unitId: string) => void;
  readonly shellMode: TacticalTurnRailProps['shellMode'];
  /** Phase the unit's status was derived for; names a finished activation. */
  readonly phase: GamePhase;
}

function StatusMark({
  unit,
  tone,
  pulse,
}: {
  readonly unit: IRailUnit;
  readonly tone: ForceTone;
  readonly pulse: boolean;
}): React.ReactElement | null {
  const testId = `rail-unit-${unit.id}`;
  const icon = UNAVAILABLE_ICON[unit.status];
  let mark: React.ReactNode = null;
  if (unit.status === 'active') {
    mark = (
      <span
        className={`h-1.5 w-1.5 rounded-full ${FORCE_DOT_CLASS[tone]} ${
          pulse ? 'motion-safe:animate-pulse' : ''
        }`}
        data-testid={`${testId}-live`}
      />
    );
  } else if (unit.status === 'completed') {
    mark = (
      <span
        className="rounded-tag flex h-2.5 w-2.5 items-center justify-center border border-current"
        data-testid={`${testId}-check`}
      >
        <AppIcon name="check" className={GLYPH_CLASS} />
      </span>
    );
  } else if (icon) {
    mark = <AppIcon name={icon} className={GLYPH_CLASS} />;
  } else {
    return null;
  }
  return (
    <span
      className="flex h-2.5 w-2.5 flex-shrink-0 items-center justify-center"
      aria-hidden="true"
    >
      {mark}
    </span>
  );
}

export function RailToken({
  unit,
  tone,
  isSelected,
  onClick,
  shellMode,
  phase,
}: RailTokenProps): React.ReactElement {
  const statusLabel = railStatusLabel(unit, phase);
  const availability = STATUS_AVAILABILITY[unit.status];
  const isInteractive = !!onClick;
  const battle = useBattleSurface();
  const record = !!battle?.finished && isInteractive;
  const isActive = unit.status === 'active';
  const owesTurn = isActive || unit.status === 'upcoming';
  const shortName = unit.shortName ?? unit.name;
  const label = splitShortLabel(shortName);
  // Announce the same distinguishing number seen on a duplicate token.
  const identity =
    label.suffix && shortName !== unit.name
      ? `${shortName}, ${unit.name}`
      : unit.name;
  const player = unit.playedBy ? ', played by the computer' : '';
  const accessibleName = `${identity}${player} — ${statusLabel}`;
  const wreck = isInteractive && unit.status === 'destroyed';
  const strike =
    !isInteractive && unit.status === 'destroyed' ? 'line-through' : '';

  // Keep catalog slugs out of visible names (DC-07).
  const shortLabel = (
    <span
      className="flex min-w-0 flex-1"
      data-testid={`rail-unit-${unit.id}-label`}
      aria-hidden="true"
    >
      <span
        className={`min-w-0 truncate ${strike}`}
        data-testid={`rail-unit-${unit.id}-label-stem`}
      >
        {label.stem}
      </span>
      {/* Ordinals tell duplicates apart, so only the stem may shrink. */}
      {label.suffix && (
        <span
          className={`flex-shrink-0 whitespace-pre ${strike}`}
          data-testid={`rail-unit-${unit.id}-label-suffix`}
        >
          {' '}
          {label.suffix}
        </span>
      )}
    </span>
  );

  return (
    <button
      type="button"
      disabled={!isInteractive}
      onClick={() => onClick?.(unit.id)}
      className={
        battle
          ? 'relative flex w-full min-w-0 items-center text-left'
          : [
              // Override the unlayered button styles. Animating all properties
              // would briefly clip the focus outline while scrolling to a unit.
              'relative flex h-6 w-full min-w-0 items-center gap-1 border border-l-2 !rounded-tag !px-1 !py-0 text-left !text-xs !leading-none transition-[background-color,border-color,color]! pointer-coarse:h-11',
              FORCE_RULE_CLASS[tone],
              availability === 'available'
                ? (isActive ? FORCE_ACTIVE_CLASS : FORCE_FILL_CLASS)[tone]
                : '',
              STATUS_CELL_CLASS[unit.status],
              isSelected
                ? 'outline outline-2 outline-offset-1 outline-tactical-primary'
                : '',
              'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-tactical-text-strong',
              isInteractive
                ? 'cursor-pointer hover:brightness-125'
                : 'cursor-default',
            ]
              .filter(Boolean)
              .join(' ')
      }
      data-testid={`rail-unit-${unit.id}`}
      data-status={unit.status}
      data-availability={availability}
      data-side={unit.side ?? 'unassigned'}
      data-force-tone={tone}
      aria-label={accessibleName}
      title={accessibleName}
      aria-current={isActive ? 'true' : undefined}
      aria-pressed={isSelected ? 'true' : 'false'}
    >
      {record && (
        <span aria-hidden="true">
          <RecordMark />
        </span>
      )}
      {!wreck && !(record && unit.status === 'completed') && (
        <StatusMark
          unit={unit}
          tone={tone}
          pulse={isActive && shellMode === 'combat'}
        />
      )}
      {wreck ? (
        <span
          className="flex min-w-0 flex-1 flex-col gap-0.5"
          data-testid={`rail-unit-${unit.id}-wreck`}
        >
          {shortLabel}
          <span
            aria-hidden="true"
            className="bg-tactical-danger/15 text-tactical-danger rounded-tag self-start px-2 text-xs font-semibold"
          >
            Wreck
          </span>
        </span>
      ) : (
        shortLabel
      )}
      {unit.playedBy && (
        <span className="flex-shrink-0" aria-hidden="true">
          (AI)
        </span>
      )}
      {unit.prone && owesTurn && (
        <span
          className="flex-shrink-0 opacity-90"
          data-testid={`rail-unit-${unit.id}-prone`}
          aria-hidden="true"
        >
          <AppIcon name="arrow-down" className={GLYPH_CLASS} />
        </span>
      )}
      <span className="sr-only">{statusLabel}</span>
    </button>
  );
}
