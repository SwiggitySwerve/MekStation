import React from 'react';

import { type AppIconName } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';
import { LOG_KINDS } from '@/components/ui/LogKind';
import { ALL_GAME_SIDES } from '@/utils/gameplay/battleSides';

import { RollText } from '../RollText';
import {
  EXTRA_SIDE_LOOKS,
  freeForAllName,
  isExtraSide,
  sideColor,
} from '../sideLook';

interface ISign {
  readonly icon: AppIconName;
  readonly className?: string;
}

const MOVE = 'text-tactical-allied';
const WARNING = 'text-amber-400';
const DANGER = 'text-red-400';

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
  Ammo: { icon: 'ammo', className: 'text-tactical-primary' },
  'Ammo explosion': { icon: 'ammo-explosion', className: 'text-red-400' },
  'Minefield exploded': { icon: 'mine', className: 'text-orange-400' },
  Minefield: { icon: 'mine', className: 'text-orange-400' },
  'Terrain damaged': { icon: 'terrain', className: 'text-orange-400' },
  Jam: { icon: 'jam', className: 'text-amber-400' },
  'Pilot ejected': LOG_KINDS.ejected,
  Withdrawing: LOG_KINDS.withdrawal,
  Fell: { icon: 'fall', className: DANGER },
  'Fell while moving': { icon: 'fall', className: DANGER },
  Skidded: { icon: 'skid', className: WARNING },
  Sideslipped: { icon: 'sideslip', className: WARNING },
  'Bogged down while moving': { icon: 'bogged', className: WARNING },
  'Destroyed while moving': { icon: 'destroyed', className: DANGER },
  'Set off a mine': { icon: 'mine', className: WARNING },
  Stuck: { icon: 'bogged', className: WARNING },
  'Piloting check': { icon: 'pilot', className: MOVE },
  'Control roll': { icon: 'pilot', className: MOVE },
  'Fire check': { icon: 'flame', className: WARNING },
  'Stood up': { icon: 'arrow-up', className: MOVE },
  Sprinted: { icon: 'sprint', className: MOVE },
  Evaded: { icon: 'refresh', className: MOVE },
  Turned: { icon: 'turn', className: MOVE },
  'Torso twisted left': { icon: 'rotate-left', className: MOVE },
  'Torso twisted right': { icon: 'rotate-right', className: MOVE },
  Flew: { icon: 'aircraft', className: MOVE },
  'Flew off the map': { icon: 'sign-out', className: MOVE },
  Landed: { icon: 'landed', className: MOVE },
  Crashed: { icon: 'crash', className: DANGER },
  'Shake off swarm': { icon: 'shake-off', className: WARNING },
  Swarm: { icon: 'swarm', className: WARNING },
  'Swarm ended': { icon: 'swarm', className: 'opacity-60' },
  'Motive system hit, no effect': { icon: 'motive', className: 'opacity-60' },
  'Motive system hit: minor': { icon: 'motive', className: 'text-yellow-300' },
  'Motive system hit: moderate': { icon: 'motive', className: WARNING },
  'Motive system hit: heavy': { icon: 'motive', className: DANGER },
  'Motive system hit: immobilized': { icon: 'immobilized', className: DANGER },
  // After its longer forms: the first that fits wins.
  'Motive system hit': { icon: 'motive', className: WARNING },
  Slowed: { icon: 'motive', className: WARNING },
  Immobilized: { icon: 'immobilized', className: DANGER },
};

/** A free-for-all names its sides, so each gets the two signs a side has. */
const SIDE_SIGNS: Readonly<Record<string, ISign>> = Object.fromEntries(
  ALL_GAME_SIDES.flatMap((side) => {
    const name = freeForAllName(side);
    const className = isExtraSide(side)
      ? EXTRA_SIDE_LOOKS[side].textClass
      : sideColor(side, 'text-tactical-allied', 'text-tactical-opposing');
    return [
      [`${name} first`, { icon: 'first', className }],
      [`${name} wins`, { icon: 'trophy', className }],
    ];
  }),
);

/** Words anywhere in a row that have an icon. */
const SIGNS: Readonly<Record<string, ISign>> = {
  'Player first': { icon: 'first', className: 'text-tactical-allied' },
  'Opponent first': { icon: 'first', className: 'text-tactical-opposing' },
  ...SIDE_SIGNS,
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
  'Pilot hit': { icon: 'wound', className: 'text-red-400' },
  Velocity: { icon: 'speed' },
  Altitude: { icon: 'elevation' },
  'partly backwards': { icon: 'partly-backwards' },
  backwards: { icon: 'backwards' },
};
export const MARKED = 'bg-tactical-primary text-tactical-surface rounded-sm';
const SIGN_WORDS = new RegExp(`(${Object.keys(SIGNS).join('|')})(?![\\w-])`);

/** The icon that replaces the first words of a row, and what is left of it. */
export function openingSign(
  text: string,
): (ISign & { readonly word: string; readonly rest: string }) | undefined {
  // Alone, before a colon, a dot, a number, a hex, "toward" or "backwards": "Heat
  // Sink destroyed" keeps its words.
  const word = Object.keys(OPENING_SIGNS).find(
    (start) =>
      text.startsWith(start) &&
      /^(?:$|:| · | \d| at -?\d| toward | (?:partly )?backwards$)/.test(
        text.slice(start.length),
      ),
  );
  if (!word) return undefined;
  const rest = text.slice(word.length).replace(/^(?::| ·| at(?= -?\d))? /, '');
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
              title={part}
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
