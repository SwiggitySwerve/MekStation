import React from 'react';

import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

/** "(rolled 8, needed 6+)", "rolled 5 against 9", "needs 6+", "TN 6+", "4 dmg" and "[front arc]", as the game's texts write them. */
const ROLL_WORDS =
  /(\()?\brolled (\d+)(?:(,? (?:needed|against|vs) )(\d+\+?))?(\))?|\b(needs )(\d+\+)|\b(TN ?)(\+?\d+\+?)|\[(\w+) arc\]|\b(\d+)( dmg)\b/g;

function Reading({
  icon,
  title,
  words = '',
  value,
  unit,
}: {
  readonly icon: AppIconName;
  readonly title: string;
  /** Read before the value. */
  readonly words?: string;
  readonly value: string;
  /** Read after the value. */
  readonly unit?: string;
}): React.ReactElement {
  return (
    <span className="mx-0.5 whitespace-nowrap" title={title}>
      {words && <span className="sr-only">{words}</span>}
      <AppIcon
        name={icon}
        size="inline"
        className="mr-0.5 inline-block align-[-0.15em]"
      />
      <b>{value}</b>
      {unit && <span className="sr-only">{unit}</span>}
    </span>
  );
}

/**
 * Text from the game with a die in place of "rolled" and a target in place of
 * "needed", "needs", "against" and "TN", the damage icon in place of "dmg", and
 * a bare "front" for "[front arc]".
 * The words stay in the page for screen
 * readers, so its text content is exactly `text`.
 */
export function RollText({
  text,
}: {
  readonly text: string;
}): React.ReactElement {
  const parts: React.ReactNode[] = [];
  let cursor = 0;
  for (const match of text.matchAll(ROLL_WORDS)) {
    const [whole, open, roll, against, target, close] = match;
    const [needWords, need] = [match[6] ?? match[8], match[7] ?? match[9]];
    // Icons need no brackets around them; half a pair stays visible.
    const paired = Boolean(open && close);
    const bracket = (sign?: string): React.ReactNode =>
      paired ? <span className="sr-only">{sign}</span> : sign;
    parts.push(
      text.slice(cursor, match.index),
      <React.Fragment key={match.index}>
        {bracket(open)}
        {roll && (
          <Reading icon="roll" title="Rolled" words="rolled " value={roll} />
        )}
        {target && (
          <Reading
            icon="to-hit"
            title="Roll Needed"
            words={against}
            value={target}
          />
        )}
        {need && (
          <Reading
            icon="to-hit"
            title="Roll Needed"
            words={needWords}
            value={need}
          />
        )}
        {bracket(close)}
        {match[11] && (
          <Reading
            icon="impact"
            title="Damage"
            value={match[11]}
            unit={match[12]}
          />
        )}
        {match[10] && (
          <span
            className="text-text-theme-secondary"
            title="Arc the Shot Came From"
          >
            <span className="sr-only">[</span>
            {match[10]}
            <span className="sr-only"> arc]</span>
          </span>
        )}
      </React.Fragment>,
    );
    cursor = match.index + whole.length;
  }
  parts.push(text.slice(cursor));
  return <>{parts}</>;
}
