/** Saving the campaign's options to a file, and loading such a file. */
import React, { useRef, useState } from 'react';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { Button, Notice } from '@/components/ui';
import { exportPreset } from '@/lib/campaign/presetService';
import { loadCampaignPresetFile } from '@/stores/campaign/campaignPresetFile';
import { useCampaignStore as getCampaignStore } from '@/stores/campaign/useCampaignStore';
import { downloadTextFile } from '@/utils/downloadTextFile';

/** jsdom and older browsers have no `File.text()`. */
function readText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}

export function CampaignPresetFileControls(): React.ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<{
    failed: boolean;
    message: string;
  } | null>(null);

  const save = (): void => {
    const { campaign } = getCampaignStore().getState();
    if (!campaign) return;
    downloadTextFile({
      content: exportPreset(campaign.options),
      filename: 'campaign-preset.json',
      mimeType: 'application/json',
    });
  };

  const load = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> => {
    const file = event.target.files?.[0];
    // Cleared so that choosing the same file again is still a change.
    event.target.value = '';
    if (!file) return;
    try {
      const outcome = loadCampaignPresetFile(await readText(file));
      setResult({
        failed: !outcome.applied,
        message: outcome.applied
          ? 'Preset loaded.'
          : (outcome.reason ?? 'The preset was not loaded.'),
      });
    } catch {
      setResult({ failed: true, message: 'The file could not be read.' });
    }
  };

  return (
    <CampaignPanel
      title="Presets"
      note="Save these options to a file, or load a saved set."
      className="mt-4 max-w-3xl"
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" onClick={save}>
          Save Preset To File
        </Button>
        <Button
          type="button"
          variant="secondary"
          onClick={() => input.current?.click()}
        >
          Load Preset From File
        </Button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          className="hidden"
          data-testid="preset-file-input"
          onChange={load}
        />
        {result && (
          <Notice tone={result.failed ? 'error' : 'success'} className="w-full">
            {result.message}
          </Notice>
        )}
      </div>
    </CampaignPanel>
  );
}
