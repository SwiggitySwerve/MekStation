/**
 * TacticalUnitInspector - right-tray unit inspector for the Tactical Command Shell.
 *
 * Renders the correct projection tier for the inspected (or selected) unit:
 *
 * - `friendly` - full exact state.
 * - `target` - partial state for a visible opponent.
 * - `redacted` - generic "Unknown Contact" placeholder.
 *
 * The projection itself is derived by `useUnitInspectorProjection`; this
 * component only selects the appropriate view.
 */

import React from 'react';

import type { GameSide } from '@/types/gameplay';
import type { IGameSession } from '@/types/gameplay';
import type {
  OpponentIntelTier,
  PlayerId,
} from '@/types/gameplay/TacticalShellInterfaces';

import {
  useUnitInspectorProjection,
  type IInspectorSupplementalData,
  type UseUnitInspectorProjectionOptions,
} from '@/hooks/gameplay/useUnitInspectorProjection';
import { holdStatusLines } from '@/utils/gameplay/battlearmor/swarm';
import { passengerStatusLines } from '@/utils/gameplay/transport/passengers';

import { FoggedContactPanel } from '../FoggedContactPanel';
import { ShockSigns } from '../ShockSigns';
import { smallUnitKind, SmallUnitStatus } from '../SmallUnitStatus';
import { FriendlyView } from './TacticalUnitInspectorFriendlyView';
import { RedactedView, TargetView } from './TacticalUnitInspectorTargetViews';

export interface TacticalUnitInspectorProps {
  /**
   * The unit to inspect. When null the component renders an empty
   * "no unit selected" placeholder.
   *
   * NEVER bind to `activeUnit` - Wave 7.0 Gate 4.
   */
  readonly inspectedUnitId: string | null;
  /** Current game session. */
  readonly session: IGameSession;
  /** Local viewer's player id. */
  readonly viewerPlayerId: PlayerId;
  /** The game side the viewer controls; null for a watcher. */
  readonly viewerSide: GameSide | null;
  /**
   * Per-opponent intel tier map of the viewer.
   * An empty map means no per-opponent redaction policy has been set
   * (single-player default: every opponent defaults to 'rough').
   */
  readonly opponentVisibilityScopes: Readonly<
    Record<PlayerId, OpponentIntelTier>
  >;
  /** Optional supplemental display data (pilot names, weapons, armor max). */
  readonly supplemental?: IInspectorSupplementalData;
  /**
   * Set when fog hides the inspected unit from the viewer right now; `null`
   * when it does not. Required, so a new mount must decide.
   */
  readonly fogContact: UseUnitInspectorProjectionOptions['fogContact'];
  /** Optional extra CSS classes for the root container. */
  readonly className?: string;
}

export function TacticalUnitInspector({
  inspectedUnitId,
  session,
  viewerPlayerId,
  viewerSide,
  opponentVisibilityScopes,
  supplemental,
  fogContact,
  className = '',
}: TacticalUnitInspectorProps): React.ReactElement {
  const projection = useUnitInspectorProjection({
    unitId: inspectedUnitId,
    session,
    viewerPlayerId,
    viewerSide,
    opponentVisibilityScopes,
    supplemental,
    fogContact,
  });

  if (!projection) {
    return (
      <div
        className={`text-text-theme-secondary flex items-center justify-center p-6 text-xs ${className}`}
        data-testid="inspector-empty"
      >
        Select a unit to inspect
      </div>
    );
  }

  // Only a view that already shows exact state may show the troopers.
  const state = session.currentState.units[projection.unitId];
  const smallUnit = smallUnitKind(state) && (
    <SmallUnitStatus
      state={state}
      maxArmor={supplemental?.maxArmor?.[projection.unitId]}
      armorPerTrooper={
        session.units.find((unit) => unit.id === projection.unitId)
          ?.battleArmorInit?.armorPointsPerTrooper
      }
    />
  );

  // A rider shares its host's hex, so fog hides both or neither. A viewer the
  // intel policy tells no opponent names is told only of its own units.
  const told =
    projection.kind === 'target'
      ? session.units.filter(
          (unit) => unit.side === viewerSide || projection.name !== null,
        )
      : [];
  const statusLines =
    state && projection.kind === 'target'
      ? [
          ...holdStatusLines(state, told),
          ...passengerStatusLines(session.currentState, state.id, told),
        ]
      : [];

  // The log of an open battle tells everyone what a taser did. In a hidden one
  // these signs are for exact intel only.
  const shockSigns = projection.kind === 'target' &&
    (projection.isExact ||
      (projection.name !== null && !session.config.fogOfWar)) && (
      <ShockSigns unit={state} />
    );

  return (
    <div
      className={`bg-surface-base h-full overflow-y-auto ${className}`}
      data-testid="tactical-unit-inspector"
    >
      {projection.kind === 'friendly' && (
        <FriendlyView projection={projection} smallUnit={smallUnit} />
      )}
      {projection.kind === 'target' && (
        <TargetView
          projection={projection}
          smallUnit={smallUnit}
          statusLines={statusLines}
          shockSigns={shockSigns}
        />
      )}
      {projection.kind === 'redacted' && <RedactedView />}
      {projection.kind === 'lastKnown' && (
        <FoggedContactPanel
          name={projection.name}
          designation={projection.chassis}
          contact={projection}
        />
      )}
    </div>
  );
}
