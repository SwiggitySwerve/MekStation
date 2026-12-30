/**
 * Every order the old board of a v2.1.3 hosted match offered, given through
 * the controls of the current battle screen and accepted by the current host.
 */
import { waitFor } from '@testing-library/react';

import { CryptoDiceRoller } from '@/lib/multiplayer/server/CryptoDiceRoller';
import { SeededDiceRoller } from '@/lib/multiplayer/server/RollCapture';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
  GameStatus,
  LockState,
} from '@/types/gameplay';

import {
  closeMatches,
  openMatch,
  reduceMotion,
  resize,
  savedMatch,
  servePublicFolder,
  settle,
  type IOpenMatch,
  type Seat,
} from './oldHostedMatch.test-helpers';

const layout = [window.innerWidth, window.innerHeight] as const;
let dice: jest.SpiedFunction<CryptoDiceRoller['d6']>;
beforeAll(servePublicFolder);
beforeEach(() => {
  // A random fall can explode the Marauder's ammo and end the match before initiative.
  dice = jest
    .spyOn(CryptoDiceRoller.prototype, 'd6')
    .mockImplementation(new SeededDiceRoller(new SeededRandom(1)).asD6Roller());
  reduceMotion();
  resize(1280, 900);
});
afterEach(async () => {
  dice.mockRestore();
  await closeMatches();
  resize(...layout);
});

/** How many events the server holds at that moment. */
const AT = {
  initiative: 95,
  movement: 98,
  weapons: 119,
  melee: 190,
  heat: 194,
  end: 225,
} as const;
const pairs = savedMatch('pairs');
const ANN = 'pid_Ann2222222222222222222';
const BEA = 'pid_Bea2222222222222222222';
const CAS = 'pid_Cas2222222222222222222';
const ATLAS = ['player-1-atlas-as7-d', 'player-2-atlas-as7-d'] as const;
const MARAUDER = [
  'opponent-1-marauder-mad-3r',
  'opponent-2-marauder-mad-3r',
] as const;
const PASS = '[data-testid="compact-pass"] button';
const kinds = (seat: Seat) => seat.sent.map(({ kind }) => kind);

async function pair(moment: keyof typeof AT) {
  const match = await openMatch(pairs, AT[moment]);
  return { ...match, ann: match.seats[ANN], bea: match.seats[BEA] };
}

/** The server took every order: none left a refusal on the screen. */
function expectNoRefusal(...seats: Seat[]) {
  for (const seat of seats)
    expect(seat.root.textContent).not.toMatch(/refused|rejected|not allowed/i);
}

async function walk(match: IOpenMatch, seat: Seat, unitId: string) {
  await seat.click('[data-testid^="budget-option-walk"]');
  const { position } = match.unit(unitId);
  const hex = seat.root.querySelector(
    [
      [1, -1],
      [1, 0],
      [0, 1],
      [-1, 1],
      [-1, 0],
      [0, -1],
    ]
      .map(
        ([q, r]) =>
          `[data-testid="movement-band-walk-${position.q + q}-${position.r + r}"]`,
      )
      .join(','),
  );
  return { position, hex };
}

async function openDetails(seat: Seat) {
  await seat.clickId('compact-menu');
  await seat.click('button[aria-label="Match Details"]');
}

