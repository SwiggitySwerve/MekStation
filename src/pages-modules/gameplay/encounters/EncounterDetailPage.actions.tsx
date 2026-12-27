import { useRouter } from 'next/router';

import { Button, Card } from '@/components/ui';

interface EncounterScenarioGeneratorSectionProps {
  onOpenGenerateModal: () => void;
}

export function EncounterScenarioGeneratorSection({
  onOpenGenerateModal,
}: EncounterScenarioGeneratorSectionProps): React.ReactElement {
  return (
    <Card className="mt-6" data-testid="scenario-generator-section">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-text-theme-primary text-lg font-semibold">
            Auto-Generate Scenario
          </h2>
          <p className="text-text-theme-muted mt-1 text-sm">
            Builds an opposing force to match yours and picks a map for it.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={onOpenGenerateModal}
          data-testid="open-generate-modal-btn"
        >
          Generate Scenario
        </Button>
      </div>
    </Card>
  );
}

interface EncounterActionsFooterProps {
  onDelete: () => void;
}

export function EncounterActionsFooter({
  onDelete,
}: EncounterActionsFooterProps): React.ReactElement {
  return (
    <div className="border-border-theme-subtle mt-6 border-t pt-6">
      <Button
        variant="danger"
        onClick={onDelete}
        data-testid="delete-encounter-btn"
      >
        Delete Encounter
      </Button>
    </div>
  );
}

interface EncounterWatchReplayButtonProps {
  /**
   * The battle to watch; undefined while the encounter has no replay, which
   * hides the button.
   */
  gameSessionId: string | undefined;
}

/** Hidden until the replay is stored. */
export function EncounterWatchReplayButton({
  gameSessionId,
}: EncounterWatchReplayButtonProps): React.ReactElement | null {
  const router = useRouter();

  if (gameSessionId === undefined) return null;

  return (
    <Button
      variant="primary"
      onClick={() =>
        void router.push('/gameplay/games/' + gameSessionId + '/replay')
      }
      data-testid="encounter-watch-replay-link"
    >
      Watch Replay
    </Button>
  );
}
