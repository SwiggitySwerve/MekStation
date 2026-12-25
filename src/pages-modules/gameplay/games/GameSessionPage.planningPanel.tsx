import type { useGameMovementPlanning } from '@/components/gameplay/battleMovement/useGameMovementPlanning';
import type { useSelectedPlanningWeapons } from '@/pages-modules/gameplay/games/gameSessionPage.helpers';

import {
  CombatPlanningPanel,
  type CombatPlanningPanelProps,
} from '@/components/gameplay/CombatPlanningPanel';

type GameMovementPlanning = ReturnType<typeof useGameMovementPlanning>;
type SelectedPlanningWeapons = ReturnType<typeof useSelectedPlanningWeapons>;

interface GameSessionPlanningPanelProps {
  readonly showPlanningPanel: boolean;
  readonly movement: GameMovementPlanning;
  readonly selectedUnitId: string | null | undefined;
  readonly selectedPlanningWeapons: SelectedPlanningWeapons;
  readonly onPhysicalAttackIntentChange: NonNullable<
    CombatPlanningPanelProps['onPhysicalAttackIntentChange']
  >;
}

export function GameSessionPlanningPanel({
  movement,
  onPhysicalAttackIntentChange,
  selectedPlanningWeapons,
  selectedUnitId,
  showPlanningPanel,
}: GameSessionPlanningPanelProps): React.ReactElement | null {
  // The composer or the flight orders stand in for the panel.
  if (
    !showPlanningPanel ||
    movement.composerActive ||
    movement.flying ||
    !selectedUnitId
  ) {
    return null;
  }

  return (
    <CombatPlanningPanel
      className="min-h-0 shrink-0 max-lg:max-h-[35vh] max-lg:overflow-y-auto"
      walkMP={movement.effectiveMovementMps?.walkMP ?? 0}
      runMP={movement.effectiveMovementMps?.runMP ?? 0}
      jumpMP={movement.effectiveMovementMps?.jumpMP ?? 0}
      movementHeatProfile={movement.capability?.movementHeatProfile}
      weapons={selectedPlanningWeapons}
      onPhysicalAttackIntentChange={onPhysicalAttackIntentChange}
    />
  );
}
