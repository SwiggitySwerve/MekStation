/**
 * The battle log of a server's battle shows what the server delivered to this
 * viewer. Under fog, movement rejections that could name a hidden occupant's
 * hex show the safe copy, in the rows and in search; harmless reasons keep
 * their text. Inputs are never mutated.
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IWentBackTo } from '@/types/multiplayer/Protocol';

import { createDemoSession } from '@/__fixtures__/gameplay';
import { fogBattle } from '@/lib/battle-session/fogView/__tests__/fogBattle.test-helpers';
import {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  type IGameEvent,
  type IGameSession,
  type IMovementInvalidPayload,
} from '@/types/gameplay';
import {
  createGameEndedEvent,
  createPlayerDeviceChangedEvent,
  createPSRTriggeredEvent,
  createMoraleShiftedEvent,
  createInitiativeOrderSetEvent,
  createInitiativeRolledEvent,
  createPhaseChangedEvent,
  createAttackDeclaredEvent,
  createAttackResolvedEvent,
  createMovementInvalidEvent,
  createMovementLockedEvent,
  createAttackLockedEvent,
  createPhysicalAttackLockedEvent,
} from '@/utils/gameplay/gameEvents';
import { createGameSession, startGame } from '@/utils/gameplay/gameSessionCore';

jest.mock('@/components/gameplay/HexMapDisplay/HexMapDisplay', () => ({
  HexMapDisplay: (props: { readonly overlayChildren?: React.ReactNode }) => (
    <div>{props.overlayChildren}</div>
  ),
}));

import { ServerBattle } from '../ServerBattle';

const OWN = 'unit-player-1';
const ordersOwn = (unitId: string) => unitId === OWN;
const PATH_DETAIL =
  'Committed movement path passes through occupied hex (0, 2)';
const MP_DETAIL = 'Insufficient MP: needs 7, has 5';
const OMITTED_DETAIL = 'Unit already moved this phase (server-only copy)';
const SAFE_DETAIL =
  'Movement is not legal. Change the route or destination and try again.';

/** The battle screen around the log; without orders of their own, a watcher. */
function NetworkedBattleHistory({
  session,
  events,
  side,
  commands,
  wentBackTo,
}: {
  readonly session: IGameSession;
  readonly events: readonly IGameEvent[];
  readonly side?: GameSide | null;
  readonly commands?: (unitId: string) => boolean;
  readonly wentBackTo?: IWentBackTo;
}): React.ReactElement {
  return (
    <ServerBattle
      session={{ ...session, events }}
      activeUnitId={null}
      playerSide={GameSide.Player}
      watching={!commands && !side && <p>Watching</p>}
      commandedBy={(unitId) =>
        commands && !commands(unitId) ? 'Kim' : undefined
      }
      gate={{ available: true }}
      onOrder={jest.fn()}
      mode="hosted"
      details={null}
      wentBackTo={wentBackTo}
    />
  );
}

function startSession(fogOfWar: boolean): IGameSession {
  const demo = createDemoSession();
  return startGame(
    createGameSession({ ...demo.config, fogOfWar }, demo.units, {
      id: 'networked-history-game',
    }),
    GameSide.Player,
  );
}

function invalid(
  sequence: number,
  reason: IMovementInvalidPayload['reason'],
  details: string,
): IGameEvent {
  return createMovementInvalidEvent({
    gameId: 'networked-history-game',
    sequence,
    turn: 1,
    unitId: OWN,
    from: { q: 0, r: 5 },
    to: { q: 0, r: 1 },
    facing: Facing.North,
    movementType: MovementType.Walk,
    reason,
    details,
    mpCost: 3,
    heatGenerated: 1,
  });
}

interface IFixture {
  readonly session: IGameSession;
  readonly delivered: readonly IGameEvent[];
}

/**
 * The session holds one extra rejection the viewer was never delivered;
 * `delivered` is what the mirror passes as `events`.
 */
function fixture(fogOfWar: boolean): IFixture {
  const started = startSession(fogOfWar);
  let sequence = started.events.length;
  const delivered = [
    ...started.events,
    invalid(sequence++, 'DestinationOccupied', PATH_DETAIL),
    invalid(sequence++, 'InsufficientMP', MP_DETAIL),
  ];
  const omitted = invalid(sequence++, 'UnitAlreadyMoved', OMITTED_DETAIL);
  return {
    session: { ...started, events: [...delivered, omitted] },
    delivered,
  };
}

