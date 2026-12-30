import React from 'react';

import { type AppIconName } from '@/components/ui/AppIcon';
import { LogSign } from '@/components/ui/Log';
import { LOG_KINDS } from '@/components/ui/LogKind';
import { GameSide } from '@/types/gameplay/GameSessionCoreTypes';
import { ALL_GAME_SIDES } from '@/utils/gameplay/battleSides';

import { useBattleViewer } from '../battleSidesContext';
import { COMMAND_RETURNED_TEXT } from '../EventLogDisplay.conditionText';
import { RollText } from '../RollText';
import { freeForAllName, relativeSideName, sideLook } from '../sideLook';

interface ISign {
  readonly side?: GameSide;
  readonly icon: AppIconName;
  readonly caption?: boolean;
  readonly className?: string;
  /** Where the word is the standard one, as a pattern matching just the word. */
  readonly when?: string;
}

const MOVE = 'text-tactical-allied';
const WARNING = 'text-amber-400';
const DANGER = 'text-red-400';
const HEAT = 'text-orange-400';
const GOOD = 'text-tactical-success';

/**
 * Words a row can start with that its own icon says. A row about a run shows
 * the run icon, not "Ran". Walk and run are the chevrons the map uses.
 */
const OPENING_SIGNS: Readonly<Record<string, ISign>> = {
  Initiative: { icon: 'roll', className: 'text-tactical-primary' },
  Walked: { icon: 'chevron-right', className: MOVE },
  Ran: { icon: 'chevrons-right', className: MOVE },
  Jumped: { icon: 'jump', className: MOVE },
  'Stood still': { icon: 'hold-position', className: MOVE },
  'held position': { icon: 'hold-position', className: MOVE, caption: true },
  Heat: { icon: 'flame', className: 'text-orange-400' },
  Placed: { icon: 'pin', className: MOVE },
  Damaged: { icon: 'impact', className: 'text-red-400' },
  'Pilot hit': { icon: 'wound', className: 'text-red-400' },
  'Indirect fire': {
    icon: 'indirect-fire',
    className: 'text-tactical-primary',
  },
  // What the game master showed of a unit.
  Shown: { icon: 'eye', className: 'text-tactical-primary' },
  // What the player's side found itself.
  Found: { icon: 'eye', className: 'text-tactical-primary' },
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
  'Stood up': { icon: 'stand-up', className: MOVE },
  Sprinted: { icon: 'sprint', className: MOVE },
  Evaded: { icon: 'evade', className: MOVE },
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
  Punch: { icon: 'punch' },
  Kick: { icon: 'kick' },
  Charge: { icon: 'charge' },
  Dfa: { icon: 'death-from-above' },
  'Death From Above': { icon: 'death-from-above' },
  Push: { icon: 'push' },
  Trip: { icon: 'trip' },
  Grapple: { icon: 'grapple' },
  Aimed: { icon: 'to-hit', className: MOVE },
  destroyed: { icon: 'destroyed', className: DANGER },
  'Critical hit!': { icon: 'criticals', className: DANGER },
  'Game ended': { icon: 'game-over' },
  'Forces deployed': { icon: 'force', className: MOVE, caption: true },
  'Shot down': { icon: 'intercepted', className: MOVE },
  'Shut down': { icon: 'power', className: WARNING },
  'Started up': { icon: 'power', className: GOOD },
  Restarted: { icon: 'power', className: GOOD },
  Dodging: { icon: 'shield', className: MOVE },
  'Began to retreat': LOG_KINDS.withdrawal,
  'Forced to withdraw': LOG_KINDS.withdrawal,
  'Arrived as a reinforcement': { icon: 'sign-in', className: MOVE },
  'Stuck in the terrain': { icon: 'bogged', className: WARNING },
  'Movement blocked': { icon: 'unavailable', className: WARNING },
  'Attack not possible': { icon: 'unavailable', className: WARNING },
};

/** A free-for-all names its sides, so each gets the two signs a side has. */
const SIDE_SIGNS: Readonly<Record<string, ISign>> = Object.fromEntries(
  ALL_GAME_SIDES.flatMap((side) => {
    const name = freeForAllName(side);
    return [
      [`${name} first`, { icon: 'first', side }],
      [`${name} wins`, { icon: 'trophy', side }],
    ];
  }),
);

function signFor(word: string, viewer: GameSide | null): ISign {
  const sign = SIGNS[word];
  return sign?.side
    ? { icon: sign.icon, className: sideLook(sign.side, viewer).textClass }
    : sign;
}

const DUEL_SIGNS: Readonly<Record<string, ISign>> = {
  'Player first': { icon: 'first', side: GameSide.Player },
  'Opponent first': { icon: 'first', side: GameSide.Opponent },
  'Player wins': { icon: 'trophy', side: GameSide.Player },
  'Opponent wins': { icon: 'trophy', side: GameSide.Opponent },
};

