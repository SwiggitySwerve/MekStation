import { useRouter } from 'next/router';
import { useEffect, useId, useRef } from 'react';

import type { changedScenarioInputs } from '@/services/encounter/generatedOpponentTarget';

import { Button, Card, Notice } from '@/components/ui';

const changedTitles = {
  map: 'Map changed',
  opponent: 'Opponent changed',
  both: 'Map and opponent changed',
  encounter: 'Encounter changed',
};

interface EncounterScenarioGeneratorSectionProps {
  onOpenGenerateModal: () => void;
  isSaving: boolean;
  stalePreview?: ReturnType<typeof changedScenarioInputs>;
}

export function EncounterScenarioGeneratorSection({
  onOpenGenerateModal,
  isSaving,
  stalePreview,
}: EncounterScenarioGeneratorSectionProps): React.ReactElement {
  const reasonId = useId();
  const retry = useRef<HTMLButtonElement>(null);
  const wasSaving = useRef(isSaving);
  useEffect(() => {
    // The dialog cannot return focus while the opener is disabled. Respect
    // any other control the player chose while the request was pending.
    const finished = wasSaving.current && !isSaving;
    wasSaving.current = isSaving;
    if (
      (finished || stalePreview) &&
      document.activeElement === document.body
    ) {
      retry.current?.focus();
    }
  }, [isSaving, stalePreview]);
  const generate = (
    <Button
      variant="secondary"
      ref={retry}
      disabled={isSaving}
      aria-describedby={stalePreview ? reasonId : undefined}
      className={stalePreview ? 'scroll-my-32 max-sm:w-full' : undefined}
      onClick={onOpenGenerateModal}
      data-testid="open-generate-modal-btn"
    >
      {isSaving ? 'Saving scenario…' : 'Generate Scenario'}
    </Button>
  );
  if (stalePreview) {
    return (
      <Notice
        tone="warning"
        className="mt-6"
        data-testid="scenario-generator-section"
        action={generate}
      >
        <span id={reasonId}>
          <strong className="block text-amber-400">
            {changedTitles[stalePreview]}
          </strong>
          Your scenario preview is out of date.
        </span>
      </Notice>
    );
  }
  return (
    <Card className="mt-6" data-testid="scenario-generator-section">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-text-theme-primary text-card">
            Auto-Generate Scenario
          </h2>
          <p className="text-text-theme-muted mt-1 text-sm">
            Builds an opposing force to match yours and picks a map for it.
          </p>
        </div>
        {generate}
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
    <div className="border-edge-box mt-6 border-t pt-6">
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
