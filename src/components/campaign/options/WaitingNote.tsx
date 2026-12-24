/** What a run of options waits for, said once, with a way to each option. */
import React from 'react';

import { Button } from '@/components/ui';

export interface WaitingNoteProps {
  readonly id: string;
  readonly text: string;
  /** The options to set first that are in another section. */
  readonly elsewhere: readonly {
    readonly id: string;
    readonly label: string;
  }[];
  readonly onGo: (optionId: string) => void;
}

export function WaitingNote({
  id,
  text,
  elsewhere,
  onGo,
}: WaitingNoteProps): React.ReactElement {
  return (
    <div className="flex flex-wrap items-center gap-2 py-2">
      <p id={id} className="text-text-theme-primary text-sm">
        {text}
      </p>
      {elsewhere.map((option) => (
        <Button
          key={option.id}
          variant="ghost"
          size="sm"
          onClick={() => onGo(option.id)}
        >
          Go To {option.label}
        </Button>
      ))}
    </div>
  );
}
