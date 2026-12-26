/**
 * The question before a reset: every setting it changes, from what to what.
 * Several can be unticked one by one; only the ticked ones are reset.
 */
import React, { useState } from 'react';

import { Checkbox, ConfirmDialog } from '@/components/ui';

export interface IResetLine {
  readonly id: string;
  readonly label: string;
  readonly from: string;
  readonly to: string;
}

export interface IResetQuestion {
  readonly title: string;
  readonly lines: readonly IResetLine[];
}

const change = ({ from, to }: IResetLine): string => `${from} → ${to}`;

export function ResetOptionsDialog({
  title,
  lines,
  onCancel,
  onReset,
}: IResetQuestion & {
  readonly onCancel: () => void;
  readonly onReset: (ids: readonly string[]) => void;
}): React.ReactElement {
  const [kept, setKept] = useState<ReadonlySet<string>>(new Set());
  const ids = lines.map(({ id }) => id).filter((id) => !kept.has(id));
  const keep = (id: string, reset: boolean): void =>
    setKept((before) => {
      const next = new Set(before);
      if (reset) next.delete(id);
      else next.add(id);
      return next;
    });
  return (
    <ConfirmDialog
      isOpen
      title={title}
      confirmLabel={`Reset ${ids.length} ${ids.length === 1 ? 'Setting' : 'Settings'}`}
      confirmTestId="confirm-reset-btn"
      confirmDisabled={ids.length === 0}
      onCancel={onCancel}
      onConfirm={() => onReset(ids)}
    >
      {lines.length === 1 ? (
        <p className="text-text-theme-primary">
          {lines[0].label}: {change(lines[0])}
        </p>
      ) : (
        <ul className="max-h-[50vh] overflow-y-auto">
          {lines.map((line) => (
            <li key={line.id}>
              <Checkbox
                checked={!kept.has(line.id)}
                onChange={(reset) => keep(line.id, reset)}
                label={
                  <span className="flex min-w-0 flex-1 flex-wrap justify-between gap-x-3 py-0.5">
                    <span>{line.label}</span>
                    <span className="text-text-theme-secondary">
                      {change(line)}
                    </span>
                  </span>
                }
              />
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2">This cannot be undone.</p>
    </ConfirmDialog>
  );
}
