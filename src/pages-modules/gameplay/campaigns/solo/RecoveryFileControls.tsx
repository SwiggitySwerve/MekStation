/** Saving the owner's recovery file, and opening it to sign in again. */
import { useRef, useState, type ChangeEvent, type ReactElement } from 'react';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Button, Notice } from '@/components/ui';
import { readTextFile } from '@/utils/readTextFile';

import { parseRecoveryFile, saveRecoveryFile } from './recoveryFile';
import { signInToSolo, SoloRequestError } from './soloClient';

const NO_REPLY = 'No reply from the campaign server. Try again.';

export function RecoveryFilePanel({
  campaignId,
  name,
}: {
  readonly campaignId: string;
  readonly name: string;
}): ReactElement {
  const [error, setError] = useState('');
  const save = () => {
    setError('');
    saveRecoveryFile(campaignId, name).catch((reason: unknown) =>
      setError(reason instanceof SoloRequestError ? reason.message : NO_REPLY),
    );
  };
  return (
    <CampaignPanel
      title="Recovery File"
      note="Opens this campaign again if this browser loses its data. Whoever has the file can play as you, so keep it private."
    >
      <div className="space-y-3">
        <Button variant="secondary" onClick={save}>
          Save Recovery File
        </Button>
        <Notice>{error}</Notice>
      </div>
    </CampaignPanel>
  );
}

/** Shown to a browser the server does not know as the owner. */
export function OpenRecoveryFile({
  campaignId,
  onSignedIn,
}: {
  readonly campaignId: string;
  readonly onSignedIn: () => void;
}): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  /** Signs in with the chosen file, or returns why it could not. */
  const signIn = async (chosen: File): Promise<string> => {
    const text = await readTextFile(chosen).catch(() => '');
    const file = parseRecoveryFile(text);
    if (!file) return 'This is not a recovery file.';
    if (file.campaignId !== campaignId)
      return `This recovery file is for another campaign, "${file.campaignName}".`;
    try {
      await signInToSolo(campaignId, file.signIn);
      return '';
    } catch (reason) {
      if (!(reason instanceof SoloRequestError)) return NO_REPLY;
      return reason.code === 'OWNER_REQUIRED'
        ? 'This recovery file does not open the campaign on this computer. A campaign brought here with Import Data needs a file saved here.'
        : reason.message;
    }
  };
  const open = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const chosen = event.target.files?.[0];
    // Cleared so that choosing the same file again is still a change.
    event.target.value = '';
    if (!chosen) return;
    setBusy(true);
    const problem = await signIn(chosen);
    setError(problem);
    setBusy(false);
    if (!problem) onSignedIn();
  };

  return (
    <div className="space-y-3">
      <p className="text-text-theme-secondary text-sm">
        Is this your campaign? Open the recovery file that was saved when you
        created it.
      </p>
      <Button disabled={busy} onClick={() => input.current?.click()}>
        Open Recovery File
      </Button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        className="hidden"
        data-testid="recovery-file-input"
        onChange={(event) => void open(event)}
      />
      <Notice>{error}</Notice>
    </div>
  );
}
