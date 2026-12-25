import type { IVictoryCondition } from '@/types/encounter';

import { battleMissionNamed } from '@/lib/quick-game/quickGameScenarios';
import { VictoryConditionType } from '@/types/encounter';

export function victoryConditionLabel({
  type,
  mission,
}: IVictoryCondition): string {
  switch (type) {
    case VictoryConditionType.Mission:
      return battleMissionNamed(mission)?.label ?? 'Mission';
    case VictoryConditionType.DestroyAll:
      return 'Destroy All Enemies';
    case VictoryConditionType.Cripple:
      return 'Cripple Enemy Force';
    case VictoryConditionType.Retreat:
      return 'Force Enemy Retreat';
    case VictoryConditionType.TurnLimit:
      return 'Turn Limit';
    case VictoryConditionType.Custom:
      return 'Custom Objective';
    default:
      return type;
  }
}