// Folded among the battle tools until they are opened.
const trigger = () => screen.getByTestId('event-log-toggle');
const rowsText = () =>
  screen
    .getAllByTestId('event-row')
    .map((row) => `${row.textContent} ${row.title}`)
    .join('\n');
const searchFor = (query: string) =>
  fireEvent.change(
    screen.getByRole('searchbox', { name: 'Search Event Log' }),
    { target: { value: query } },
  );
const matchCount = () =>
  screen.getByTestId('event-log-search-count').textContent;

describe('the log of a battle on a server', () => {
  it.each(['Bea', 'Passed', 'Initiative 5 vs 3'])(
    'records one public device change for %s under fog',
    (name) => {
      const session = startSession(true);
      const note = createPlayerDeviceChangedEvent(session, name);
      render(
        <NetworkedBattleHistory
          session={session}
          events={[...session.events, note]}
        />,
      );
      fireEvent.click(trigger());
      const text = `${name} switched devices. They kept their seat`;
      const rows = screen
        .getAllByTestId('event-row')
        .filter((row) => row.dataset.eventId === note.id);
      expect(rows).toHaveLength(1);
      const [row] = rows;
      expect(row).not.toHaveAttribute('data-unit-id');
      expect(row).toHaveAttribute(
        'title',
        `${text}. Their seat moved with them`,
      );
      expect(row.textContent?.trim()).toBe(text);
      expect(row.querySelector('.sr-only')).toBeNull();
      // The name stands out like the actor of any other row, with no side.
      const actor = within(row).getByText(name, { exact: true });
      expect(actor).toHaveClass('font-semibold');
      expect(actor).not.toHaveAttribute('style');
      for (const query of [
        `${name} switched devices`,
        'kept their seat',
        'seat moved',
      ]) {
        searchFor(query);
        expect(matchCount()).toBe('1 of 1');
      }
    },
  );

  it('renders an icon-only, collapsed trigger that opens its own drawer', () => {
    const { session, delivered } = fixture(true);
    render(
      <NetworkedBattleHistory
        session={session}
        events={delivered}
        commands={ordersOwn}
      />,
    );
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    expect(trigger().textContent).toBe('');
    expect(trigger()).toHaveAttribute(
      'title',
      `Search battle history (${delivered.length} events so far)`,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(trigger());
    expect(screen.getByRole('dialog', { name: 'Event Log' })).toHaveAttribute(
      'open',
    );
    expect(trigger()).toHaveAttribute('aria-expanded', 'true');
  });

  it.each([
    [GameSide.Player, true],
    [null, false],
  ])(
    'still says after the battle what the side found itself (%s: %s)',
    (side, told) => {
      const events = fogBattle();
      render(
        <NetworkedBattleHistory
          session={{ ...startSession(true), events }}
          events={events}
          side={side}
        />,
      );
      fireEvent.click(trigger());
      searchFor('Found');
      expect(matchCount()).toMatch(told ? /[1-9]/ : /^0|No/);
    },
  );

  it('makes distinct morale shifts and the final result searchable from delivered data', () => {
    const session = startSession(true);
    const shift = {
      gameId: session.id,
      phase: GamePhase.WeaponAttack,
      turn: 1,
      from: 'STEADY',
      to: 'SHAKEN',
      side: GameSide.Opponent,
      cause: 'own unit destroyed',
    } as const;
    const events = [
      createMoraleShiftedEvent({ ...shift, sequence: 11 }),
      createMoraleShiftedEvent({
        ...shift,
        sequence: 12,
        from: 'SHAKEN',
        to: 'BROKEN',
        cause: 'heaviest unit lost',
      }),
      createMoraleShiftedEvent({
        ...shift,
        sequence: 13,
        side: GameSide.Player,
        to: 'CONFIDENT',
        cause: 'enemy unit destroyed',
      }),
      createGameEndedEvent(
        session.id,
        14,
        1,
        GamePhase.WeaponAttack,
        GameSide.Player,
        'destruction',
      ),
    ];
    render(<NetworkedBattleHistory session={session} events={events} />);
    fireEvent.click(trigger());
    expect(screen.getAllByTestId('event-row')).toHaveLength(4);
    expect(rowsText()).toContain(
      'Opponent morale · Steady → Shaken (own unit destroyed)',
    );
    expect(rowsText()).toContain(
      'Opponent morale · Shaken → Broken (heaviest unit lost)',
    );
    expect(rowsText()).toContain(
      'Player morale · Steady → Confident (enemy unit destroyed)',
    );
    expect(rowsText()).toContain('Player wins (destruction)');
    searchFor('Opponent morale');
    expect(matchCount()).toBe('1 of 2');
    searchFor('heaviest unit');
    expect(matchCount()).toBe('1 of 1');
  });

  it('finds only the piloting checks delivered to the viewer', () => {
    const session = startSession(true);
    const check = {
      gameId: session.id,
      phase: GamePhase.Movement,
      turn: 1,
      additionalModifier: 1,
      triggerSource: 'damage',
    };
    const delivered = createPSRTriggeredEvent({
      ...check,
      unitId: OWN,
      sequence: 11,
      reason: 'Gyro hit',
    });
    const omitted = createPSRTriggeredEvent({
      ...check,
      unitId: 'enemy',
      sequence: 12,
      reason: 'Hip actuator destroyed',
    });
    render(
      <NetworkedBattleHistory
        session={{
          ...session,
          events: [...session.events, delivered, omitted],
        }}
        events={[delivered]}
      />,
    );
    fireEvent.click(trigger());
    searchFor('Gyro hit');
    expect(matchCount()).toBe('1 of 1');
    searchFor('Hip actuator');
    expect(matchCount()).toMatch(/no matches/i);
    expect(rowsText()).not.toContain('Hip actuator');
  });

  it('shows where the game master went back to, before what was played since', () => {
    const session = startSession(false);
    const { rerender } = render(
      <NetworkedBattleHistory session={session} events={session.events} />,
    );
    fireEvent.click(trigger());
    expect(rowsText()).not.toContain('Back to');
    const order = (sequence: number, second: string): IGameEvent => ({
      ...invalid(sequence, 'InsufficientMP', `Needs ${sequence}`),
      timestamp: `2099-01-01T00:00:${second}.000Z`,
    });
    rerender(
      <NetworkedBattleHistory
        session={session}
        events={[...session.events, order(20, '10'), order(21, '30')]}
        commands={ordersOwn}
        wentBackTo={{
          turn: 1,
          phase: GamePhase.Movement,
          at: '2099-01-01T00:00:20.000Z',
        }}
      />,
    );
    // The newest line comes first.
    const [newest, line, before] = screen.getAllByTestId('event-row');
    expect(newest).toHaveTextContent('Needs 21');
    expect(line).toHaveTextContent('Back to Round 1, Movement (GM)');
    expect(line).toHaveAttribute(
      'title',
      'The game master went back to Round 1, Movement.',
    );
    expect(line.querySelector('[data-icon-name="undo"]')).not.toBeNull();
    expect(before).toHaveTextContent('Needs 20');
    searchFor('back to round 1');
    expect(matchCount()).toBe('1 of 1');
  });

  it('names the side that goes first', () => {
    const session = startSession(false);
    render(
      <NetworkedBattleHistory
        session={session}
        events={[
          createInitiativeOrderSetEvent(
            session.id,
            10,
            1,
            GameSide.Player,
            GameSide.Opponent,
          ),
          createInitiativeOrderSetEvent(
            session.id,
            18,
            2,
            GameSide.Player,
            GameSide.Player,
          ),
        ]}
      />,
    );
    fireEvent.click(trigger());
    const text = rowsText();
    expect(text).toContain('Opponent goes first');
    expect(text).toContain('Player goes first');
    searchFor('goes first');
    expect(matchCount()).toMatch(/of 2/);
  });

  it.each([{}, { playerModifier: 0, playerTotal: 7 }])(
    'keeps apparent ties out of the title and search under fog with %j',
    (shown) => {
      const session = startSession(true);
      const roll = createInitiativeRolledEvent(
        session.id,
        30,
        1,
        7,
        7,
        GameSide.Opponent,
        GameSide.Player,
      );
      const order = createInitiativeOrderSetEvent(
        session.id,
        31,
        1,
        GameSide.Opponent,
        GameSide.Player,
      );
      render(
        <NetworkedBattleHistory
          session={session}
          events={[
            ...session.events,
            { ...roll, payload: { ...roll.payload, ...shown } },
            order,
          ]}
        />,
      );
      fireEvent.click(trigger());
      const [row] = screen.getAllByTestId('event-row');
      expect(row).toHaveAttribute(
        'title',
        'Initiative: Player 7 vs Opponent 7. Opponent wins.',
      );
      expect(row).toHaveTextContent('Opponent wins · Player goes first');
      searchFor('wins the tie');
      expect(matchCount()).toBe('No Matches');
    },
  );

  it('distinguishes tied initiative from equal dice with unequal modifiers', () => {
    const session = startSession(false);
    const roll = (seq: number, player: number, bonus: number) =>
      createInitiativeRolledEvent(
        session.id,
        seq,
        1,
        player,
        9,
        GameSide.Player,
        GameSide.Opponent,
        { playerModifier: bonus, opponentModifier: 0 },
      );
    render(
      <NetworkedBattleHistory
        session={session}
        events={[
          ...session.events,
          roll(30, 9, 0),
          roll(31, 9, 1),
          roll(32, 7, 2),
        ]}
      />,
    );
    fireEvent.click(trigger());
    expect(rowsText()).toContain(
      'Player 9 vs Opponent 9. Player wins the tie.',
    );
    expect(rowsText()).toContain(
      'Player 9 + 1 = 10 vs Opponent 9. Player wins.',
    );
    expect(rowsText()).toContain(
      'Player 7 + 2 = 9 vs Opponent 9. Player wins the tie.',
    );
    searchFor('wins the tie');
    expect(matchCount()).toMatch(/of 2/);
  });

  it('searches readable shot results using weapon names from delivered declarations alone', () => {
    const { session, delivered } = fixture(true);
    const sequence = session.events.length;
    const weaponId = 'mount-01';
    const declaration = (name: string) =>
      createAttackDeclaredEvent(
        session.id,
        sequence,
        1,
        OWN,
        'target',
        [weaponId],
        7,
        [],
        [{ weaponId, weaponName: name, damage: 5, heat: 3 }],
      );
    const hit = createAttackResolvedEvent(
      session.id,
      sequence + 1,
      1,
      OWN,
      'target',
      weaponId,
      9,
      7,
      true,
      'right_torso',
      5,
    );
    const mirror = {
      ...session,
      events: [...session.events, declaration('Private cannon'), hit],
    };
    const { rerender } = render(
      <NetworkedBattleHistory session={mirror} events={[...delivered, hit]} />,
    );
    fireEvent.click(trigger());
    expect(rowsText()).not.toContain('Private cannon');
    searchFor('Private cannon');
    expect(matchCount()).toBe('No Matches');
    searchFor('');
    rerender(
      <NetworkedBattleHistory
        session={mirror}
        events={[...delivered, declaration('Medium Laser'), hit]}
      />,
    );
    expect(rowsText()).toContain(
      'Medium Laser hit (rolled 9, needed 7+): 5 damage to Right Torso',
    );
    searchFor('Medium Laser HIT');
    expect(matchCount()).not.toBe('No Matches');
    searchFor('right_torso');
    expect(matchCount()).toBe('No Matches');
  });

  it('uses the declaring unit to resolve identical mount ids, even with a late reveal', () => {
    const { session } = fixture(false);
    const enemy = 'unit-opponent-1';
    const declare = (seq: number, id: string, name: string) =>
      createAttackDeclaredEvent(
        session.id,
        seq,
        1,
        id,
        'target',
        ['mount-0'],
        7,
        [],
        [{ weaponId: 'mount-0', weaponName: name, damage: 5, heat: 3 }],
      );
    const hit = (seq: number, id: string, roll: number) =>
      createAttackResolvedEvent(
        session.id,
        seq,
        1,
        id,
        'target',
        'mount-0',
        roll,
        7,
        true,
        'right_arm',
        5,
      );
    const events = [
      declare(1, OWN, 'Medium Laser'),
      hit(2, OWN, 9),
      hit(3, enemy, 11),
    ];
    const { rerender } = render(
      <NetworkedBattleHistory session={session} events={events} />,
    );
    fireEvent.click(trigger());
    expect(rowsText()).toContain('Medium Laser hit (rolled 9, needed 7+)');
    expect(rowsText()).not.toContain('Medium Laser hit (rolled 11, needed 7+)');
    rerender(
      <NetworkedBattleHistory
        session={session}
        events={[...events, declare(4, enemy, 'AC/20')]}
      />,
    );
    expect(rowsText()).toContain('Medium Laser hit (rolled 9, needed 7+)');
    expect(rowsText()).toContain('AC/20 hit (rolled 11, needed 7+)');
    searchFor('AC/20');
    expect(matchCount()).toBe('1 of 1');
  });

  it('masks occupancy-disclosing rejections under fog and keeps harmless reasons', () => {
    const { session, delivered } = fixture(true);
    render(
      <NetworkedBattleHistory
        session={session}
        events={delivered}
        commands={ordersOwn}
      />,
    );
    fireEvent.click(trigger());
    const text = rowsText();
    expect(text).not.toMatch(/occupied/i);
    expect(text).not.toContain('(0, 2)');
    expect(text).toContain(SAFE_DETAIL);
    expect(text).toContain(MP_DETAIL);
  });

  it('gives search no hidden-occupant hint under fog', () => {
    const { session, delivered } = fixture(true);
    render(
      <NetworkedBattleHistory
        session={session}
        events={delivered}
        commands={ordersOwn}
      />,
    );
    fireEvent.click(trigger());
    searchFor('occupied');
    expect(matchCount()).toBe('No Matches');
    searchFor('(0, 2)');
    expect(matchCount()).toBe('No Matches');
    searchFor('Insufficient MP');
    expect(matchCount()).not.toBe('No Matches');
  });

  it('shows only the delivered events, never extra session events', () => {
    const { session, delivered } = fixture(true);
    render(
      <NetworkedBattleHistory
        session={session}
        events={delivered}
        commands={ordersOwn}
      />,
    );
    fireEvent.click(trigger());
    expect(rowsText()).not.toContain(OMITTED_DETAIL);
    searchFor('server-only');
    expect(matchCount()).toBe('No Matches');
  });

  it('names actors from the session units', () => {
    const { session, delivered } = fixture(true);
    render(
      <NetworkedBattleHistory
        session={session}
        events={delivered}
        commands={ordersOwn}
      />,
    );
    fireEvent.click(trigger());
    const own = session.units.find((unit) => unit.id === OWN);
    expect(own).toBeDefined();
    expect(rowsText()).toContain(own?.name || own?.unitRef || OWN);
  });

  it('shows raw rejection text with fog off', () => {
    const { session, delivered } = fixture(false);
    render(
      <NetworkedBattleHistory
        session={session}
        events={delivered}
        commands={ordersOwn}
      />,
    );
    fireEvent.click(trigger());
    expect(rowsText()).toContain(PATH_DETAIL);
    expect(rowsText()).not.toContain(OMITTED_DETAIL);
  });

  it("keeps another player's refused moves out, and a spectator's log free of all", () => {
    const { session, delivered } = fixture(false);
    const { rerender } = render(
      <NetworkedBattleHistory
        session={session}
        events={delivered}
        commands={(unitId) => unitId !== OWN}
      />,
    );
    fireEvent.click(trigger());
    expect(rowsText()).not.toContain('Movement blocked');
    rerender(<NetworkedBattleHistory session={session} events={delivered} />);
    expect(rowsText()).not.toContain('Movement blocked');
  });

  it('never mutates the session or the delivered events', () => {
    const { session, delivered } = fixture(true);
    const before = JSON.stringify({ session, delivered });
    const { rerender } = render(
      <NetworkedBattleHistory
        session={session}
        events={delivered}
        commands={ordersOwn}
      />,
    );
    fireEvent.click(trigger());
    searchFor('MP');
    rerender(
      <NetworkedBattleHistory
        session={session}
        events={delivered}
        commands={ordersOwn}
      />,
    );
    expect(JSON.stringify({ session, delivered })).toBe(before);
  });
});
