/**
 * Saves the events on screen as the NDJSON file the replay drop zone opens,
 * one unchanged event per line. A file that opener would reject is not saved.
 */
import { useState } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import {
  BattleAction,
  BattleRow,
} from '@/components/gameplay/compactBattle/BattleWindow';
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
      <BattleAction icon="download" label="Save Replay" onClick={save} />
      {refused && (
        <BattleRow role="alert">
          This battle could not be saved as a replay file.
        </BattleRow>
      )}
    </div>
  );
}
