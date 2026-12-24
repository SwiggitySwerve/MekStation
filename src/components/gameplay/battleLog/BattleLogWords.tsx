import React from 'react';

import { type AppIconName } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';
import { LOG_KINDS } from '@/components/ui/LogKind';

import { RollText } from '../RollText';

interface ISign {
  readonly icon: AppIconName;
  readonly className?: string;
}

const MOVE = 'text-tactical-allied';

/**
 * Words a row can start with that its own icon says. A row about a run shows
 * the run icon, not "Ran". Walk and run are the chevrons the map uses.
 */
const OPENING_SIGNS: Readonly<Record<string, ISign>> = {
  Initiative: { icon: 'roll', className: 'text-tactical-primary' },
  Walked: { icon: 'chevron-right', className: MOVE },
  Ran: { icon: 'chevrons-right', className: MOVE },
  Jumped: { icon: 'jump', className: MOVE },
  'Stood still': { icon: 'pause', className: MOVE },
  Heat: { icon: 'flame', className: 'text-orange-400' },
  Placed: { icon: 'pin', className: MOVE },
  Damaged: { icon: 'impact', className: 'text-red-400' },
  'Pilot hit': { icon: 'wound', className: 'text-red-400' },
  'Indirect fire': {
    icon: 'indirect-fire',
    className: 'text-tactical-primary',
  },
  Spotting: { icon: 'spotter', className: 'text-tactical-primary' },
  'Command changed': { icon: 'swap', className: 'text-tactical-primary' },
  'Ammo explosion': { icon: 'ammo-explosion', className: 'text-red-400' },
  'Minefield exploded': { icon: 'mine', className: 'text-orange-400' },
  Minefield: { icon: 'mine', className: 'text-orange-400' },
  Jam: { icon: 'jam', className: 'text-amber-400' },
  'Pilot ejected': LOG_KINDS.ejected,
  Withdrawing: LOG_KINDS.withdrawal,
};

/** Words anywhere in a row that have an icon. */
const SIGNS: Readonly<Record<string, ISign>> = {
  'Player first': { icon: 'first', className: 'text-tactical-allied' },
  'Opponent first': { icon: 'first', className: 'text-tactical-opposing' },
  Damage: { icon: 'impact', className: 'text-red-400' },
  Miss: { icon: 'close' },
  Passed: { icon: 'check', className: 'text-tactical-success' },
  Failed: { icon: 'close', className: 'text-tactical-danger' },
  destroyed: { icon: 'destroyed', className: 'text-tactical-danger' },
  killed: { icon: 'destroyed', className: 'text-tactical-danger' },
  'armor gone': { icon: 'breach', className: 'text-tactical-danger' },
  'Hit cover': { icon: 'cover' },
  jammed: { icon: 'jam', className: 'text-amber-400' },
  unconscious: { icon: 'unconscious', className: 'text-amber-400' },
  'ammo explosion': { icon: 'ammo-explosion', className: 'text-red-400' },
  'Player wins': { icon: 'trophy', className: 'text-tactical-allied' },
  'Opponent wins': { icon: 'trophy', className: 'text-tactical-opposing' },
  Draw: LOG_KINDS.draw,
  destruction: LOG_KINDS.destroyed,
  'turn limit': LOG_KINDS.timeUp,
  objective: LOG_KINDS.objective,
  concede: LOG_KINDS.concede,
  aborted: LOG_KINDS.aborted,
};
export const MARKED = 'bg-tactical-primary text-tactical-surface rounded-sm';
const SIGN_WORDS = new RegExp(`(${Object.keys(SIGNS).join('|')})(?![\\w-])`);

/** The icon that replaces the first words of a row, and what is left of it. */
export function openingSign(
  text: string,
): (ISign & { readonly word: string; readonly rest: string }) | undefined {
  // Alone, before a colon, a number, "toward" or "backwards": "Heat Sink destroyed" keeps
  // its words.
  const word = Object.keys(OPENING_SIGNS).find(
    (start) =>
      text.startsWith(start) &&
      /^(?:$|:| \d| toward | (?:partly )?backwards$)/.test(
        text.slice(start.length),
      ),
  );
  if (!word) return undefined;
  const rest = text.slice(word.length).replace(/^:? /, '');
  return { ...OPENING_SIGNS[word], word, rest };
}

/** Marks every match inside one piece of a row. */
function markMatches(text: string, needle: string): React.ReactNode {
  const parts: React.ReactNode[] = [];
  const lower = text.toLowerCase();
  let cursor = 0;
  for (
    let hit = lower.indexOf(needle);
    hit >= 0;
    hit = lower.indexOf(needle, cursor)
  ) {
    const end = hit + needle.length;
    parts.push(
      <RollText key={cursor} text={text.slice(cursor, hit)} />,
      <mark key={`${hit}-mark`} className={MARKED}>
        {text.slice(hit, end)}
      </mark>,
    );
    cursor = end;
  }
  return (
    <>
      {parts}
      <RollText text={text.slice(cursor)} />
    </>
  );
}

/** A piece of a battle row, with an icon for every word that has one. */
export function BattleLogWords({
  text,
  highlight,
}: {
  readonly text: string;
  /** Lower-case search text to mark. */
  readonly highlight?: string;
}): React.ReactElement {
  return (
    <>
      {text
        .split(SIGN_WORDS)
        .map((part, index) =>
          index % 2 ? (
            <LogSign
              key={index}
              {...SIGNS[part]}
              word={part}
              marked={Boolean(
                highlight && part.toLowerCase().includes(highlight),
              )}
            />
          ) : highlight ? (
            <React.Fragment key={index}>
              {markMatches(part, highlight)}
            </React.Fragment>
          ) : (
            <RollText key={index} text={part} />
          ),
        )}
    </>
  );
}
