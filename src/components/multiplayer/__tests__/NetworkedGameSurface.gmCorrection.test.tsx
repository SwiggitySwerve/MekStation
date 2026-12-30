/** The host GM's value corrections on the hosted battle surface. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import React from 'react';

import type { IMatchSeat } from '@/types/multiplayer/Lobby';

import { DamageEntry } from '@/components/gameplay/TacticalActionDock/TacticalActionDock.gmDamageEntry';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
  type IGameSession,
  type IGmCorrectionAppliedPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { gmCorrectionSchema } from '@/types/gameplay/GmCorrectionSchema';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createGmCorrectionAppliedEvent } from '@/utils/gameplay/gameEvents/gmCorrection';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

import { NetworkedGameSurface } from '../NetworkedGameSurface';
import { openMatchDetails } from './matchDetails.test-support';

const unit = (id: string, name: string, side: GameSide) => ({
  id,
  name,
  side,
  unitRef: 'atlas-as7-d',
  pilotRef: 'pilot',
  gunnery: 4,
  piloting: 5,
});

function startBattle(held: object, sequencedTurns = false) {
  return startGame(
    createGameSession(
      {
        mapRadius: 6,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        { ...unit('player-1', 'Atlas', GameSide.Player), ...held },
        { ...unit('opponent-1', 'Marauder', GameSide.Opponent), ...held },
      ],
      {
        id: 'match-correction',
        createdAt: '2026-09-02T00:00:00.000Z',
        sequencedTurns,
      },
    ),
    GameSide.Player,
  );
}

function battle(held: object = {}) {
  return advancePhase(rollInitiative(startBattle(held), GameSide.Player));
}

/** The recorded value; the server marks an order's first one with its id. */
const recorded = (
  session: IGameSession,
  value: IGmCorrectionAppliedPayload,
  intentId: string | undefined = 'order-1',
) => {
  const event = createGmCorrectionAppliedEvent(session, value);
  return {
    ...event,
    payload: { ...value, ...(intentId && { intentId }) },
  } as IGameEvent;
};

const seat = (
  slotId: string,
  side: IMatchSeat['side'],
  playerId: string,
): IMatchSeat => ({
  slotId,
  side,
  seatNumber: 1,
  occupant: { playerId, displayName: playerId },
  kind: 'human',
  ready: true,
});

const SEATS = [
  seat('alpha-1', 'Alpha', 'pid_host'),
  seat('bravo-1', 'Bravo', 'pid_guest'),
];

const onSendGameIntent = jest.fn(() => true);

function surface(
  events: readonly IGameEvent[],
  overrides: {
    playerId?: string;
    status?: 'ready' | 'paused';
    spectator?: boolean;
    onPreviewRewind?: () => Promise<{ kind: 'unavailable' }>;
  } = {},
) {
  return (
    <NetworkedGameSurface
      mirrorSession={buildMirrorSession(events)}
      mirrorEvents={events}
      seats={SEATS}
      playerId="pid_host"
      hostPlayerId="pid_host"
      status="ready"
      pausedInfo={null}
      closedInfo={null}
      intentError={null}
      onClearIntentError={jest.fn()}
      onSendGameIntent={onSendGameIntent}
      {...overrides}
    />
  );
}

/** The form is in Match Details. */
function show(board: React.ReactElement) {
  const view = render(board);
  openMatchDetails();
  return view;
}

beforeEach(() => onSendGameIntent.mockClear());

async function choose(user: UserEvent, field: HTMLElement, value: string) {
  await user.click(field);
  const buttons = document.getElementById(
    field.getAttribute('aria-controls')!,
  )!;
  expect(buttons).toHaveRole('group');
  const option = within(buttons)
    .getAllByRole('button')
    .find(
      (node) =>
        node.textContent === value || node.getAttribute('value') === value,
    );
  if (!option) throw new Error('Missing option ' + value);
  await user.click(option);
}

async function choices(user: UserEvent, field: HTMLElement) {
  await user.click(field);
  const labels = within(within(field.parentElement!).getByRole('group'))
    .getAllByRole('button')
    .map((button) => button.textContent);
  await user.click(field);
  return labels;
}