describe('a v2.1.3 match on the current screen', () => {
  it.each(Object.entries(AT))('opens at %s', async (_moment, count) => {
    const { seats } = await openMatch(pairs, count);
    for (const seat of Object.values(seats))
      expect(seat.byId('desktop-battle')).toBeInTheDocument();
  });

  it('stands a fallen unit up', async () => {
    const { seats, recorded, unit, state } = await openMatch(
      savedMatch('fog'),
      69,
    );
    const bea = seats[BEA];
    expect(unit(MARAUDER[0]).prone).toBe(true);
    await bea.click('[data-testid^="budget-option-walk"]');
    await bea.clickId('posture-action-STAND_UP');
    await bea.clickId('movement-lock-in-btn');
    await waitFor(() =>
      expect(recorded(GameEventType.PSRResolved)).toHaveLength(1),
    );
    expect(state().phase).toBe(GamePhase.Movement);
    expectNoRefusal(bea);
  });

  it('moves the second unit before the first', async () => {
    const match = await pair('movement');
    const { bea, unit, recorded } = match;
    await bea.tap(MARAUDER[1]);
    const { position } = await walk(match, bea, MARAUDER[1]);
    await bea.clickId(`hex-${position.q}-${position.r + 1}`);
    await bea.clickId('movement-lock-in-btn');
    await waitFor(() => expect(kinds(bea)).toHaveLength(1));
    expect(recorded(GameEventType.MovementDeclared, MARAUDER[1])).toHaveLength(
      1,
    );
    expect(unit(MARAUDER[1]).position).toEqual({
      q: position.q,
      r: position.r + 1,
    });
    expect(unit(MARAUDER[1]).lockState).toBe(LockState.Locked);
    expect(unit(MARAUDER[0]).lockState).not.toBe(LockState.Locked);
    expectNoRefusal(bea);
  });

  it('fires at one enemy as the old board did', async () => {
    const { bea, recorded, unit } = await pair('weapons');
    await bea.clickId('lock-facing');
    if (bea.byId('target-list-toggle')) await bea.clickId('target-list-toggle');
    await bea.click('[data-testid="compact-targets"] button');
    await bea.clickId('volley-fire-button');
    await waitFor(() =>
      expect(
        recorded(GameEventType.AttackDeclared, MARAUDER[0]).length,
      ).toBeGreaterThan(0),
    );
    // The plain attack of that time, which carries no choices of today.
    expect(bea.sent).toEqual([
      {
        kind: 'Attack',
        attackerId: MARAUDER[0],
        targetId: expect.stringContaining('atlas'),
        weaponIds: expect.any(Array),
      },
    ]);
    expect(unit(MARAUDER[0]).lockState).toBe(LockState.Locked);
    expectNoRefusal(bea);
  });

  it('holds fire without a Pass, unit by unit, and then ends the phase', async () => {
    const { bea, unit, state } = await pair('weapons');
    const acting = () => bea.byId('compact-unit')?.getAttribute('aria-label');
    await bea.clickId('volley-hold-fire-button');
    expect(bea.sent).toEqual([]);
    expect(unit(MARAUDER[0]).lockState).not.toBe(LockState.Locked);
    expect(acting()).toBe(`Inspect ${MARAUDER[1]}`);
    // The unit set aside can still be picked.
    await bea.tap(MARAUDER[0]);
    expect(acting()).toBe(`Inspect ${MARAUDER[0]}`);
    await bea.clickId('volley-hold-fire-button');
    if (!bea.byId('sp-advance-phase-button'))
      await bea.clickId('volley-hold-fire-button');
    await bea.clickId('sp-advance-phase-button');
    await waitFor(() => expect(state().phase).toBe(GamePhase.PhysicalAttack));
    expect(kinds(bea)).toEqual(['AdvancePhase']);
  });

  // An old match records no special gear, so these are the only system orders
  // the old board ever offered in one.
  it.each([
    ['facing.order.shut-down', 'UnitOrder'],
    ['facing.switch-equipment.dump-ammo', 'SwitchEquipment'],
  ])('gives the system order %s', async (command, kind) => {
    const { bea } = await pair('movement');
    await bea.click(`[data-testid^="command-btn-${command}"]`);
    await bea.click('[data-order-confirmation] button:last-of-type');
    await waitFor(() => expect(kinds(bea)).toEqual([kind]));
    expectNoRefusal(bea);
  });

  it.each(['movement', 'melee'] as const)(
    'ends the phase in the place of Pass at %s',
    async (moment) => {
      const { bea, ann, state } = await pair(moment);
      const { phase } = state();
      await bea.click(PASS);
      await waitFor(() => expect(state().phase).not.toBe(phase));
      expect(kinds(bea)).toEqual(['AdvancePhase']);
      expectNoRefusal(ann, bea);
    },
  );

  it.each(['initiative', 'heat', 'end'] as const)('ends %s', async (moment) => {
    const { ann, state } = await pair(moment);
    const { phase } = state();
    await ann.clickId('sp-advance-phase-button');
    await waitFor(() => expect(state().phase).not.toBe(phase));
    expect(kinds(ann)).toEqual(['AdvancePhase']);
  });

  it('attacks hand to hand', async () => {
    const { bea, recorded } = await pair('melee');
    await bea.clickId('compact-orders');
    await bea.click('button[data-testid^="physical-attack-target-"]');
    await bea.click(
      '[data-testid^="physical-attack-preview-toggle-"]:not([disabled])',
    );
    expect(kinds(bea)).toEqual([]);
    await bea.clickId('physical-forecast-confirm-button');
    await waitFor(() =>
      expect(
        recorded(GameEventType.PhysicalAttackDeclared, MARAUDER[0]).length,
      ).toBeGreaterThan(0),
    );
    expect(kinds(bea)).toHaveLength(1);
    expectNoRefusal(bea);
  });

  it('gives no orders while the other side is up', async () => {
    const { ann } = await pair('movement');
    await ann.tap(ATLAS[0]);
    expect(ann.byId('sp-advance-phase-button')).toBeDisabled();
    expect(ann.find(PASS)).toBeNull();
    expect(ann.find('[data-testid^="budget-option-walk"]')).toBeNull();
  });

  it('gives no orders to a unit of a teammate', async () => {
    const match = await openMatch(savedMatch('team'), AT.movement);
    const { commandedBy } = { commandedBy: match.seats };
    expect(Object.keys(commandedBy)).toHaveLength(4);
    const seat = match.seats[CAS];
    const up = MARAUDER.filter((id) => seat.byId(`unit-token-${id}`));
    expect(up).toHaveLength(2);
    const own = seat.byId('compact-unit')?.getAttribute('aria-label');
    for (const id of up) await seat.tap(id);
    expect(seat.byId('compact-unit')?.getAttribute('aria-label')).toBe(own);
  });

  it('ejects the picked unit', async () => {
    const { bea, unit } = await pair('movement');
    await bea.tap(MARAUDER[1]);
    await openDetails(bea);
    await bea.clickId('eject-button');
    await bea.clickId('eject-button-confirm');
    await waitFor(() => expect(kinds(bea)).toEqual(['Eject']));
    expect(
      unit(MARAUDER[1]).pilotConscious === false ||
        unit(MARAUDER[1]).destroyed ||
        unit(MARAUDER[1]).hasEjected,
    ).toBe(true);
    expectNoRefusal(bea);
  });

  it('concedes', async () => {
    const { ann, state } = await pair('movement');
    await openDetails(ann);
    await ann.clickId('concede-button');
    await ann.clickId('concede-button-confirm');
    await waitFor(() => expect(state().status).toBe(GameStatus.Completed));
    expect(kinds(ann)).toEqual(['Concede']);
  });

  it('concedes for a side of two only when both agree', async () => {
    const { seats, state } = await openMatch(savedMatch('team'), AT.movement);
    const [ann, bea] = [seats[ANN], seats[BEA]];
    await openDetails(ann);
    await ann.clickId('concede-button');
    await ann.clickId('concede-button-confirm');
    await bea.click(
      '[data-testid="concession-notice"] [data-testid="concede-button"]',
    );
    expect(state().status).toBe(GameStatus.Active);
    await bea.clickId('concede-button-confirm');
    await waitFor(() => expect(state().status).toBe(GameStatus.Completed));
  });

  it('keeps units out of sight unseen and out of reach', async () => {
    const { seats, host, state } = await openMatch(savedMatch('fog'), 97);
    const bea = seats[BEA];
    expect(state().phase).toBe(GamePhase.WeaponAttack);
    // Both sides have walked apart: more than ten hexes lie between them. Only
    // where the enemy was last seen is known.
    for (const id of ATLAS)
      expect(bea.byId(`unit-token-${id}`)).toHaveAttribute(
        'data-fog-status',
        'lastKnown',
      );
    expect(bea.find('[data-testid="compact-targets"] button')).toBeNull();
    const aim = (choices: object, intentId: string) =>
      host.handleIntent(
        {
          kind: 'Intent',
          matchId: host.matchId,
          ts: new Date().toISOString(),
          playerId: BEA,
          intentId,
          intent: {
            kind: 'Attack',
            attackerId: MARAUDER[0],
            targetId: ATLAS[0],
            weaponIds: ['marauder-mad-3r-ppc-1'],
            ...choices,
          },
        },
        'bea',
        BEA,
      );
    const before = host.getSessionForTests().events.length;
    for (const answer of [
      await aim({}, 'plain'),
      await aim({ secondaryFacing: 2 }, 'turned'),
    ])
      expect(answer).toContainEqual(
        expect.objectContaining({ kind: 'Error', code: 'INVALID_INTENT' }),
      );
    expect(host.getSessionForTests().events).toHaveLength(before);
  });
});
