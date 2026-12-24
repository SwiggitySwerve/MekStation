import React from 'react';

/** One count over a list, such as "3 trusted". */
export function CountChip({
  mark,
  count,
  word,
}: {
  /** A dot or icon in the colour of what is counted. */
  readonly mark: React.ReactNode;
  readonly count: number;
  readonly word: string;
}): React.ReactElement {
  return (
    <div className="bg-surface-base/30 border-border-theme-subtle flex items-center gap-2 rounded-lg border px-4 py-2">
      {mark}
      <span className="text-text-theme-secondary text-sm">
        <span className="text-text-theme-primary font-medium">{count}</span>{' '}
        {word}
      </span>
    </div>
  );
}
