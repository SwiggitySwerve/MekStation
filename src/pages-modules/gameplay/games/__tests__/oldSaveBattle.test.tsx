/**
 * A battle saved by release v2.1.3 (six phases, no `sequencedTurns`), opened
 * and played on the current battle screen.
 *
 * `fixtures/battle-v2.1.3.saved` was written by that release's own engine and
 * match log. The log only grows, so its first N events are the save of a tab
 * closed at that moment.
 */
import '@/lib/p2p/localBattleHost';
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
} from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';

import type { IGameEvent } from '@/types/gameplay';

import { matchLogStorage } from '@/lib/p2p/matchLogStorage';
import GameSessionPage from '@/pages-modules/gameplay/games/GameSessionPage';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
} from '@/types/gameplay';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T,>(value: T): T => deserialize(serialize(value)),
    configurable: true,
  });
}

const mockRouter = {
  query: {} as Record<string, string>,
  asPath: '',
  push: jest.fn(),
  replace: jest.fn(),
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));

interface ISavedBattle {
  readonly matchId: string;
  readonly databaseVersion: number;
  readonly events: readonly IGameEvent[];
}
const saved = JSON.parse(
  readFileSync(join(__dirname, 'fixtures/battle-v2.1.3.saved'), 'utf8'),
) as ISavedBattle;

/** How many events the save holds when the player comes back at that moment. */
const AT = {
  initiative: 53,
  movement: 56,
  weapons: 64,
  melee: 109,
  heat: 122,
  end: 134,
  proneEnemy: 146,
} as const;

const store = () => useGameplayStore.getState();
const session = () => {
  const current = store().session;
  if (!current) throw new Error('No battle is open');
  return current;
};
const state = () => session().currentState;
const active = () => getActivePhaseUnitId(session());
const find = (selector: string) =>
  document.querySelector<HTMLButtonElement>(selector);
const byId = (id: string) => find(`[data-testid="${id}"]`);
const settle = (ms = 40) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const recorded = (type: GameEventType, actorId?: string | null) =>
  session()
    .events.slice(opened)
    .filter(
      (event) =>
        event.type === type &&
        (actorId === undefined || event.actorId === actorId),
    );
let opened = 0;

async function click(selector: string) {
  await waitFor(() => {
    const control = find(selector);
    if (!control) throw new Error(`${selector} is not on the screen`);
    if (control.disabled) throw new Error(`${selector} is disabled`);
  });
  fireEvent.click(find(selector)!);
  await settle();
}
const clickId = (id: string) => click(`[data-testid="${id}"]`);
const pressEnter = async () => {
  fireEvent.keyDown(document.body, { key: 'Enter', code: 'Enter' });
  await settle(150);
};

function request<T>(pending: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    pending.onsuccess = () => resolve(pending.result);
    pending.onerror = () => reject(pending.error);
  });
}

/** The match log as v2.1.3 leaves it in the browser: version 2, two stores. */
async function storeOldSave(count: number) {
  matchLogStorage.close();
  Object.defineProperty(globalThis, 'indexedDB', {
    value: new IDBFactory(),
    configurable: true,
    writable: true,
  });
  const open = indexedDB.open('mekstation-match-log', saved.databaseVersion);
  open.onupgradeneeded = () => {
    const events = open.result.createObjectStore('matchEvents', {
      keyPath: ['matchId', 'sequence'],
    });
    events.createIndex('byMatchId', 'matchId');
    events.createIndex('bySavedAt', 'savedAt');
    const matches = open.result.createObjectStore('matches', {
      keyPath: 'matchId',
    });
    matches.createIndex('byStatus', 'status');
    matches.createIndex('byLastActivity', 'lastActivity');
  };
  const db = await request(open);
  const write = db.transaction(['matchEvents', 'matches'], 'readwrite');
  const written = new Promise<void>((resolve, reject) => {
    write.oncomplete = () => resolve();
    write.onerror = () => reject(write.error);
  });
  const kept = saved.events.slice(0, count);
  for (const event of kept)
    write.objectStore('matchEvents').put({
      matchId: saved.matchId,
      sequence: event.sequence,
      event,
      savedAt: event.timestamp,
    });
  write.objectStore('matches').put({
    matchId: saved.matchId,
    hostPeerId: null,
    guestPeerId: null,
    status: 'active',
    lastActivity: kept[kept.length - 1].timestamp,
  });
  await written;
  db.close();
}

async function openPage() {
  render(<GameSessionPage />);
  await waitFor(() => expect(store().session).not.toBeNull(), {
    timeout: 15000,
  });
  await settle(200);
  opened = session().events.length;
}

async function openAt(count: number, query: Record<string, string> = {}) {
  await storeOldSave(count);
  mockRouter.query = { id: saved.matchId, ...query };
  mockRouter.asPath = `/gameplay/games/${saved.matchId}`;
  await openPage();
  expect(store().error).toBeNull();
  expect(session().events).toHaveLength(count);
  expect(state().sequencedTurns).toBeFalsy();
}

