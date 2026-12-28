import type { useSelectedPlanningWeapons } from '@/pages-modules/gameplay/games/gameSessionPage.helpers';

import {
  CombatPlanningPanel,
  type CombatPlanningPanelProps,
} from '@/components/gameplay/CombatPlanningPanel';

type SelectedPlanningWeapons = ReturnType<typeof useSelectedPlanningWeapons>;

interface GameSessionPlanningPanelProps {
  readonly showPlanningPanel: boolean;
  readonly selectedUnitId: string | null | undefined;
  readonly selectedPlanningWeapons: SelectedPlanningWeapons;
  readonly onPhysicalAttackIntentChange: NonNullable<
    CombatPlanningPanelProps['onPhysicalAttackIntentChange']
  >;
}

export function GameSessionPlanningPanel({
  onPhysicalAttackIntentChange,
  selectedPlanningWeapons,
  selectedUnitId,
  showPlanningPanel,
}: GameSessionPlanningPanelProps): React.ReactElement | null {
  if (!showPlanningPanel || !selectedUnitId) return null;

  return (
    <CombatPlanningPanel
      className="min-h-0 shrink-0 max-lg:max-h-[35vh] max-lg:overflow-y-auto"
      weapons={selectedPlanningWeapons}
      onPhysicalAttackIntentChange={onPhysicalAttackIntentChange}
    />
  );
}
