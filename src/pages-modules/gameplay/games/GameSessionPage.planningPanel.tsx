import {
  CombatPlanningPanel,
  type CombatPlanningPanelProps,
} from '@/components/gameplay/CombatPlanningPanel';

interface GameSessionPlanningPanelProps {
  readonly showPlanningPanel: boolean;
  readonly selectedUnitId: string | null | undefined;
  readonly onPhysicalAttackIntentChange: NonNullable<
    CombatPlanningPanelProps['onPhysicalAttackIntentChange']
  >;
}

export function GameSessionPlanningPanel({
  onPhysicalAttackIntentChange,
  selectedUnitId,
  showPlanningPanel,
}: GameSessionPlanningPanelProps): React.ReactElement | null {
  if (!showPlanningPanel || !selectedUnitId) return null;

  return (
    <CombatPlanningPanel
      className="min-h-0 shrink-0"
      onPhysicalAttackIntentChange={onPhysicalAttackIntentChange}
    />
  );
}
