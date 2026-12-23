/**
 * Quick Game Setup Component
 * Handles unit selection and scenario configuration steps.
 */

import { useQuickGameSelector } from '@/stores/useQuickGameStore';
import { QuickGameStep } from '@/types/quickgame';

import { ScenarioConfigStep } from './QuickGameSetupScenarioConfig';
import { UnitSelectionStep } from './QuickGameSetupUnitSelection';

export function QuickGameSetup(): React.ReactElement {
  const game = useQuickGameSelector((state) => state.game);

  if (!game) {
    return (
      <div className="text-text-theme-muted py-8 text-center">
        No game in progress
      </div>
    );
  }

  switch (game.step) {
    case QuickGameStep.SelectUnits:
      return <UnitSelectionStep />;
    case QuickGameStep.ConfigureScenario:
      return <ScenarioConfigStep />;
    default:
      return <UnitSelectionStep />;
  }
}
