import React from 'react';

import type {
  GameSide,
  IGameEvent,
  IGameSession,
  IHexTerrain,
  IMovementRangeHex,
  IUnitGameState,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';
import type {
  MapMovementKind,
  MapMovementPointLegendState,
} from '@/types/gameplay/MapMovementLegend';
import type { ITacticalMapProjectionFrame } from '@/utils/gameplay/tacticalMapProjection';

import type { GameplayLayoutControls } from './GameplayLayout.controls';
import type { IntentComposerMapProps } from './GameplayLayout.types';
import type { MapInteractionState } from './HexMapDisplay/useMapInteraction';
import type { PhysicalAttackIntent } from './PhysicalAttackPanel';

import {
  mapEquipment,
  type MapBattleSource,
} from './battleMiniatures/mapEquipment';
import { GameplayMapPanel } from './GameplayLayout.mapPanel';

export function GameplayMainContentArea({
  serverBattle,
  session,
  tokens,
  visibleEvents,
  movementEvents,
  selectedUnit,
  hexTerrain,
  tacticalProjectionFrame,
  movementRange,
  activeTargetId,
  unitWeapons,
  selectedWeaponIds,
  playerSide,
  watching,
  highlightPath,
  hoverMpCost,
  hoverUnreachable,
  mpLegend,
  onMovementModeSelect,
  onHexHover,
  intentComposer,
  onInteractionReady,
  controls,
  physicalAttackIntent,
}: {
  readonly serverBattle: MapBattleSource | undefined;
  readonly session: IGameSession;
  readonly tokens: readonly IUnitToken[];
  readonly visibleEvents: readonly IGameEvent[];
  readonly movementEvents: readonly IGameEvent[];
  readonly selectedUnit: IUnitGameState | null;
  readonly hexTerrain: readonly IHexTerrain[];
  readonly tacticalProjectionFrame: ITacticalMapProjectionFrame;
  readonly movementRange: readonly IMovementRangeHex[];
  readonly activeTargetId: string | null;
  readonly unitWeapons: Record<string, readonly IWeaponStatus[]>;
  readonly selectedWeaponIds?: readonly string[];
  readonly playerSide: GameSide;
  /** Nobody at this screen has a side in the battle. */
  readonly watching?: boolean;
  readonly highlightPath: readonly { readonly q: number; readonly r: number }[];
  readonly hoverMpCost: number | undefined;
  readonly hoverUnreachable: boolean;
  readonly mpLegend: MapMovementPointLegendState | undefined;
  readonly onMovementModeSelect: ((mode: MapMovementKind) => void) | undefined;
  readonly onHexHover:
    | ((hex: { readonly q: number; readonly r: number } | null) => void)
    | undefined;
  readonly intentComposer: IntentComposerMapProps | undefined;
  readonly onInteractionReady: (interaction: MapInteractionState) => void;
  readonly controls: GameplayLayoutControls;
  readonly physicalAttackIntent: PhysicalAttackIntent | null | undefined;
}): React.ReactElement {
  const equipment = React.useMemo(
    () => mapEquipment(session, playerSide, unitWeapons, serverBattle),
    [session, playerSide, unitWeapons, serverBattle],
  );
  return (
    <div
      className={`relative isolate flex min-w-0 flex-1 flex-shrink-0 overflow-clip ${
        session.currentState.battleMorale ? 'min-h-56' : 'min-h-[11rem]'
      }`}
      data-testid="gameplay-main-content"
    >
      <GameplayMapPanel
        viewerId={serverBattle?.viewerId}
        session={session}
        tokens={tokens}
        movementEvents={movementEvents}
        visibleEvents={visibleEvents}
        selectedUnit={selectedUnit}
        hexTerrain={hexTerrain}
        tacticalProjectionFrame={tacticalProjectionFrame}
        movementRange={movementRange}
        playerSide={playerSide}
        watching={watching}
        activeTargetId={activeTargetId}
        selectedWeaponIds={selectedWeaponIds}
        {...equipment}
        highlightPath={highlightPath}
        hoverMpCost={hoverMpCost}
        hoverUnreachable={hoverUnreachable}
        mpLegend={mpLegend}
        onMovementModeSelect={onMovementModeSelect}
        onHexHover={onHexHover}
        intentComposer={intentComposer}
        onInteractionReady={onInteractionReady}
        controls={controls}
        physicalAttackIntent={physicalAttackIntent}
      />
    </div>
  );
}