/** Words anywhere in a row that have an icon. */
const SIGNS: Readonly<Record<string, ISign>> = {
  ...DUEL_SIGNS,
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
  Draw: LOG_KINDS.draw,
  destruction: LOG_KINDS.destroyed,
  'round limit': LOG_KINDS.timeUp,
  objective: LOG_KINDS.objective,
  concede: LOG_KINDS.concede,
  aborted: LOG_KINDS.aborted,
  'Pilot hit': { icon: 'wound', className: 'text-red-400' },
  Velocity: { icon: 'speed', when: 'Velocity(?= -?\\d)' },
  velocity: { icon: 'speed', when: 'velocity(?= -?\\d)' },
  Altitude: { icon: 'elevation' },
  altitude: { icon: 'elevation' },
  'partly backwards': { icon: 'partly-backwards' },
  backwards: { icon: 'backwards' },

  // Results of blows and what a hit did.
  Hit: {
    icon: 'impact',
    className: DANGER,
    when: '^Hit(?=$|,| →)|(?<=→ )Hit$',
  },
  // A critical: "Engine hit", not "to be hit" or "AC/20 hit Atlas".
  hit: {
    icon: 'criticals',
    className: DANGER,
    when: '(?<!to be )hit(?=$| in | · )',
  },
  damage: { icon: 'impact', className: DANGER, when: '(?<=\\d )damage' },
  damaged: {
    icon: 'impact',
    className: DANGER,
    when: '(?<=Trooper \\d+ )damaged',
  },
  'damage carried': {
    icon: 'damage-transfer',
    className: DANGER,
    when: '(?<=\\d )damage carried',
  },
  'armor left': { icon: 'shield' },
  breached: { icon: 'breach', className: DANGER },
  cover: { icon: 'cover', when: '(?<=\\d )cover' },
  'Cover damaged': { icon: 'cover' },
  'struck cover shielding': { icon: 'cover' },
  mount: { icon: 'turret', when: 'mount(?= jammed| still turns)' },
  loses: {
    icon: 'destroyed',
    className: DANGER,
    when: 'loses(?= (?:\\d+|a) trooper)',
  },
  trooper: { icon: 'pilot', when: '(?<=\\ba |\\b1 )trooper' },
  troopers: { icon: 'pilot', when: '(?<=\\d )troopers' },
  'wiped out': { icon: 'destroyed', className: DANGER },
  'pilot wound': { icon: 'wound', className: DANGER },
  'pilot wounds': { icon: 'wound', className: DANGER },
  wounds: { icon: 'wound', className: DANGER, when: '(?<=/6 )wounds' },

  // Causes, as a destroyed or immobilized unit gives them in brackets.
  'cumulative damage': { icon: 'impact', className: DANGER },
  'engine destroyed': {
    icon: 'engine',
    className: DANGER,
    when: '(?<=\\()engine destroyed(?=\\))',
  },
  'pilot death': { icon: 'wound', className: DANGER },
  fire: { icon: 'flame', className: HEAT, when: '(?<=\\()fire(?=\\))' },

  // Heat, power and crews.
  heat: {
    icon: 'flame',
    className: HEAT,
    when: '(?<=\\d )heat|heat(?= \\d| \\()',
  },
  'Slowed by heat': { icon: 'motive', className: WARNING },
  'Aim spoiled by heat': { icon: 'to-hit', className: WARNING },
  'Must avoid a heat shutdown': { icon: 'power', className: WARNING },
  'Shut down from heat': { icon: 'power', className: WARNING },
  'Pilot hurt by heat': { icon: 'wound', className: DANGER },
  'Ammo may explode from heat': {
    icon: 'ammo-explosion',
    className: DANGER,
  },
  'Shut down': { icon: 'power', className: WARNING },
  'shut down': { icon: 'power', className: WARNING },
  shutdown: { icon: 'power', className: WARNING },
  // A taser's effects, each before the rounds it lasts.
  'shut down, rounds:': { icon: 'power', className: WARNING },
  'systems disrupted, rounds:': { icon: 'shock', className: WARNING },
  'feedback, rounds:': { icon: 'shock', className: WARNING },
  'came to': { icon: 'check', className: GOOD, when: 'came to(?= \\(|$)' },
  'Pilot ejected': LOG_KINDS.ejected,

  // Orders and devices.
  on: {
    icon: 'power',
    when: '(?<=(?:[Ss]earchlight|[Vv]ibroblade|Blue Shield|[Ss]tealth armor|[Gg]host [Tt]argets|[Hh]eat sinks) )on(?=$| from )',
  },
  off: {
    icon: 'unavailable',
    when: '(?<=(?:[Ss]earchlight|[Vv]ibroblade|Blue Shield|[Ss]tealth armor|[Gg]host [Tt]argets|[Hh]eat sinks|ECM|ECM suite) )off(?=$| from )',
  },
  'next round': { icon: 'skip-forward' },
  'end of round': { icon: 'clock' },
  'end of the round': { icon: 'clock' },
  range: { icon: 'range', when: '(?<=(?:long|short) )range(?= from )' },
  jam: {
    icon: 'jam',
    className: WARNING,
    when: '(?<=(?:Turret|Weapon) )jam(?= cleared)|(?<=Clearing a )jam',
  },
  mine: { icon: 'mine', className: HEAT, when: '(?<=EMP )mine' },
  locked: { icon: 'lock' },

  // Moves, swarms, the map and the objectives.
  Lands: { icon: 'landed', when: 'Lands(?= Round)' },
  lands: { icon: 'landed', when: 'lands(?= in round)' },
  Landed: { icon: 'landed', when: 'Landed(?= \\d| in )' },
  landed: { icon: 'landed', when: 'landed(?= at| off)' },
  Swarmed: { icon: 'swarm', className: WARNING },
  'Swarm hit': { icon: 'swarm', className: WARNING },
  'shaken off': { icon: 'shake-off' },
  'knocked loose': { icon: 'shake-off' },
  'thrown off': { icon: 'shake-off' },
  'Left the battlefield': LOG_KINDS.withdrawal,
  Rescued: { icon: 'rescued', className: GOOD, when: 'Rescued(?= from)' },
  'indirect fire': {
    icon: 'indirect-fire',
    className: 'text-tactical-primary',
  },
  'set it on fire': { icon: 'flame', className: HEAT },
  Lit: { icon: 'flame', className: HEAT, when: '^Lit$' },
  Fire: { icon: 'flame', className: HEAT, when: 'Fire(?= at \\d)' },
  'Smoke changed': { icon: 'smoke' },
  'Snow or ice melted': { icon: 'terrain' },
  'captured an objective': LOG_KINDS.objective,
  scored: { icon: 'trophy', when: 'scored(?= \\d)' },
};
export const MARKED = 'bg-tactical-primary text-tactical-surface rounded-tag';
// Longest first, so a phrase wins over a word inside it.
const SIGN_WORDS = new RegExp(
  `(?<![\\w-])(${Object.keys(SIGNS)
    .sort((a, b) => b.length - a.length)
    .map((word) => SIGNS[word].when ?? word)
    .join('|')})(?![\\w-])`,
);