it('brings the form into view and focuses it when the host opens it', async () => {
  const scroll = jest.fn();
  HTMLElement.prototype.scrollIntoView = scroll;
  const user = userEvent.setup();
  show(surface(battle().events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  expect(screen.getByRole('group', { name: 'Correct a Value' })).toHaveFocus();
  expect(scroll).toHaveBeenCalledWith({ block: 'start' });
  // Choosing what to correct leaves the focus on that choice.
  scroll.mockClear();
  const what = screen.getByLabelText('Correction');
  await choose(user, what, 'Initiative');
  expect(what).toHaveFocus();
  expect(scroll).not.toHaveBeenCalled();
});

it('lets the host confirm the displayed initiative winner as first mover', async () => {
  const user = userEvent.setup();
  const dice = [1, 1, 6, 6];
  const session = rollInitiative(
    startBattle({}, true),
    undefined,
    () => dice.shift()!,
  );
  expect(session.currentState.initiativeWinner).toBe(GameSide.Opponent);
  expect(session.currentState.firstMover).toBeUndefined();
  show(surface(session.events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  await choose(user, screen.getByLabelText('Correction'), 'Initiative');
  const first = screen.getByLabelText('Moves First');
  const apply = screen.getByRole('button', { name: 'Correct' });
  expect(first).toHaveAttribute('value', GameSide.Opponent);
  expect(screen.getByTestId('gm-correction-status')).toHaveTextContent(
    'Choose who moves first',
  );
  expect(apply).toBeDisabled();
  await choose(
    user,
    screen.getByLabelText('Initiative Winner'),
    GameSide.Opponent,
  );
  expect(apply).toBeDisabled();
  await choose(user, first, GameSide.Opponent);
  expect(first).toHaveFocus();
  expect(apply).toBeEnabled();
  await user.click(apply);
  expect(toServerIntent(onSendGameIntent.mock.calls.flat()[0])).toEqual({
    kind: 'GmCorrection',
    correction: {
      family: 'initiative',
      winner: GameSide.Opponent,
      firstMover: GameSide.Opponent,
    },
  });
});

it('keeps the missing roll warning before either side wins initiative', async () => {
  const user = userEvent.setup();
  show(surface(startBattle({}, true).events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  await choose(user, screen.getByLabelText('Correction'), 'Initiative');
  expect(screen.getByTestId('gm-correction-status')).toHaveTextContent(
    'Initiative has not been rolled',
  );
  expect(screen.getByRole('button', { name: 'Correct' })).toBeDisabled();
});

it('sets the ordinary orders aside only while the host is editing', async () => {
  const user = userEvent.setup();
  show(surface(battle().events));
  const board = document.querySelector('[data-battle-root]')!;
  const open = screen.getByRole('button', { name: 'Correct a Value' });
  const corner = screen.getByTestId('order-corner');
  expect(board).not.toHaveAttribute('data-correcting');
  await user.click(open);
  expect(board).toHaveAttribute('data-correcting');
  expect(screen.getByTestId('order-corner')).toBe(corner);
  await user.click(
    screen.getByRole('button', { name: 'Back to Match Details' }),
  );
  expect(board).not.toHaveAttribute('data-correcting');
  expect(screen.getByTestId('order-corner')).toBe(corner);
});

it('shows only why a battle with hidden information takes no corrections', async () => {
  const [created, ...rest] = battle().events;
  const payload = created.payload as { config: object };
  const hidden = {
    ...created,
    payload: { ...payload, config: { ...payload.config, fogOfWar: true } },
  } as IGameEvent;
  const user = userEvent.setup();
  show(surface([hidden, ...rest]));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  const form = screen.getByRole('group', { name: 'Correct a Value' });
  expect(form).toHaveTextContent(
    /^A battle with hidden information takes no corrections\.$/,
  );
  expect(form).toHaveFocus();
  expect(screen.queryByLabelText('Correction')).not.toBeInTheDocument();
});

it('sends the value the host entered for a unit of the other side', async () => {
  const user = userEvent.setup();
  const session = battle();
  const { rerender } = show(surface(session.events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  await choose(user, screen.getByLabelText('Correction'), 'Heat or Ammo');
  await choose(user, screen.getByLabelText('Unit'), 'opponent-1');
  const apply = screen.getByRole('button', { name: 'Correct' });
  const status = screen.getByTestId('gm-correction-status');
  expect(apply).toBeDisabled();

  const heat = screen.getByLabelText('Heat');
  await user.clear(heat);
  await user.type(heat, '9');
  await user.click(apply);

  const correction = { family: 'heat', unitId: 'opponent-1', heat: 9 } as const;
  expect(onSendGameIntent).toHaveBeenCalledTimes(1);
  expect(toServerIntent(onSendGameIntent.mock.calls.flat()[0])).toEqual({
    kind: 'GmCorrection',
    correction,
  });

  const corrected = appendEvent(session, recorded(session, correction));
  rerender(surface(corrected.events));
  expect(status).toHaveTextContent(
    'Corrected. Every player sees the new value.',
  );
  expect(apply).toBeDisabled();
});

it.each(['Correction', 'Unit', 'Location'])(
  'keeps the pending damage order when the host picks the same %s',
  async (label) => {
    const user = userEvent.setup();
    const points = { left_arm: 10, right_arm: 8 };
    const session = battle({
      armorByLocation: points,
      structureByLocation: points,
    });
    show(surface(session.events));
    await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
    await choose(user, screen.getByLabelText('Unit'), 'opponent-1');
    await choose(user, screen.getByLabelText('Location'), 'Right Arm');
    const armor = screen.getByLabelText('Armor');
    expect(armor).toHaveValue(8);
    await user.clear(armor);
    await user.type(armor, '4');

    const trigger = screen.getByLabelText(label);
    await choose(user, trigger, trigger.getAttribute('value')!);
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByLabelText('Armor')).toHaveValue(4);
    const apply = screen.getByRole('button', { name: 'Correct' });
    expect(apply).toBeEnabled();
    expect(onSendGameIntent).not.toHaveBeenCalled();
    await user.click(apply);
    expect(toServerIntent(onSendGameIntent.mock.calls.flat()[0])).toEqual({
      kind: 'GmCorrection',
      correction: {
        family: 'damage',
        unitId: 'opponent-1',
        location: 'right_arm',
        armor: 4,
        structure: 8,
      },
    });
  },
);

it('sends the heat and the rounds of a bin in one order', async () => {
  const user = userEvent.setup();
  const bin = {
    binId: 'left_torso-0-ac-20-ammo',
    weaponType: 'ac-20',
    location: 'left_torso',
    maxRounds: 5,
    damagePerRound: 20,
    isExplosive: true,
  };
  const session = battle({ ammoConstruction: [bin] });
  const { rerender } = show(surface(session.events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  await choose(user, screen.getByLabelText('Correction'), 'Heat or Ammo');
  const picker = screen.getByRole('button', { name: 'Ammo Bin' });
  expect(
    screen.getByLabelText('Rounds').closest('[data-gm-number]'),
  ).toContainElement(picker);
  expect(
    screen.getByLabelText('Heat').closest('[data-gm-number]'),
  ).not.toContainElement(picker);
  expect(picker.closest('[data-battle-heading]')).toBeNull();
  for (const [field, value] of [
    ['Heat', '9'],
    ['Rounds', '2'],
  ]) {
    await user.clear(screen.getByLabelText(field));
    await user.type(screen.getByLabelText(field), value);
  }
  await user.click(screen.getByRole('button', { name: 'Correct' }));
  const correction = [
    { family: 'heat', unitId: 'player-1', heat: 9 },
    {
      family: 'ammo',
      unitId: 'player-1',
      binId: bin.binId,
      remainingRounds: 2,
    },
  ] as const;
  expect(onSendGameIntent).toHaveBeenCalledTimes(1);
  const order = toServerIntent(onSendGameIntent.mock.calls.flat()[0]);
  expect(order).toEqual({ kind: 'GmCorrection', correction });
  // A server from before the pair reads one value, and refuses this order.
  expect(gmCorrectionSchema.safeParse(correction).success).toBe(false);
  const corrected = correction.reduce(
    (log, value) =>
      appendEvent(log, recorded(log, value, log === session ? 'order-1' : '')),
    session,
  );
  const rounds = screen.getByLabelText('Rounds');
  const editor = rounds.closest('[data-battle-scroll]')!;
  editor.scrollTop = 44;
  rerender(surface(corrected.events));
  const status = screen.getByTestId('gm-correction-status');
  expect(status).toHaveTextContent(
    'Corrected. Every player sees the new value.',
  );
  expect(status).toHaveAttribute('title', status.textContent);
  expect(
    status.querySelector('[data-icon-name="check-circle"]'),
  ).toBeInTheDocument();
  expect(screen.getByTestId('gm-correction-apply')).not.toBeVisible();
  expect(screen.getByLabelText('Rounds')).toBe(rounds);
  expect(rounds).toHaveValue(2);
  expect(editor.scrollTop).toBe(44);
  await user.click(screen.getByLabelText('Adjust Rounds'));
  fireEvent.click(screen.getByLabelText('Increase Rounds'));
  expect(rounds).toHaveValue(3);
  expect(status).toBeEmptyDOMElement();
  expect(screen.getByTestId('gm-correction-apply')).toBeEnabled();
});

it.each([
  ['the unit is destroyed first', GameEventType.UnitDestroyed],
  ['another value was recorded', GameEventType.GmCorrectionApplied],
])('does not say Corrected when %s', async (_name, type) => {
  const user = userEvent.setup();
  const session = battle();
  const { rerender } = show(surface(session.events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  await choose(user, screen.getByLabelText('Correction'), 'Heat or Ammo');
  const heat = screen.getByLabelText('Heat');
  await user.clear(heat);
  await user.type(heat, '9');
  await user.click(screen.getByRole('button', { name: 'Correct' }));
  // Another page of the host set 8, or the order never took effect.
  const other = recorded(session, {
    family: 'heat',
    unitId: 'player-1',
    heat: 8,
  });
  const lost = (log: IGameSession) =>
    appendEvent(log, {
      ...other,
      id: 'lost',
      sequence: log.events.length,
      type: GameEventType.UnitDestroyed,
      payload: { unitId: 'player-1', cause: 'damage' },
    } as IGameEvent);
  const next =
    type === GameEventType.UnitDestroyed
      ? lost(session)
      : lost(appendEvent(session, other));
  rerender(surface(next.events));
  expect(screen.getByTestId('gm-correction-status')).toHaveTextContent(
    'Not corrected. This unit has left the battle.',
  );
  // What was entered is still there to try again.
  expect(screen.getByLabelText('Heat')).toHaveValue(9);
});

it('offers the critical hits, says why one stays, and sends the one chosen', async () => {
  const user = userEvent.setup();
  const ready = battle();
  const hits = [
    ['player-1', 'weapon', 'Medium Laser'],
    ['opponent-1', 'cockpit', 'Cockpit'],
    ['opponent-1', 'weapon', 'Medium Laser'],
    ['opponent-1', 'weapon', 'Medium Laser'],
  ].map(
    ([unitId, componentType, componentName], index) =>
      ({
        id: `hit-${index}`,
        gameId: ready.id,
        turn: 1,
        phase: GamePhase.WeaponAttack,
        timestamp: '2026-09-02T00:00:00.000Z',
        sequence: ready.events.length + index,
        type: GameEventType.CriticalHitResolved,
        payload: {
          unitId,
          location: 'left_arm',
          slotIndex: index,
          componentType,
          componentName,
          weaponId: `laser-${index}`,
          effect: 'destroyed',
          destroyed: true,
        },
      }) as IGameEvent,
  );
  const session = hits.reduce((log, hit) => appendEvent(log, hit), ready);
  const { rerender } = show(surface(session.events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  await choose(user, screen.getByLabelText('Correction'), 'Critical Hit');
  const unit = screen.getByLabelText('Unit');
  expect(await choices(user, unit)).toEqual(['Marauder', 'Atlas']);
  const list = screen.getByLabelText('Critical Hit');
  expect(list).toHaveTextContent(/^Choose Critical Hit$/);
  expect(await choices(user, list)).toEqual([
    'Choose Critical Hit',
    'Medium Laser, Left Arm (2), round 1',
    'Medium Laser, Left Arm, round 1',
    'Cockpit, Left Arm, round 1',
  ]);
  // Another unit's hit is not carried over.
  await choose(user, list, 'Cockpit, Left Arm, round 1');
  await choose(user, unit, 'Atlas');
  expect(await choices(user, list)).toEqual([
    'Choose Critical Hit',
    'Medium Laser, Left Arm, round 1',
  ]);
  expect(screen.getByTestId('gm-correction-status')).toHaveTextContent(
    'Choose the critical hit to take back.',
  );
  await choose(user, unit, 'Marauder');
  const apply = screen.getByRole('button', { name: 'Correct' });
  expect(screen.getByText('What it destroyed works again.')).toBeVisible();
  await choose(user, list, 'Cockpit, Left Arm, round 1');
  const status = screen.getByTestId('gm-correction-status');
  const stays =
    'A cockpit hit kills whoever sits there. A correction does not undo that.';
  const onPreviewRewind = async () => ({ kind: 'unavailable' }) as const;
  expect(status.textContent).toBe(stays);
  rerender(surface(session.events, { onPreviewRewind }));
  expect(status.textContent).toBe(
    `${stays} Use Rewind Battle to go back to before the hit.`,
  );
  // A host who only watches has Rewind Battle too.
  rerender(surface(session.events, { onPreviewRewind, spectator: true }));
  expect(screen.getByTestId('gm-correction-status').textContent).toBe(
    `${stays} Use Rewind Battle to go back to before the hit.`,
  );
  rerender(surface(session.events));
  expect(screen.queryByText('What it destroyed works again.')).toBeNull();
  expect(apply).toBeDisabled();
  await choose(user, list, 'Medium Laser, Left Arm, round 1');
  expect(list).toHaveTextContent(/^Medium Laser, Left Arm, round 1$/);
  expect(list).toHaveAccessibleName('Critical Hit');
  await user.click(apply);
  const correction = {
    family: 'equipment',
    unitId: 'opponent-1',
    hitSequence: hits[2].sequence,
    location: 'left_arm',
    componentName: 'Medium Laser',
    componentDamage: { weaponsDestroyed: ['laser-3'] },
    gear: {},
    slots: [],
  } as const;
  expect(toServerIntent(onSendGameIntent.mock.calls.flat().at(-1)!)).toEqual({
    kind: 'GmCorrection',
    correction,
  });
  rerender(surface(appendEvent(session, recorded(session, correction)).events));
  expect(screen.getByTestId('gm-correction-status')).toHaveTextContent(
    'Corrected. Every player sees the new value.',
  );
  expect(await choices(user, screen.getByLabelText('Critical Hit'))).toEqual([
    'Choose Critical Hit',
    'Medium Laser, Left Arm, round 1',
    'Cockpit, Left Arm, round 1',
  ]);
});

it.each([
  [
    'a dead trooper',
    {
      unitType: UnitType.BATTLE_ARMOR,
      battleArmorInit: { squadSize: 2, armorPointsPerTrooper: 5 },
      armorByLocation: { trooper_1: 5, trooper_2: 5 },
      structureByLocation: { trooper_1: 1, trooper_2: 1 },
    },
    async (user: UserEvent) => {
      await choose(user, screen.getByLabelText('Trooper'), 'Trooper 2');
      await choose(user, screen.getByLabelText('Condition'), 'Dead');
      expect(screen.getByLabelText('Armor')).toHaveValue(0);
    },
    { location: 'trooper_2', armor: 0, structure: 0 },
  ],
  [
    'the integrity of an aircraft',
    {
      unitType: UnitType.AEROSPACE,
      aerospaceInit: {
        maxSI: 6,
        armorByArc: { nose: 9, aft: 4 },
        heatSinks: 10,
        fuelPoints: 400,
        safeThrust: 5,
        maxThrust: 8,
      },
      armorByLocation: { nose: 9, aft: 4 },
      structureByLocation: { si: 6 },
    },
    async (user: UserEvent) => {
      expect(
        screen.getByLabelText('Location').closest('[data-battle-heading]'),
      ).not.toBeNull();
      await choose(user, screen.getByLabelText('Location'), 'Aft');
      const integrity = screen.getByLabelText('Structural Integrity');
      await user.clear(integrity);
      await user.type(integrity, '3');
    },
    { location: 'aft', armor: 4, structure: 3 },
  ],
])('sets %s', async (_, held, fill, values) => {
  const user = userEvent.setup();
  show(surface(battle(held).events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  await choose(user, screen.getByLabelText('Correction'), 'Damage');
  await fill(user);
  await user.click(screen.getByRole('button', { name: 'Correct' }));
  expect(toServerIntent(onSendGameIntent.mock.calls.flat().at(-1)!)).toEqual({
    kind: 'GmCorrection',
    correction: { family: 'damage', unitId: 'player-1', ...values },
  });
});

it('asks only for the troopers of a platoon', () => {
  const { currentState } = battle({
    armorByLocation: { platoon: 0 },
    structureByLocation: { platoon: 28 },
  });
  const unit = {
    ...currentState.units['player-1'],
    combatState: { kind: 'platoon', state: { startingTroopers: 28 } },
  } as unknown as IUnitGameState;
  const onChange = jest.fn();
  render(<DamageEntry unit={unit} onChange={onChange} />);
  expect(screen.queryByLabelText('Armor')).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Troopers'), {
    target: { value: '12' },
  });
  expect(onChange).toHaveBeenLastCalledWith({
    family: 'damage-critical',
    unitId: 'player-1',
    armor: { platoon: 0 },
    structure: { platoon: 12 },
  });
});

it('corrects an attack of this turn, and says beforehand what changes', async () => {
  const user = userEvent.setup();
  const POINTS = { left_arm: 10, right_arm: 10 };
  const ready = advancePhase(
    battle({ armorByLocation: POINTS, structureByLocation: POINTS }),
  );
  const { turn } = ready.currentState;
  const shot = {
    gameId: ready.id,
    turn,
    phase: GamePhase.WeaponAttack,
    timestamp: '2026-09-02T00:00:00.000Z',
  };
  const sequence = ready.events.length;
  const resolved = appendEvent(ready, {
    ...shot,
    id: 'shot',
    sequence,
    type: GameEventType.AttackResolved,
    payload: {
      attackerId: 'player-1',
      targetId: 'opponent-1',
      weaponId: 'laser',
      roll: 8,
      toHitNumber: 7,
      hit: true,
      location: 'left_arm',
      damage: 5,
    },
  } as IGameEvent);
  const session = appendEvent(resolved, {
    ...shot,
    id: 'hurt',
    sequence: sequence + 1,
    type: GameEventType.DamageApplied,
    payload: {
      unitId: 'opponent-1',
      location: 'left_arm',
      damage: 5,
      armorRemaining: 5,
      structureRemaining: 10,
      locationDestroyed: false,
    },
  } as IGameEvent);
  const { rerender } = show(surface(session.events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  await choose(user, screen.getByLabelText('Correction'), 'Attack');
  expect(screen.queryByLabelText('Unit')).not.toBeInTheDocument();
  // One thing is called Attack: the chooser, not the heading over it.
  const attack = screen.getByRole('button', { name: 'Attack' });
  expect(screen.getByLabelText('Attack')).toBe(attack);
  const facts = screen.getByRole('button', { name: 'What Stays?' });
  expect(facts.closest('[data-battle-heading]')).not.toBeNull();
  const rows = attack.closest('[data-battle-scroll]')!;
  expect(rows.previousElementSibling).toHaveAttribute('data-wheel-rim');
  await user.click(facts);
  expect(rows).toContainElement(
    document.getElementById(facts.getAttribute('aria-controls')!),
  );
  await user.click(facts);
  // Who at whom, then what it did; no sentence and no label to squeeze.
  expect(attack).toHaveTextContent(
    /^Atlas → Marauder Shot · Hit Left Arm for 5$/,
  );
  // The status keeps clear of the border of the window.
  const status = screen.getByTestId('gm-correction-status');
  expect(status).toHaveClass('px-2');
  const full = 'Change what the attack did. This is how it stands.';
  expect(within(status).getByText('No change yet')).toHaveAttribute(
    'title',
    full,
  );
  expect(within(status).getByText(full)).toHaveClass('sr-only');
  expect(screen.getByRole('button', { name: 'Correct' })).toBeDisabled();
  expect(
    screen.getAllByRole('button', { name: 'Adjust Points Lost' }),
  ).toHaveLength(1);
  await choose(user, screen.getByLabelText('Location'), 'Right Arm');
  const changes = screen.getByTestId('gm-attack-changes');
  expect(changes).toHaveTextContent('Left Arm: armor 10');
  expect(changes).toHaveTextContent('Right Arm: armor 5');
  expect(changes).not.toHaveTextContent('→');
  const apply = screen.getByRole('button', { name: 'Correct' });
  await user.clear(screen.getByLabelText('Points Lost'));
  expect(screen.getByTestId('gm-correction-status')).toHaveTextContent(
    'Points lost must be a whole number, 1 or more.',
  );
  expect(apply).toBeDisabled();

  await choose(user, screen.getByLabelText('Result'), 'Miss');
  await choose(user, attack, String(sequence));
  expect(attack).toHaveFocus();
  expect(screen.getByLabelText('Result')).toHaveTextContent('Miss');
  expect(apply).toBeEnabled();
  await user.click(apply);
  const correction = {
    family: 'attack',
    unitId: 'opponent-1',
    attackerId: 'player-1',
    attackSequence: sequence,
    weaponId: 'laser',
    hit: false,
    was: { hit: true, location: 'left_arm', damage: 5 },
    changes: [{ location: 'left_arm', armor: 10, structure: 10 }],
  } as const;
  expect(toServerIntent(onSendGameIntent.mock.calls.flat()[0])).toEqual({
    kind: 'GmCorrection',
    correction,
  });
  // The turn ended before the order reached the server.
  let ended = session;
  while (ended.currentState.turn === turn) ended = advancePhase(ended);
  rerender(surface(ended.events));
  expect(screen.getByTestId('gm-correction-status')).toHaveTextContent(
    'Not corrected. Choose an attack of this round on a unit still in the battle.',
  );

  const corrected = appendEvent(session, recorded(session, correction));
  rerender(surface(corrected.events));
  expect(screen.getByTestId('gm-correction-status')).toHaveTextContent(
    'Corrected. Every player sees the new value.',
  );
  expect(screen.getByRole('button', { name: 'Attack' })).toHaveTextContent(
    'Atlas → Marauder Shot · Miss',
  );
});

it.each([
  ['Attack', /^No attack to correct$/],
  ['Critical Hit', /^No critical hit to undo$/],
  ['Damage', /^Select a unit that has armor or troopers\./],
])('says once why there is nothing to correct: %s', async (kind, reason) => {
  const user = userEvent.setup();
  show(surface(battle().events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  await choose(user, screen.getByLabelText('Correction'), kind);
  expect(screen.getByText(reason)).toBe(
    screen.getByTestId('gm-correction-status'),
  );
  expect(screen.getByRole('button', { name: 'Correct' })).toBeDisabled();
});

it('leaves the check dim without a repeated message until a value changes', async () => {
  const user = userEvent.setup();
  show(surface(battle().events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  await choose(user, screen.getByLabelText('Correction'), 'Heat or Ammo');
  expect(screen.getByTestId('gm-correction-status')).toBeEmptyDOMElement();
  expect(screen.getByRole('button', { name: 'Correct' })).toBeDisabled();
});

it('uses the heading icon to switch corrections without repeating Position or the unit', async () => {
  const user = userEvent.setup();
  show(surface(battle().events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  const picker = screen.getByLabelText('Correction');
  await choose(user, picker, 'Position and Facing');
  const form = screen.getByRole('group', { name: 'Correct a Value' });
  const heading = form.querySelector('[data-battle-heading]')!;
  expect(heading).toContainElement(picker);
  expect(picker).toHaveAttribute('title', 'Position and Facing');
  expect(picker).toHaveTextContent(/^$/);
  expect(
    picker.querySelector('[data-icon-name="location"]'),
  ).toBeInTheDocument();
  expect(heading).toHaveTextContent(/^Position$/);
  expect(within(form).getByText('Atlas')).toBeVisible();
  const body = form.querySelector('[data-battle-scroll]')!;
  expect(body.previousElementSibling).toHaveAttribute('data-wheel-rim');
  expect(body).toContainElement(screen.getByLabelText('Hex'));
  expect(body).toContainElement(screen.getByLabelText('Facing'));
  await user.click(picker);
  expect(body).toContainElement(
    screen.getByRole('group', { name: 'Correction choices' }),
  );
});

it('says why the battle does not take a value', async () => {
  const user = userEvent.setup();
  show(surface(battle().events));
  await user.click(screen.getByRole('button', { name: 'Correct a Value' }));
  await choose(
    user,
    screen.getByLabelText('Correction'),
    'Position and Facing',
  );
  const column = screen.getByLabelText('Hex');
  expect(column).toHaveValue('');
  expect(column).toHaveAccessibleDescription(/^Current hex -?\d+,-?\d+$/);
  expect(column).toHaveAttribute('aria-describedby');
  await user.type(column, '40,0');
  expect(screen.getByTestId('gm-correction-status')).toHaveTextContent(
    'is not on the map',
  );
  expect(screen.getByRole('button', { name: 'Correct' })).toBeDisabled();
});

it('offers no correction to another player, and sends none while paused', async () => {
  const { events } = battle();
  const guest = show(surface(events, { playerId: 'pid_guest' }));
  expect(
    screen.queryByRole('button', { name: 'Correct a Value' }),
  ).not.toBeInTheDocument();
  guest.unmount();
  const host = show(surface(events));
  expect(
    screen.getByRole('button', { name: 'Correct a Value' }),
  ).toBeInTheDocument();
  // A pause closes Match Details, and the form with it.
  host.rerender(surface(events, { status: 'paused' }));
  expect(
    screen.queryByRole('button', { name: 'Correct a Value' }),
  ).not.toBeInTheDocument();
});

it('lets a host who only watches correct an open battle', async () => {
  const user = userEvent.setup();
  const { events } = battle();
  const { rerender } = show(surface(events, { spectator: true }));
  const details = within(screen.getByTestId('networked-surface-side'));
  await user.click(details.getByRole('button', { name: 'Correct a Value' }));
  expect(
    screen.queryByTestId('networked-gm-rewind-preview-btn'),
  ).not.toBeInTheDocument();
  await choose(user, screen.getByLabelText('Correction'), 'Heat or Ammo');
  await choose(user, screen.getByLabelText('Unit'), 'opponent-1');
  await user.clear(screen.getByLabelText('Heat'));
  await user.type(screen.getByLabelText('Heat'), '9');
  await user.click(screen.getByRole('button', { name: 'Correct' }));
  expect(toServerIntent(onSendGameIntent.mock.calls.flat()[0])).toEqual({
    kind: 'GmCorrection',
    correction: { family: 'heat', unitId: 'opponent-1', heat: 9 },
  });
  // Anybody else who watches has no form.
  rerender(surface(events, { spectator: true, playerId: 'pid_watcher' }));
  expect(
    screen.queryByRole('button', { name: 'Correct a Value' }),
  ).not.toBeInTheDocument();
});

it('lets a host who only watches take an open battle back, and nobody else who watches', async () => {
  const { events } = battle();
  const onPreviewRewind = jest.fn(
    async () => ({ kind: 'unavailable' }) as const,
  );
  const watching = { spectator: true, onPreviewRewind };
  const { rerender } = show(surface(events, watching));
  await userEvent.click(screen.getByRole('button', { name: 'Rewind Battle…' }));
  expect(onPreviewRewind).toHaveBeenCalled();
  expect(
    await screen.findByRole('dialog', { name: 'Rewind This Battle?' }),
  ).toBeVisible();
  rerender(surface(events, { ...watching, playerId: 'pid_watcher' }));
  expect(
    screen.queryByRole('button', { name: 'Rewind Battle…' }),
  ).not.toBeInTheDocument();
});
