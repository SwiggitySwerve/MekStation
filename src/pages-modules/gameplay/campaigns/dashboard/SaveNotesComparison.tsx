import React, { useId, useMemo } from 'react';

import { Button } from '@/components/ui';

import { compareNotes, splitAtDifference } from './compareNotes';

/** Longer text, or more lines, is cut, except on a wide screen. */
const LONG_TEXT = 180;
/** Shared words before a difference that stay when the notes are short. */
const LEAD = 30;

const isLong = (text: string, lines: number): boolean =>
  text.length > LONG_TEXT || text.trim().split('\n').length > lines;

/** One side of a difference, and what a short view leaves out of it. */
function sideOf(own: string, other: string) {
  const { before, changed, after } = splitAtDifference(own.trim(), other);
  // The last few shared words stay, so that the cut never hides the difference.
  const space =
    before.length > 2 * LEAD
      ? before.trimEnd().search(new RegExp(`\\s\\S[^]{0,${LEAD}}$`))
      : -1;
  const at =
    before.length <= 2 * LEAD ? 0 : space < 0 ? before.length : space + 1;
  const kept = before.slice(at);
  return {
    hidden: before.slice(0, at),
    kept,
    changed,
    after,
    long: isLong(kept + changed + after, 4),
    // Marks help only in texts that are mostly the same.
    marked:
      changed !== '' &&
      2 * (before.length + after.length) >=
        Math.max(own.trim().length, other.trim().length),
  };
}

/** One save's side of a difference, with the words marked that differ. */
function DifferentText({
  own,
  other,
  missing,
  full,
}: {
  own: string;
  other: string;
  missing: string;
  full: boolean;
}): React.ReactElement {
  if (!own.trim())
    return <dd className="text-text-theme-secondary">{missing}</dd>;
  const { hidden, kept, changed, after, long, marked } = sideOf(own, other);
  return (
    // Cut at a whole line, without dots; the button says that there is more.
    <dd
      className={`whitespace-pre-line ${long && !full ? 'max-h-[4lh] overflow-hidden min-[640px]:max-h-[3lh] min-[1200px]:max-h-none' : ''}`}
    >
      {hidden && !full && <span className="min-[1200px]:hidden">… </span>}
      {hidden && (
        <span className={full ? undefined : 'max-[1200px]:hidden'}>
          {hidden}
        </span>
      )}
      {kept}
      {marked ? (
        <mark className="decoration-accent bg-transparent text-inherit underline decoration-2 underline-offset-4">
          {changed}
        </mark>
      ) : (
        changed
      )}
      {after}
    </dd>
  );
}

/**
 * The notes of both saves in reading order. What both have is there once; a
 * difference has the browser on the left and the server on the right. One
 * button, whose state the caller owns, shows everything that is cut.
 */
export function SaveNotesComparison({
  browser,
  server,
  full,
  onToggle,
}: {
  browser: string;
  server: string;
  full: boolean;
  onToggle: () => void;
}): React.ReactElement {
  const titleId = useId();
  const passages = useMemo(
    () => compareNotes(browser, server),
    [browser, server],
  );
  const cut = passages.some((passage) =>
    passage.both !== undefined
      ? isLong(passage.both, 2)
      : [
          [passage.browser, passage.server],
          [passage.server, passage.browser],
        ].some(([own, other]) => {
          const side = sideOf(own, other);
          return side.hidden !== '' || side.long;
        }),
  );
  return (
    <section aria-labelledby={titleId}>
      <div className="flex items-center justify-between gap-4">
        <h3 id={titleId} className="font-semibold">
          Notes
        </h3>
        {cut && (
          <Button
            type="button"
            className="min-[1200px]:hidden"
            aria-expanded={full}
            onClick={onToggle}
          >
            {full ? 'Show Less' : 'Show Full Notes'}
          </Button>
        )}
      </div>
      <div className="space-y-2">
        {passages.map((passage, index) =>
          passage.both !== undefined ? (
            <dl key={index}>
              <dt className="text-text-theme-secondary">Same in Both</dt>
              <dd
                className={`whitespace-pre-line ${!full && isLong(passage.both, 2) ? 'max-h-[2lh] overflow-hidden min-[640px]:max-h-[1lh] min-[1200px]:max-h-none' : ''}`}
              >
                {passage.both.trim()}
              </dd>
            </dl>
          ) : (
            <dl
              key={index}
              className="grid grid-cols-2 gap-x-4 min-[640px]:gap-x-8"
            >
              <div className="relative min-w-0">
                <dt className="sr-only">This Browser</dt>
                <DifferentText
                  own={passage.browser}
                  other={passage.server}
                  missing={browser.trim() ? 'Not in this browser' : 'None'}
                  full={full}
                />
              </div>
              <div className="relative min-w-0">
                <dt className="sr-only">Server Save</dt>
                <DifferentText
                  own={passage.server}
                  other={passage.browser}
                  missing={server.trim() ? 'Not in the server save' : 'None'}
                  full={full}
                />
              </div>
            </dl>
          ),
        )}
        {passages.every((passage) => passage.both !== undefined) && (
          <p>Only spaces or line breaks differ.</p>
        )}
      </div>
    </section>
  );
}