/** The icon that replaces the first words of a row, and what is left of it. */
export function openingSign(
  text: string,
): (ISign & { readonly word: string; readonly rest: string }) | undefined {
  // Alone, before a colon, comma, dot, bracket, number, hex, "toward"
  // or "backwards": "Heat Sink destroyed" keeps its words.
  const word = Object.keys(OPENING_SIGNS).find(
    (start) =>
      text.startsWith(start) &&
      /^(?:$|[:,]| · | \(| \d| at -?\d| toward | (?:partly )?backwards(?:$| · | \())/.test(
        text.slice(start.length),
      ),
  );
  if (!word) return undefined;
  const rest = text
    .slice(word.length)
    .replace(/^(?:[:,]| ·| at(?= -?\d))? /, '');
  // The end reason sits beside the winning side as another sign.
  if (word === 'Game ended') {
    return {
      ...OPENING_SIGNS[word],
      word,
      rest: rest.replace(/ \(([^()]+)\)$/, ' $1'),
    };
  }
  if (word === 'Initiative' && text.startsWith('Initiative: ')) {
    return { ...OPENING_SIGNS[word], word, rest, caption: true };
  }
  if (text === COMMAND_RETURNED_TEXT) {
    return { icon: 'sign-in', className: GOOD, word, rest };
  }
  return { ...OPENING_SIGNS[word], word, rest };
}

/** Marks every match inside one piece of a row. */
export function markMatches(text: string, needle: string): React.ReactNode {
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

// Free-for-all rolls already name every seat. Only a duel uses these
// two neutral names in the event formatter.
export function initiativeSideText(
  text: string,
  viewer: GameSide | null,
): string {
  return text.replace(/\b(Player|Opponent)\b/g, (word) =>
    relativeSideName(
      word === 'Player' ? GameSide.Player : GameSide.Opponent,
      viewer,
      [],
      'Your side',
      'Enemy',
    ),
  );
}

/** In the drawer, distinguish the winning side from the side it chose to
 * act first. The two coloured signs alone do not identify those sides. */
export function initiativeResult(
  text: string,
  highlight?: string,
  viewer: GameSide | null = null,
): React.ReactNode {
  return text.split(' · ').map((caption, index) => {
    const word = caption.replace(' goes first', ' first');
    const key = Object.keys(DUEL_SIGNS).find(
      (candidate) => initiativeSideText(candidate, viewer) === word,
    );
    const sign = signFor(key ?? word, viewer);
    return (
      <React.Fragment key={caption}>
        {index > 0 && ' · '}
        <span className="inline-flex items-center gap-1 align-middle whitespace-nowrap">
          {sign && <LogSign {...sign} word="" title={caption} />}
          <span>{highlight ? markMatches(caption, highlight) : caption}</span>
        </span>
      </React.Fragment>
    );
  });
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
  const viewer = useBattleViewer();
  return (
    <>
      {text
        .split(SIGN_WORDS)
        .map((part, index) =>
          index % 2 ? (
            <LogSign
              key={index}
              {...signFor(part, viewer)}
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