/** Closes the tab and opens the same battle again from storage. */
async function reload() {
  await matchLogStorage.flushPendingWrites();
  cleanup();
  store().reset();
  useAnimationQueue.getState().reset();
  await openPage();
}

/** The page selects the unit whose turn it is to move. */
async function selectMover() {
  const mover = active();
  if (!mover) throw new Error('Nobody is up');
  await waitFor(() => expect(store().ui.selectedUnitId).toBe(mover));
  return mover;
}

const HOLD = '[data-testid="compact-hold"] button';
const MELEE = '[data-eligible="true"] button:not([disabled])';

/**
 * One order on the screen: hold position, hold fire, a melee attack when one
 * is possible, or the next phase. Returns what it pressed.
 */
async function giveOrder(): Promise<string> {
  const { phase, turn } = state();
  const before = session().events.length;
  let pressed: string;
  if (byId('sp-advance-phase-button')?.disabled === false) {
    pressed = 'advance';
    await clickId('sp-advance-phase-button');
  } else if (phase === GamePhase.Movement) {
    pressed = 'hold position';
    await selectMover();
    // A phone keeps it with the speeds.
    if (!find(HOLD) && !byId('movement-lock-in-btn'))
      await clickId('compact-orders');
    await click(find(HOLD) ? HOLD : '[data-testid="movement-lock-in-btn"]');
  } else if (phase === GamePhase.WeaponAttack) {
    pressed = 'hold fire';
    // A phone settles the facing before the weapons.
    if (byId('lock-facing')) await clickId('lock-facing');
    await clickId('volley-hold-fire-button');
  } else {
    pressed = 'skip melee';
    const orders = byId('compact-orders');
    if (
      orders &&
      !orders.disabled &&
      orders.getAttribute('aria-expanded') !== 'true'
    )
      await clickId('compact-orders');
    if (find('[data-testid^="physical-attack-target-unit"]'))
      await click('[data-testid^="physical-attack-target-unit"]');
    if (find(MELEE)) {
      pressed = 'declare melee';
      await click(MELEE);
      await clickId('physical-forecast-confirm-button');
    } else await click('button[aria-label="Pass Activation"]');
  }
  await settle();
  if (session().events.length === before)
    throw new Error(`"${pressed}" did nothing in ${phase} of turn ${turn}`);
  return pressed;
}

const layout = window.innerWidth;
const height = window.innerHeight;
function resize(width: number, tall: number) {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    writable: true,
    value: tall,
  });
}

beforeAll(() => {
  // The page reads units and equipment from the public folder.
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: async (url: string) => {
      const { pathname } = new URL(url, 'http://localhost');
      try {
        const text = readFileSync(
          join(process.cwd(), 'public', decodeURIComponent(pathname)),
          'utf8',
        );
        return {
          ok: true,
          status: 200,
          json: async (): Promise<unknown> => JSON.parse(text),
          text: async () => text,
        };
      } catch {
        return {
          ok: false,
          status: 404,
          json: async () => null,
          text: async () => '',
        };
      }
    },
  });
});

beforeEach(() => {
  // jsdom never finishes a board animation, and a phase waits for them.
  jest.mocked(window.matchMedia).mockImplementation(
    (query: string) =>
      ({
        matches: query.includes('prefers-reduced-motion'),
        media: query,
        onchange: null,
        addListener: jest.fn(),
        removeListener: jest.fn(),
        addEventListener: jest.fn(),
        removeEventListener: jest.fn(),
        dispatchEvent: jest.fn(),
      }) as unknown as MediaQueryList,
  );
  resize(1280, 900);
});

afterEach(async () => {
  cleanup();
  await matchLogStorage.flushPendingWrites();
  store().reset();
  useAnimationQueue.getState().reset();
  matchLogStorage.close();
  resize(layout, height);
});

