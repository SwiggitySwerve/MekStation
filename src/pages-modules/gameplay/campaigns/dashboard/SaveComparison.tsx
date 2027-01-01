import React, { useState } from 'react';

import { Disclosure } from '@/components/ui';

import { SaveNotesComparison } from './SaveNotesComparison';

export type CopyKey = 'browser' | 'server';

export interface ICompareFact {
  label: string;
  browser?: string;
  server?: string;
}

const NOTHING_OPENED: { notes: string; texts: readonly string[] } = {
  notes: '',
  texts: [],
};

/**
 * The two copies side by side, then what they share. The browser owns whether
 * the comparison is open. This component owns which texts of the notes are in
 * full: closing the comparison, or a change to either note, makes all short.
 */
export function SaveComparison({
  readOnly,
  versions,
  notes,
  newer,
  facts,
  same,
}: {
  readOnly: boolean;
  versions: Record<CopyKey, React.ReactNode> | null;
  /** Only when they differ. */
  notes?: Record<CopyKey, string>;
  /** The save that changed last, when the clocks say so. */
  newer?: CopyKey;
  facts: ICompareFact[];
  same: { label: string; value: React.ReactNode }[];
}): React.ReactElement {
  const notesKey = notes ? JSON.stringify([notes.browser, notes.server]) : '';
  // With the notes they belong to, so that other notes never start in full.
  const [opened, setOpened] = useState(NOTHING_OPENED);
  const full = opened.notes === notesKey ? opened.texts : [];
  // Both copies use the same row for a fact, even when one copy lacks it.
  // Notes can be the only difference. They still need visible column headings.
  const copies = (facts.length > 0 || versions || notes) && (
    <div className="grid grid-cols-2 gap-x-4 gap-y-2 min-[640px]:gap-x-8">
      {(['browser', 'server'] as const).map((copy) => (
        <div
          key={copy}
          data-testid={`campaign-pending-write-${copy === 'browser' ? 'local' : 'server'}`}
          className="grid min-w-0 grid-rows-subgrid"
          style={{ gridRow: `1 / span ${facts.length + 1}` }}
        >
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h3 className="font-semibold">
              {copy === 'browser' ? 'This Browser' : 'Server Save'}
            </h3>
            {versions && <span>{versions[copy]}</span>}
          </div>
          {facts.length > 0 && (
            <dl
              className="grid min-w-0 grid-rows-subgrid"
              style={{ gridRow: `2 / span ${facts.length}` }}
            >
              {facts.map((fact, index) => {
                const value = fact[copy];
                if (!value) return null;
                return (
                  <div
                    key={fact.label}
                    className="min-w-0"
                    style={{ gridRow: index + 1 }}
                  >
                    <dt className="text-text-theme-secondary">{fact.label}</dt>
                    <dd>{value}</dd>
                  </div>
                );
              })}
            </dl>
          )}
        </div>
      ))}
    </div>
  );
  const details = (
    <div className="space-y-3 text-sm [overflow-wrap:anywhere] tabular-nums">
      {copies}
      {notes && (
        <SaveNotesComparison
          notes={notes}
          full={full}
          onToggle={(text) =>
            setOpened({
              notes: notesKey,
              texts: full.includes(text)
                ? full.filter((other) => other !== text)
                : [...full, text],
            })
          }
        />
      )}
      {same.length > 0 && (
        <div className="flex flex-wrap gap-x-6">
          <h3 className="font-semibold max-[640px]:w-full">
            Same in Both Saves
          </h3>
          <dl className="contents">
            {same.map(({ label, value }) => (
              <div
                key={label}
                className="flex flex-wrap gap-x-2 max-[640px]:w-full"
              >
                <dt className="text-text-theme-secondary max-[640px]:min-w-28">
                  {label}
                </dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </div>
  );
  if (readOnly) return <div className="max-w-md">{details}</div>;
  return (
    <Disclosure
      frame="line"
      // All of the line opens it; the focus ring is round the link only.
      className="col-span-full min-w-0 [&>div]:pt-3 [&>summary]:-mx-2 [&>summary]:mt-1 [&>summary]:w-fit [&>summary]:px-2 [&>summary]:focus-visible:ring-0"
      onOpenChange={(open) => {
        if (!open) setOpened(NOTHING_OPENED);
      }}
      title={
        <span className="flex flex-wrap items-center gap-x-3 font-semibold">
          {(notes || newer) && (
            <span className="text-text-theme-primary">
              {notes && <span>Notes Differ</span>}
              {notes && newer && ' · '}
              {newer === 'browser' && 'This Browser Changed Last'}
              {newer === 'server' && 'Server Save Changed Last'}
            </span>
          )}
          <span className="rounded-control ring-accent -mx-1 px-1 text-sky-400 [summary:focus-visible_&]:ring-2">
            Compare Save Details
          </span>
        </span>
      }
    >
      {details}
    </Disclosure>
  );
}
