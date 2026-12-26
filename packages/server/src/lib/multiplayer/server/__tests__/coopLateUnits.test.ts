/** A co-op player whose units all arrive later: the others play on meanwhile. */
import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { CrewBattle, refusals } from './coopUnitControl.test-helpers';

// The browser match log does not exist on the server.
jest.mock('@/lib/p2p/matchLogStorage', () => {
  const actual = jest.requireActual<typeof import('@/lib/p2p/matchLogStorage')>(
    '@/lib/p2p/matchLogStorage',
  );
  return {
    ...actual,
    matchLogStorage: {
      ...actual.matchLogStorage,
      appendEvent: jest.fn(async () => undefined),
    },
  };
});

const LATE = ['unit-guest', 'unit-guest-2'];
let battle: CrewBattle;

afterEach(async () => {
  jest.useRealTimers();
  await battle.dispose();
  jest.restoreAllMocks();
});

/** Every unit that had to act until this turn began. */
async function playUntilTurn(turn: number): Promise<Set<string>> {
  const acted = new Set<string>();
  for (let step = 0; step < 40 && battle.state.turn < turn; step += 1) {
    await battle.passUntil(() => {
      if (battle.activeUnitId) acted.add(battle.activeUnitId);
      return battle.activeUnitId === null;
    });
    await battle.nextPhase('host');
  }
  expect(battle.state.turn).toBe(turn);
  return acted;
}

const open = async (authority: boolean) => {
  battle = await CrewBattle.open({
    authority,
    arrivals: { 'unit-guest': 2, 'unit-guest-2': 2 },
  });
  jest.useFakeTimers({
    doNotFake: [
      'Date',
      'hrtime',
      'nextTick',
      'performance',
      'queueMicrotask',
      'setImmediate',
      'clearImmediate',
      'setInterval',
      'clearInterval',
    ],
  });
};

describe.each([true, false])('late co-op units, journal=%s', (authority) => {
  it('do not hold up the turns, and obey their player on arrival', async () => {
    await open(authority);
    const early = await playUntilTurn(2);
    for (const unitId of LATE) expect(early).not.toContain(unitId);
    await battle.untilActive('unit-guest');
    expect(battle.commander('unit-guest')).toBe('guest');
    expect(refusals(await battle.pass('guest', 'unit-guest'))).toEqual([]);
  });

  it('obey their player who closed the page and came back in time', async () => {
    await open(authority);
    await battle.drop('guest');
    await battle.join('guest');
    expect(battle.host.isPausedForReconnect()).toBe(false);
    await battle.untilActive('unit-guest');
    expect(battle.state.turn).toBe(2);
    expect(refusals(await battle.pass('guest', 'unit-guest'))).toEqual([]);
  });

  it('obey their player who stayed away past the reconnect time', async () => {
    await open(authority);
    await battle.lose('guest');
    expect(battle.host.isPausedForReconnect()).toBe(false);
    await battle.join('guest');
    await battle.untilActive('unit-guest');
    expect(battle.state.turn).toBe(2);
    expect(battle.commander('unit-guest')).toBe('guest');
    expect(refusals(await battle.pass('guest', 'unit-guest'))).toEqual([]);
  });

  it('go to the host while their player is away when they arrive', async () => {
    await open(authority);
    await battle.lose('guest');
    await battle.untilActive('unit-guest');
    expect(battle.commander('unit-guest')).toBe('host');
    expect(refusals(await battle.pass('host', 'unit-guest'))).toEqual([]);
  });

  it('still arrive after the server restarted', async () => {
    await open(authority);
    await battle.restart();
    for (const playerId of ['host', 'guest', 'ally'])
      await battle.join(playerId);
    await battle.untilActive('unit-guest');
    expect(battle.state.turn).toBe(2);
    expect(refusals(await battle.pass('guest', 'unit-guest'))).toEqual([]);
  });
});