describe('a v2.1.3 save on the current screen', () => {
  it.each(Object.entries(AT))('opens at %s', async (_moment, count) => {
    await openAt(count);
    expect(byId('desktop-battle')).toBeInTheDocument();
  });

  it('moves the unit whose turn it is, and the enemy answers', async () => {
    await openAt(AT.movement);
    const mover = await selectMover();
    const from = state().units[mover].position;
    await click('[data-testid^="budget-option-walk"]');
    const hex = { q: from.q + 1, r: from.r - 1 };
    await clickId(`hex-${hex.q}-${hex.r}`);
    await clickId('movement-lock-in-btn');
    expect(recorded(GameEventType.MovementDeclared, mover)).toHaveLength(1);
    expect(state().units[mover].position).toEqual(hex);
    expect(state().units[mover].lockState).toBe(LockState.Locked);
    await waitFor(() => expect(active()).not.toBe(mover));
  });

  it('turns in place', async () => {
    await openAt(AT.movement);
    const mover = await selectMover();
    const { position, facing } = state().units[mover];
    await click('[data-testid^="budget-option-walk"]');
    if (!find('[aria-label="Turn left"]'))
      await clickId('facing-picker-trigger');
    await click('[aria-label="Turn left"]');
    await clickId('movement-lock-in-btn');
    expect(state().units[mover].position).toEqual(position);
    expect(state().units[mover].facing).not.toBe(facing);
  });

  it('holds position', async () => {
    await openAt(AT.movement);
    const mover = await selectMover();
    const { position, facing } = state().units[mover];
    await click(HOLD);
    expect(state().units[mover]).toMatchObject({
      position,
      facing,
      lockState: LockState.Locked,
    });
  });

  it('fires a weapon', async () => {
    await openAt(AT.weapons);
    const shooter = active();
    await clickId('lock-facing');
    // Every weapon that reaches the picked enemy is ordered with it.
    if (byId('target-list-toggle')) await clickId('target-list-toggle');
    await click('[data-testid="compact-targets"] button');
    await clickId('volley-fire-button');
    expect(
      recorded(GameEventType.AttackDeclared, shooter).length,
    ).toBeGreaterThan(0);
    expect(recorded(GameEventType.AttackLocked, shooter)).toHaveLength(1);
  });

  it('holds fire', async () => {
    await openAt(AT.weapons);
    const shooter = active();
    await clickId('volley-hold-fire-button');
    expect(recorded(GameEventType.AttackDeclared, shooter)).toHaveLength(0);
    expect(recorded(GameEventType.AttackLocked, shooter)).toHaveLength(1);
  });

  it('skips a melee attack', async () => {
    await openAt(AT.melee);
    const attacker = active();
    await click('button[aria-label="Pass Activation"]');
    expect(recorded(GameEventType.PhysicalAttackLocked, attacker)).toHaveLength(
      1,
    );
  });

  it('declares a melee attack', async () => {
    await openAt(AT.movement);
    for (let step = 0; step < 20; step += 1)
      if ((await giveOrder()) === 'declare melee') break;
    const declared = recorded(GameEventType.PhysicalAttackDeclared).filter(
      ({ actorId }) => state().units[actorId ?? ''].side === GameSide.Player,
    );
    // A punch with both arms is one order and two attacks.
    expect(declared.length).toBeGreaterThan(0);
  });

  it('goes from Heat through End and Initiative to Movement', async () => {
    await openAt(AT.heat);
    const { turn } = state();
    for (const phase of [
      GamePhase.End,
      GamePhase.Initiative,
      GamePhase.Movement,
    ]) {
      await clickId('sp-advance-phase-button');
      expect(state().phase).toBe(phase);
    }
    expect(state().turn).toBe(turn + 1);
  });

  it.each([
    [AT.heat, GamePhase.End],
    [AT.end, GamePhase.Initiative],
  ])('GM: Enter at event %i goes to %s', async (count, next) => {
    await openAt(count, { gm: '1' });
    await pressEnter();
    expect(state().phase).toBe(next);
  });

  it('reloads to the same state in the middle of a turn', async () => {
    await openAt(AT.weapons);
    await clickId('volley-hold-fire-button');
    await matchLogStorage.flushPendingWrites();
    const before = session();
    await reload();
    expect(session().events).toEqual(before.events);
    expect(state()).toEqual(before.currentState);
  });

  it.each([
    ['desktop', 1280, 900],
    ['phone', 390, 844],
  ])(
    'plays to its end on a %s and reloads finished',
    async (_name, width, tall) => {
      resize(width, tall);
      await openAt(AT.movement);
      for (
        let step = 0;
        step < 200 && state().status === GameStatus.Active;
        step += 1
      )
        await giveOrder();
      expect(state().status).toBe(GameStatus.Completed);
      expect(state().result).toBeDefined();
      const before = session();
      await reload();
      expect(session().events).toEqual(before.events);
      expect(state().result).toEqual(before.currentState.result);
    },
    180_000,
  );

  it('selects the unit whose turn it is to move', async () => {
    await openAt(AT.movement);
    expect(active()).not.toBeNull();
    expect(store().ui.selectedUnitId).toBe(active());
  });

  it('passes instead of moving', async () => {
    await openAt(AT.movement);
    const mover = active() ?? '';
    // A selected mover holds position; Pass shows while nobody is selected.
    act(() => store().selectUnit(null));
    await settle();
    await click('[data-testid="compact-pass"] button');
    expect(state().units[mover].lockState).toBe(LockState.Locked);
  });

  it('passes instead of a melee attack', async () => {
    await openAt(AT.melee);
    const attacker = active();
    await click('[data-testid="compact-pass"] button');
    expect(recorded(GameEventType.PhysicalAttackLocked, attacker)).toHaveLength(
      1,
    );
  });

  it.each([
    [AT.movement, GamePhase.Movement],
    [AT.weapons, GamePhase.WeaponAttack],
  ])(
    'GM: Enter at event %i does not end %s for units still to act',
    async (count, phase) => {
      await openAt(count, { gm: '1' });
      await pressEnter();
      expect(state().phase).toBe(phase);
    },
  );
});
