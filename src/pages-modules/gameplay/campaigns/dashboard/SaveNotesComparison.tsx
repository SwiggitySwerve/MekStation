import React, { useId, useMemo } from 'react';

import { Button } from '@/components/ui';

import { compareNotes, splitAtDifference } from './compareNotes';

/** Longer text, or more lines, is cut, except on a wide screen. */
const LONG_TEXT = 180;
/** About this much of a cut text stays. */
const SHORT_TEXT = 90;
/** Shared words before a difference that stay when the notes are short. */
const LEAD = 30;

/** A text and the parts of it that a short view leaves out. */
interface INoteView {
  /** Shared words left out at the start. */
  hidden: string;
  kept: string;
  changed: string;
  after: string;
  /** How much of `changed` and `after` a short view shows; all if undefined. */
  shown?: number;
  marked: boolean;
}

/** Where a cut text ends: after a whole word, without its full stop or comma. */
function shortEnd(text: string, limit: number, lines: number): number {
  const start = text
    .split('\n')
    .slice(0, lines)
    .join('\n')
    .slice(0, limit + 1);
  const word =
    start.length > limit ? start.replace(/\s\S*$/, '').slice(0, limit) : start;
  // Half of an emoji cannot stand at the end either.
  return word.replace(/[\s.,;:!?\uD800-\uDBFF]+$/, '').length || word.length;
}

/** What is shown of `text`, from the end of the shared words before it. */
function viewOf(
  { before, changed, after }: ReturnType<typeof splitAtDifference>,
  lines: number,
  marked: boolean,
): INoteView {
  // The last few shared words stay, so that the cut never hides the difference.
  const space =
    before.length > 2 * LEAD
      ? before.trimEnd().search(new RegExp(`\\s\\S[^]{0,${LEAD}}$`))
      : -1;
  const at =
    before.length <= 2 * LEAD ? 0 : space < 0 ? before.length : space + 1;
  const kept = before.slice(at);
  const rest = changed + after;
  const long =
    (kept + rest).length > LONG_TEXT || rest.split('\n').length > lines;
  return {
    hidden: before.slice(0, at),
    kept,
    changed,
    after,
    shown: long ? shortEnd(rest, SHORT_TEXT - kept.length, lines) : undefined,
    marked,
  };
}

function differenceView(own: string, other: string): INoteView {
  const text = own.trim();
  const parts = splitAtDifference(text, other);
  // Marks help only in texts that are mostly the same.
  const shared = parts.before.length + parts.after.length;
  const marked =
    parts.changed !== '' &&
    2 * shared >= Math.max(text.length, other.trim().length);
  return viewOf(parts, 4, marked);
}

/** Stands for text that is left out. It is no part of the notes themselves. */
const Ellipsis = ({ start = false }: { start?: boolean }) => (
  <span
    className={`min-[1200px]:hidden ${start ? "after:content-['…_']" : "after:content-['…']"}`}
  />
);

/** Words that the other save does not have here, underlined if that helps. */
const Change = ({ marked, text }: { marked: boolean; text: string }) =>
  marked && text ? (
    <mark className="decoration-accent bg-transparent text-inherit underline decoration-2 underline-offset-4">
      {text}
    </mark>
  ) : (
    text
  );

/** One text of the notes, with the button for its own hidden part under it. */
function NoteText({
  view,
  source,
  full,
  onToggle,
}: {
  view: INoteView;
  /** The save, or both, for a button's name. */
  source: string;
  full: boolean;
  onToggle: () => void;
}): React.ReactElement {
  const id = useId();
  const { hidden, kept, changed, after, shown, marked } = view;
  const cut = hidden !== '' || shown !== undefined;
  const end = full || shown === undefined ? Infinity : shown;
  const afterEnd = Math.max(end - changed.length, 0);
  return (
    <>
      <p id={id} className="whitespace-pre-line">
        {hidden && !full && <Ellipsis start />}
        {hidden && (
          <span className={full ? undefined : 'max-[1200px]:hidden'}>
            {hidden}
          </span>
        )}
        {kept}
        <Change marked={marked} text={changed.slice(0, end)} />
        {after.slice(0, afterEnd)}
        {end !== Infinity && (
          <>
            <Ellipsis />
            <span className="max-[1200px]:hidden">
              <Change marked={marked} text={changed.slice(end)} />
              {after.slice(afterEnd)}
            </span>
          </>
        )}
      </p>
      {cut && (
        <Button
          type="button"
          className="mt-2 min-[1200px]:hidden"
          aria-label={`${full ? 'Show Less' : 'Show Full Notes'}, ${source}`}
          aria-controls={id}
          aria-expanded={full}
          onClick={onToggle}
        >
          {full ? 'Show Less' : 'Show Full Notes'}
        </Button>
      )}
    </>
  );
}

const sides = [
  { own: 'browser', other: 'server', source: 'This Browser' },
  { own: 'server', other: 'browser', source: 'Server Save' },
] as const;

/**
 * The notes of both saves in reading order. What both have is there once; a
 * difference has the browser on the left and the server on the right, under
 * the headings of the two saves. The caller owns which texts are in full.
 */
export function SaveNotesComparison({
  notes,
  full,
  onToggle,
}: {
  notes: { browser: string; server: string };
  full: readonly string[];
  onToggle: (text: string) => void;
}): React.ReactElement {
  const { browser, server } = notes;
  const passages = useMemo(
    () => compareNotes(browser, server),
    [browser, server],
  );
  return (
    <section aria-label="Notes" className="space-y-2">
      {passages.map((passage, index) =>
        passage.both !== undefined ? (
          <dl key={index}>
            <dt className="text-text-theme-secondary">Notes · Same in Both</dt>
            <dd>
              <NoteText
                view={viewOf(
                  { before: '', changed: passage.both.trim(), after: '' },
                  2,
                  false,
                )}
                source="Both Saves"
                full={full.includes(`${index}`)}
                onToggle={() => onToggle(`${index}`)}
              />
            </dd>
          </dl>
        ) : (
          <dl
            key={index}
            className="grid grid-cols-2 gap-x-4 min-[640px]:gap-x-8"
          >
            {sides.map(({ own, other, source }) => (
              <div key={own} className="relative min-w-0">
                <dt className="text-text-theme-secondary">
                  <span className="sr-only">{source} </span>Notes
                </dt>
                {passage[own].trim() ? (
                  <dd>
                    <NoteText
                      view={differenceView(passage[own], passage[other])}
                      source={source}
                      full={full.includes(`${index}-${own}`)}
                      onToggle={() => onToggle(`${index}-${own}`)}
                    />
                  </dd>
                ) : (
                  <dd className="text-text-theme-secondary">
                    {!notes[own].trim()
                      ? 'None'
                      : own === 'browser'
                        ? 'Not in this browser'
                        : 'Not in the server save'}
                  </dd>
                )}
              </div>
            ))}
          </dl>
        ),
      )}
      {passages.every((passage) => passage.both !== undefined) && (
        <p>Only spaces or line breaks differ.</p>
      )}
    </section>
  );
}
