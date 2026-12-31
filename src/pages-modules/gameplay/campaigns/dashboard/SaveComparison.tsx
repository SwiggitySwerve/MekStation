import React, { useId, useState } from 'react';

import { Button, Disclosure } from '@/components/ui';

/** Notes longer than this are cut, except on a wide screen. */
const LONG_NOTES = 180;

type CopyKey = 'browser' | 'server';

export interface ICompareFact {
  label: string;
  browser?: string;
  server?: string;
}

/** The cut is at a whole line, without dots; the button says there is more. */
function CopyNotes({
  text,
  copyId,
  full,
  onToggle,
}: {
  text: string;
  copyId: string;
  full: boolean;
  onToggle: () => void;
}): React.ReactElement {
  const long = text.length > LONG_NOTES;
  return (
    <>
      <dd
        className={
          long && !full
            ? 'max-h-[6lh] overflow-hidden min-[640px]:max-h-[3lh] min-[1200px]:max-h-none'
            : undefined
        }
      >
        {text}
      </dd>
      {long && (
        <dd className="mt-1 min-[1200px]:hidden">
          <Button
            type="button"
            aria-expanded={full}
            aria-describedby={copyId}
            onClick={onToggle}
          >
            {full ? 'Show Less' : 'Show Full Notes'}
          </Button>
        </dd>
      )}
    </>
  );
}

/**
 * The two copies side by side, then what they share. The browser owns whether
 * the comparison is open. This component owns which notes are shown in full:
 * closing the comparison, or a change to those notes, makes them short again.
 */
export function SaveComparison({
  readOnly,
  versions,
  notesDiffer,
  facts,
  same,
}: {
  readOnly: boolean;
  versions: Record<CopyKey, React.ReactNode> | null;
  notesDiffer: boolean;
  facts: ICompareFact[];
  same: { label: string; value: React.ReactNode }[];
}): React.ReactElement {
  const id = useId();
  // The text that was opened, not a flag, so other notes never start open.
  const [fullNotes, setFullNotes] = useState<Partial<Record<CopyKey, string>>>(
    {},
  );
  // Both copies use the same row for a fact, even when one copy lacks it.
  const copies = (facts.length > 0 || versions) && (
    <div className="grid grid-cols-2 gap-x-4 gap-y-2 min-[640px]:gap-x-8">
      {(['browser', 'server'] as const).map((copy) => (
        <div
          key={copy}
          data-testid={`campaign-pending-write-${copy === 'browser' ? 'local' : 'server'}`}
          className="grid min-w-0 grid-rows-subgrid"
          style={{ gridRow: `1 / span ${facts.length + 1}` }}
        >
          <div className="flex flex-wrap items-baseline gap-x-3">
            <h3 id={`${id}-${copy}`} className="font-semibold">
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
                    {fact.label === 'Notes' ? (
                      <CopyNotes
                        text={value}
                        copyId={`${id}-${copy}`}
                        full={fullNotes[copy] === value}
                        onToggle={() =>
                          setFullNotes((open) => ({
                            ...open,
                            [copy]: open[copy] === value ? undefined : value,
                          }))
                        }
                      />
                    ) : (
                      <dd>{value}</dd>
                    )}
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
      {same.length > 0 && (
        <div>
          <h3 className="font-semibold">Same in Both Saves</h3>
          <dl className="flex flex-wrap gap-x-6">
            {same.map(({ label, value }) => (
              <div key={label} className="flex flex-wrap gap-x-2">
                <dt className="text-text-theme-secondary">{label}</dt>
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
      // The focus ring gets room on every side; the text stays on the page edge.
      className="col-span-full min-w-0 [&>div]:pt-3 [&>summary]:-mx-2 [&>summary]:mt-1 [&>summary]:w-fit [&>summary]:px-2"
      onOpenChange={(open) => {
        if (!open) setFullNotes({});
      }}
      title={
        <span className="flex flex-wrap items-center gap-x-3 font-semibold">
          {notesDiffer && (
            <span className="text-text-theme-primary">Notes Differ</span>
          )}
          <span>Compare Save Details</span>
        </span>
      }
    >
      {details}
    </Disclosure>
  );
}
