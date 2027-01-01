import type { IMapConfiguration } from '@/types/encounter';
import type { IGeneratedScenario } from '@/types/scenario';

/**
 * Generate Scenario Modal
 * Modal dialog for generating a battle scenario with full configuration options.
 */
import { Button, Dialog } from '@/components/ui';

import { ScenarioGenerator } from './ScenarioGenerator';

// =============================================================================
// Types
// =============================================================================

export interface GenerateScenarioModalProps {
  /** Whether modal is open */
  isOpen: boolean;
  /** Called when modal is closed */
  onClose: () => void;
  /** Player force BV */
  playerBV: number;
  /** Player force unit count */
  playerUnitCount: number;
  /** Callback when scenario is generated and accepted */
  onGenerate: (scenario: IGeneratedScenario) => void;
  /** The map on the encounter now, which the scenario's map replaces. */
  storedMap?: IMapConfiguration;
}

// =============================================================================
// Component
// =============================================================================

export function GenerateScenarioModal({
  isOpen,
  onClose,
  playerBV,
  playerUnitCount,
  onGenerate,
  storedMap,
}: GenerateScenarioModalProps): React.ReactElement | null {
  const handleGenerate = (scenario: IGeneratedScenario) => {
    onGenerate(scenario);
    onClose();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title="Generate Battle Scenario"
      className="mx-4 w-full max-w-4xl"
    >
      {playerBV > 0 ? (
        <ScenarioGenerator
          playerBV={playerBV}
          playerUnitCount={playerUnitCount}
          onGenerate={handleGenerate}
          storedMap={storedMap}
        />
      ) : (
        <div className="py-8 text-center">
          <p className="text-text-theme-secondary mb-4">
            You need to select a player force before generating a scenario.
          </p>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      )}
    </Dialog>
  );
}
