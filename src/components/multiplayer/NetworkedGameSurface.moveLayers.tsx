/**
 * Map layer and status panel for hosted movement: the active mover's
 * contours, declared routes (pending until the server locks them) and the
 * client's own pending preview, plus the pre-submit forecast and the MP
 * budget and facing it was priced against.
 *
 * @spec openspec/changes/show-movement-consequences/specs/tactical-map-interface/spec.md
 */
import React from 'react';

import type {
  Facing,
  GameSide,
  IGameEvent,
  IGameState,
  IUnitToken,
} from '@/types/gameplay';

import { FACING_LABELS } from '@/components/gameplay/FacingPicker.model';
import { MovementBands } from '@/components/gameplay/turnSequence/MovementBandsLayer';
import { visibleMovementTraces } from '@/components/gameplay/turnSequence/movementTraceModel';
import { MovementTraces } from '@/components/gameplay/turnSequence/MovementTraces';

import type { NetworkedMovePreview } from './NetworkedGameSurface.movementPlan';
import type { INetworkedMovePlanner } from './NetworkedGameSurface.movePlanner';

import { NetworkedMoveForecast } from './NetworkedGameSurface.moveForecast';

export function NetworkedMoveOverlay({
  state,
  events,
  tokens,
  friendlySide,
  planner,
}: {
  readonly state: IGameState;
  readonly events: readonly IGameEvent[];
  readonly tokens: readonly IUnitToken[];
  readonly friendlySide: GameSide;
  readonly planner: INetworkedMovePlanner;
}): React.ReactElement {
  // The board and the preview receive the same marked viewer tokens.
  const route =
    planner.preview?.kind === 'accepted' ? planner.preview.path : undefined;
  return (
    <>
      <MovementBands cells={planner.bands} />
      <MovementTraces
        traces={visibleMovementTraces(
          state,
          events,
          tokens,
          friendlySide,
          route,
          planner.movementType,
        )}
      />
    </>
  );
}

export function NetworkedMovePanel({
  planner,
  compact = false,
}: {
  readonly compact?: boolean;
  readonly planner: INetworkedMovePlanner;
}): React.ReactElement | null {
  if (planner.moverId && !planner.context) {
    return (
      <p
        data-testid="networked-move-planner-unavailable"
        className="text-text-theme-secondary text-sm"
      >
        Movement range and forecast unavailable: this match did not supply
        movement data for this unit. The server still checks your move.
      </p>
    );
  }
  if (planner.preview === undefined) return null;
  return (
    <div className="flex flex-col gap-2">
      <NetworkedMoveForecast
        compact={compact}
        movementType={planner.movementType}
        preview={planner.preview}
      />
      {planner.preview?.kind === 'accepted' && (
        <NetworkedMoveBudget
          compact={compact}
          preview={planner.preview}
          facing={planner.draft?.facing}
        />
      )}
    </div>
  );
}

/**
 * The route's MP against the commit check's allowance for the drafted mode,
 * what part of it posture reserves, and the facing it was priced for. Only
 * numbers the commit check produced are shown; a missing allowance or an
 * unpriced turn is said in words.
 */
export function NetworkedMoveBudget({
  preview,
  facing,
  compact = false,
}: {
  readonly compact?: boolean;
  readonly preview: Extract<NetworkedMovePreview, { kind: 'accepted' }>;
  readonly facing: Facing | undefined;
}): React.ReactElement {
  const facingName = facing === undefined ? null : FACING_LABELS[facing];
  return (
    <section
      data-testid="networked-move-budget"
      aria-label="Move budget"
      className="text-text-theme-primary flex flex-col gap-1 text-sm"
    >
      <p
        data-testid="networked-move-budget-mp"
        className={compact && preview.budgetMp !== null ? 'sr-only' : undefined}
      >
        {preview.budgetMp === null
          ? `Uses ${preview.mpCost} MP. MP budget unavailable for this mode.`
          : `Uses ${preview.mpCost} of ${preview.budgetMp} MP.`}
      </p>
      {preview.reservedMp > 0 && (
        <p
          data-testid="networked-move-budget-reserved"
          className="text-text-theme-secondary"
        >
          Includes {preview.reservedMp} MP for{' '}
          {preview.reservedLabel || 'posture before the route'}.
        </p>
      )}
      {preview.unpricedTurn ? (
        <p
          data-testid="networked-move-budget-unpriced-turn"
          className="rounded border border-amber-700/60 bg-amber-900/20 px-2 py-1 text-amber-200"
        >
          Turn cost not priced
          {facingName ? ` for facing ${facingName}` : ''}: the range check
          accepts this route, but the turn check did not. The server decides.
          <span className="text-text-theme-secondary block">
            {preview.unpricedTurn}
          </span>
        </p>
      ) : (
        facingName && (
          <p
            data-testid="networked-move-budget-facing"
            className={compact ? 'sr-only' : 'text-text-theme-secondary'}
          >
            Ends facing {facingName}; any turn to it is in the MP above.
          </p>
        )
      )}
    </section>
  );
}
