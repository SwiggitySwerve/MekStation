import { render } from '@testing-library/react';

import type { IReplayLogRow } from '@/components/gameplay/battleLog/replayLogRows';

import { BattleLogRow } from '../BattleLogRow';

const row = (fields: Partial<IReplayLogRow>): IReplayLogRow => ({
  id: 'e1',
  turn: 1,
  eventId: 'e1',
  index: 0,
  first: 0,
  last: 0,
  icon: 'status',
  text: '',
  sentence: 'The whole sentence',
  ...fields,
});

/** What a reader sees: icons by name, and the words no icon replaced. */
function seen(container: HTMLElement): string {
  const copy = container.cloneNode(true) as HTMLElement;
  copy.querySelectorAll('.sr-only').forEach((node) => node.remove());
  copy
    .querySelectorAll('[data-icon-name]')
    .forEach((node) =>
      node.replaceWith(`<${node.getAttribute('data-icon-name')}>`),
    );
  return copy.textContent!.replace(/\s+/g, ' ').trim();
}

it.each<[Partial<IReplayLogRow>, string]>([
  [{ text: 'Forces deployed' }, '<force> Forces deployed'],
  [
    {
      actor: { name: 'Thunderbolt' },
      text: 'Indirect fire',
      target: { name: 'Awesome' },
      spotted: true,
      result: 'TN +4',
    },
    '<indirect-fire> Thunderbolt <spotter> Awesome <to-hit>+4',
  ],
  [
    { actor: { name: 'Atlas' }, text: 'Ran', result: '5 MP' },
    '<chevrons-right> Atlas 5 MP',
  ],
  [
    {
      actor: { name: 'Atlas' },
      text: 'Walked partly backwards',
      result: '3 MP',
    },
    '<chevron-right> Atlas <partly-backwards> 3 MP',
  ],
  [
    { actor: { name: 'Atlas' }, text: 'Heat', result: '+7 → 3' },
    '<flame> Atlas +7 → 3',
  ],
  [
    {
      actor: { name: 'Atlas' },
      text: 'Ammo: AC/20, Left Torso: 3 rounds (GM)',
    },
    '<ammo> Atlas AC/20, Left Torso: 3 rounds (GM)',
  ],
  [
    {
      icon: 'miss',
      actor: { name: 'Atlas' },
      text: 'LRM 15',
      target: { name: 'Awesome' },
      result: 'Miss',
    },
    '<swords> Atlas LRM 15 → Awesome <close>',
  ],
  [
    {
      icon: 'miss',
      actor: { name: 'Atlas' },
      text: 'Kick (GM)',
      result: '9 LA → Miss',
    },
    '<kick> Atlas (GM) 9 LA → <close>',
  ],
  [
    {
      icon: 'miss',
      actor: { name: 'Atlas' },
      text: 'Kick (GM)',
      result: 'Miss → 5 RL',
    },
    '<kick> Atlas (GM) <close> → 5 RL',
  ],
  [
    {
      icon: 'miss',
      actor: { name: 'Atlas' },
      text: 'Kick (GM)',
      result: 'Hit → Miss',
    },
    '<kick> Atlas (GM) <impact> → <close>',
  ],
  [
    {
      icon: 'miss',
      actor: { name: 'Atlas' },
      text: 'Kick (GM)',
      result: '7 troopers → 1 trooper',
    },
    '<kick> Atlas (GM) 7 <pilot> → 1 <pilot>',
  ],
  [
    { text: 'Initiative 13 vs 4', result: 'Player first' },
    '<roll> 13 vs 4 <first>',
  ],
  [
    { icon: 'critical', actor: { name: 'Atlas' }, text: 'Heat Sink destroyed' },
    '<warning> Atlas Heat Sink <destroyed>',
  ],
  [
    {
      icon: 'critical',
      actor: { name: 'Atlas' },
      text: 'Ammo explosion: LRM 20',
      result: '40 LT',
    },
    '<ammo-explosion> Atlas LRM 20 40 LT',
  ],
  [
    { text: 'Pilot hit', result: '2/6 unconscious' },
    '<wound> 2/6 <unconscious>',
  ],
  [
    { text: 'Game ended · Player wins', result: 'turn limit' },
    '<game-over> <trophy> <time-up>',
  ],
  [
    { actor: { name: 'Atlas' }, text: 'Withdrawing: north' },
    '<sign-out> Atlas north',
  ],
  [{ actor: { name: 'Atlas' }, text: 'Pilot ejected' }, '<ejected> Atlas'],
  [{ text: 'Game ended · Draw (aborted)' }, '<game-over> <draw> (<aborted>)'],
  [
    { actor: { name: 'Atlas' }, text: 'Punch', result: 'Hit' },
    '<punch> Atlas <impact>',
  ],
  [
    { icon: 'destroyed', text: 'destroyed (cumulative damage)' },
    '<destroyed> (<impact>)',
  ],
  [
    { icon: 'critical', text: 'Ammo explosion, 10 capped: LRM 20' },
    '<ammo-explosion> 10 capped: LRM 20',
  ],
  [{ text: 'Engine hit' }, '<info> Engine <criticals>'],
  [
    { text: 'Walked backwards · chain whip lets go' },
    '<chevron-right> <backwards> · chain whip lets go',
  ],
  [{ text: 'Slowed by heat (heat 9)' }, '<info> <motive> (<flame> 9)'],
  [
    { text: 'Platoon loses 3 troopers', result: '21 left' },
    '<info> Platoon <destroyed> 3 <pilot> 21 left',
  ],
  [
    { text: 'Trooper 2 damaged', result: '4 damage, 3 armor left' },
    '<info> Trooper 2 <impact> 4 <impact>, 3 <shield>',
  ],
  [
    { text: 'Searchlight off', result: 'next turn' },
    '<info> Searchlight <unavailable> <skip-forward>',
  ],
  [
    { text: 'Pilot ejected (rolled 8, needed 6+)' },
    '<ejected> <roll>8<to-hit>6+',
  ],
  // Names keep their words, whatever they contain.
  [
    {
      actor: { name: 'Draw objective' },
      text: 'Hyper Velocity Auto Cannon',
      target: { name: 'Miss Failed' },
    },
    '<info> Draw objective Hyper Velocity Auto Cannon → Miss Failed',
  ],
])('says it with icons: %#', (fields, expected) => {
  const { container } = render(<BattleLogRow row={row(fields)} />);
  expect(seen(container)).toBe(expected);
  // Every word is still there for a screen reader.
  for (const words of [fields.text ?? '', fields.result ?? ''])
    expect(container.textContent!.replace(/\s+/g, ' ')).toContain(
      words.replace(/ ·(?= Player| Draw)|:(?= )|,(?= 10)/, ''),
    );
  expect(container.firstElementChild).toHaveAttribute(
    'title',
    'The whole sentence',
  );
});

it('marks the icon of a word a search found', () => {
  const { container } = render(
    <BattleLogRow
      row={row({ text: 'LRM 15', result: 'Miss' })}
      highlight="mis"
    />,
  );
  expect(container.querySelector('mark')).toHaveTextContent('Miss');
});
