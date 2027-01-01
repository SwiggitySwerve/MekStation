/** Puts every mark on the clipboard, or shows the lines to copy by hand. */
import React, { useState } from 'react';

import { Button, Textarea } from '@/components/ui';
import { type IMapMark } from '@/lib/sandbox/mapMarks';

export function CopyMarks({
  marks,
}: {
  readonly marks: readonly IMapMark[];
}): React.ReactElement {
  const [done, setDone] = useState<{ text: string; byHand: boolean }>();
  const text = marks
    .map(({ recipe, mark, note }) => `${recipe}\t${mark}\t${note ?? ''}`)
    .join('\n');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone({ text, byHand: false });
    } catch {
      setDone({ text, byHand: true });
    }
  };
  const copied = done?.text === text && !done.byHand;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button type="button" variant="secondary" onClick={() => void copy()}>
        Copy All Marks
      </Button>
      <span role="status" className="text-text-theme-secondary text-sm">
        {copied ? 'Copied' : ''}
      </span>
      {done?.byHand && (
        <div className="w-full">
          <Textarea
            label="All Marks"
            description="Copying is not allowed here. Select the lines and copy them by hand."
            readOnly
            rows={4}
            className="break-all"
            value={text}
            onFocus={(event) => event.target.select()}
          />
        </div>
      )}
    </div>
  );
}
