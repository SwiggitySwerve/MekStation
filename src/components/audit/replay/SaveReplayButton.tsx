/**
 * Saves the events on screen as the NDJSON file the replay drop zone opens,
 * one unchanged event per line. A file that opener would reject is not saved.
 */
import { useState } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import { Button } from '@/components/ui/Button';
import { downloadTextFile } from '@/utils/downloadTextFile';

import { parseNdjsonEvents } from './JsonlFileLoader';

export function SaveReplayButton({
  gameId,
  events,
}: {
  readonly gameId: string;
  readonly events: readonly IGameEvent[];
}): React.ReactElement {
  const [refused, setRefused] = useState(false);
  const save = (): void => {
    const content = events.map((event) => JSON.stringify(event)).join('\n');
    const readable = parseNdjsonEvents(content).ok;
    setRefused(!readable);
    if (readable) {
      downloadTextFile({
        content,
        filename: `${gameId}.jsonl`,
        mimeType: 'application/x-ndjson',
      });
    }
  };
  return (
    <div className="flex flex-col items-center gap-1">
      <Button variant="secondary" onClick={save}>
        Save Replay
      </Button>
      {refused && (
        <p role="alert" className="text-sm text-amber-400">
          This battle could not be saved as a replay file.
        </p>
      )}
    </div>
  );
}
