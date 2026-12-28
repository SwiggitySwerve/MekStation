import '@/lib/p2p/localBattleHost';
import 'fake-indexeddb/auto';
import '@testing-library/jest-dom';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { serialize, deserialize } from 'node:v8';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { GameplayLayout } from '@/components/gameplay/GameplayLayout';
import savedWarhammer from '@/engine/__tests__/fixtures/warhammer-night-watch.json';
import {
  adaptUnit,
  adaptUnitFromData,
} from '@/engine/adapters/CompendiumAdapter';
import { GameEngine } from '@/engine/GameEngine';
import {
  matchLogStorage,
  flushMatchLogWrites,
} from '@/lib/p2p/matchLogStorage';
import GameSessionPage from '@/pages-modules/gameplay/games/GameSessionPage';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { InteractivePhase } from '@/stores/useGameplayStore';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { GamePhase, GameSide, LockState } from '@/types/gameplay';

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T,>(value: T): T => deserialize(serialize(value)),
    configurable: true,
  });
}

const mockRouter = {
  query: { id: 'turn-control-session' },
  asPath: '/gameplay/games/turn-control-session',
  push: jest.fn(),
  replace: jest.fn(),
};
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));
jest.mock('@/pages-modules/gameplay/games/GameSessionPage.lifecycle', () => ({
  ...jest.requireActual(
    '@/pages-modules/gameplay/games/GameSessionPage.lifecycle',
  ),
  useGameSessionLifecycle: jest.fn(),
}));
jest.mock('@/hooks/useP2PCommandGate', () => ({
  useP2PCommandGate: () => undefined,
}));

function canonical(id: string) {
  const index = JSON.parse(
    readFileSync(resolve('public/data/units/battlemechs/index.json'), 'utf8'),
  );
  const entry = index.units.find((unit: { id: string }) => unit.id === id);
  return JSON.parse(
    readFileSync(resolve('public/data/units/battlemechs', entry.path), 'utf8'),
  ) as IFullUnit;
}

async function createBattle(sequencedTurns = false) {
  const customId = 'custom-26f25bc8-3b24-479b-9afe-37ac493c82bb';
  const adapted = await adaptUnit(
    customId,
    { side: GameSide.Player },
    async (id) => ({ ...savedWarhammer, id }),
  );
  if (!adapted) throw new Error('Saved Warhammer did not adapt');
  expect(adapted.customUnitDefinition?.id).toBe(customId);
  const player = { ...adapted, id: 'warhammer', side: GameSide.Player };
  const opponents = ['stinger-stg-3r', 'shadow-hawk-shd-2h'].map((id) => ({
    ...adaptUnitFromData(canonical(id), { side: GameSide.Opponent }),
    id,
    side: GameSide.Opponent,
  }));
  const units = [player, ...opponents].map((unit) => ({
    id: unit.id,
    name: unit.id,
    unitRef: unit.side === GameSide.Player ? customId : unit.id,
    side: unit.side,
    pilotRef: 'regular',
    gunnery: 4,
    piloting: 5,
  }));
  const battle = new GameEngine({
    ...(sequencedTurns ? { sequencedTurns: true as const } : {}),
    seed: 2,
    turnLimit: 0,
    mapRadius: 7,
  }).createInteractiveSession([player], opponents, units);
  battle.advancePhase();
  if (sequencedTurns) battle.advancePhase(GameSide.Opponent);
  expect(battle.getState().phase).toBe(GamePhase.Movement);
  expect(battle.getState().firstMover).toBe(GameSide.Opponent);
  expect(player.walkMP).toBe(4);
  expect(
    Object.values(player.armor).reduce((total, amount) => total + amount, 0),
  ).toBe(176);
  return battle;
}

beforeEach(() => {
  matchLogStorage.close();
  Object.defineProperty(globalThis, 'indexedDB', {
    value: new IDBFactory(),
    configurable: true,
    writable: true,
  });
});

afterEach(async () => {
  cleanup();
  await flushMatchLogWrites();
  useGameplayStore.getState().reset();
  useAnimationQueue.getState().reset();
  matchLogStorage.close();
});

it('enables the saved Warhammer after one opponent activates in an opponent-first 1v2 battle', async () => {
  const battle = await createBattle();
  useGameplayStore.getState().setInteractiveSession(battle);
  useGameplayStore.getState().selectUnit('warhammer');
  render(<GameSessionPage />);

  await waitFor(() => expect(battle.getState().activationIndex).toBe(1));
  expect(battle.getState().firstMover).toBe(GameSide.Opponent);
  expect(battle.getState().units['stinger-stg-3r'].lockState).toBe(
    LockState.Locked,
  );
  expect(battle.getState().units['shadow-hawk-shd-2h'].lockState).toBe(
    LockState.Pending,
  );
  expect(screen.getByTestId('rail-unit-warhammer')).toHaveAttribute(
    'aria-current',
    'true',
  );
  expect(screen.queryAllByText('Not your turn.')).toHaveLength(0);
  fireEvent.click(screen.getByTestId('hex--2-4'));
  fireEvent.click(screen.getByTestId('budget-option-walk'));
  expect(screen.getByTestId('budget-option-walk')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(screen.getByTestId('movement-lock-in-btn')).toBeEnabled();
  fireEvent.click(screen.getByTestId('movement-lock-in-btn'));
  await waitFor(() => expect(battle.getState().activationIndex).toBe(3));
  expect(battle.getState().units.warhammer.position).toEqual({ q: -2, r: 4 });
  expect(battle.getState().units['shadow-hawk-shd-2h'].lockState).not.toBe(
    LockState.Pending,
  );
  expect(battle.getState().firstMover).toBe(GameSide.Opponent);
  expect(screen.queryAllByText('Not your turn.')).toHaveLength(0);
  expect(screen.getByTestId('sp-advance-phase-button')).toBeEnabled();
});

it.each([GamePhase.Heat, GamePhase.End])(
  'retains local phase controls during %s after an opponent-first initiative',
  async (targetPhase) => {
    const battle = await createBattle();
    for (
      let index = 0;
      index < 4 && battle.getState().phase !== targetPhase;
      index++
    ) {
      battle.advancePhase();
    }
    expect(battle.getState().phase).toBe(targetPhase);
    expect(battle.getState().firstMover).toBe(GameSide.Opponent);
    useGameplayStore.getState().setInteractiveSession(battle);
    useGameplayStore.getState().selectUnit('warhammer');
    render(<GameSessionPage />);
    expect(screen.queryAllByText('Not your turn.')).toHaveLength(0);
    expect(screen.getByTestId('sp-advance-phase-button')).toBeEnabled();
  },
);

it('advances a completed physical activation queue to Heat in one press', async () => {
  const battle = await createBattle();
  battle.advancePhase();
  battle.advancePhase();
  expect(battle.getState().phase).toBe(GamePhase.PhysicalAttack);
  useGameplayStore.getState().setInteractiveSession(battle);
  useGameplayStore.getState().selectUnit('warhammer');
  render(<GameSessionPage />);
  await waitFor(() => expect(battle.getState().activationIndex).toBe(1));
  // The unit that has to act stands where the phase button comes back.
  expect(screen.queryByTestId('sp-advance-phase-button')).toBeNull();
  fireEvent.click(screen.getByTestId('compact-orders'));
  expect(screen.getByTestId('compact-panel')).toContainElement(
    screen.getByTestId('physical-attack-skip-button'),
  );
  fireEvent.click(screen.getByTestId('physical-attack-skip-button'));
  await waitFor(() => expect(battle.getState().activationIndex).toBe(3));
  expect(screen.getByTestId('sp-advance-phase-button')).toBeEnabled();
  fireEvent.click(screen.getByTestId('sp-advance-phase-button'));
  expect(battle.getState().phase).toBe(GamePhase.Heat);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(screen.queryByTestId('physical-attack-panel')).not.toBeInTheDocument();
});

it('keeps the physical phase in place through animation-only parent recomposition', async () => {
  const battle = await createBattle();
  battle.advancePhase();
  battle.advancePhase();
  expect(battle.getState().phase).toBe(GamePhase.PhysicalAttack);
  useGameplayStore.getState().setInteractiveSession(battle);
  useGameplayStore.getState().selectUnit('warhammer');
  render(<GameSessionPage />);
  await waitFor(() => expect(battle.getState().activationIndex).toBe(1));
  fireEvent.click(screen.getByTestId('compact-orders'));
  fireEvent.click(screen.getByTestId('physical-attack-skip-button'));
  await waitFor(() => expect(battle.getState().activationIndex).toBe(3));
  expect(screen.getByTestId('sp-advance-phase-button')).toBeEnabled();
  const before = battle.getSession().events.length;
  const nativeConfirm = jest.spyOn(window, 'confirm').mockImplementation(() => {
    throw new Error('Native confirmation must not block the physical phase');
  });

  act(() => {
    useAnimationQueue.getState().enqueue({
      id: 'presentation-refresh',
      mapId: 'presentation-only',
      kind: 'effect',
    });
  });
  expect(battle.getState().phase).toBe(GamePhase.PhysicalAttack);
  expect(battle.getSession().events).toHaveLength(before);
  expect(screen.getByTestId('sp-advance-phase-button')).toBeEnabled();
  act(() => useAnimationQueue.getState().complete('presentation-refresh'));
  expect(battle.getSession().events).toHaveLength(before);
  fireEvent.click(screen.getByTestId('sp-advance-phase-button'));

  expect(battle.getState().phase).toBe(GamePhase.Heat);
  expect(nativeConfirm).not.toHaveBeenCalled();
  nativeConfirm.mockRestore();
});

it('uses the composer forecast without a separate placeholder hit-chance card', async () => {
  const battle = await createBattle();
  battle.advancePhase();
  useGameplayStore.getState().setInteractiveSession(battle);
  useGameplayStore.getState().selectUnit('warhammer');
  render(<GameSessionPage />);
  act(() => useGameplayStore.getState().selectAttackTarget('stinger-stg-3r'));
  expect(screen.queryByTestId('hit-chance-panel')).not.toBeInTheDocument();
});

it('advances the real battle by exactly one phase per press', async () => {
  const battle = await createBattle();
  battle.advancePhase();
  expect(battle.getState().phase).toBe(GamePhase.WeaponAttack);
  for (const unitId of ['warhammer', 'stinger-stg-3r', 'shadow-hawk-shd-2h']) {
    battle.applyVolley(unitId, []);
  }
  useGameplayStore.getState().setInteractiveSession(battle);
  render(<GameSessionPage />);
  const nativeConfirm = jest.spyOn(window, 'confirm').mockImplementation(() => {
    throw new Error('Native confirmation must not block the real page');
  });

  const button = screen.getByTestId('sp-advance-phase-button');
  fireEvent.click(button);
  fireEvent.click(button);

  // The second press of a double click lands on a phase with units to act.
  expect(battle.getState().phase).toBe(GamePhase.PhysicalAttack);
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  expect(nativeConfirm).not.toHaveBeenCalled();
  nativeConfirm.mockRestore();
});

it('shows the odds of the real target projection, not a number passed in', async () => {
  const battle = await createBattle();
  battle.advancePhase();
  // The opponent shoots first.
  battle.applyVolley('stinger-stg-3r', []);
  useGameplayStore.getState().setInteractiveSession(battle);
  useGameplayStore.getState().selectUnit('warhammer');
  useGameplayStore.setState({
    interactivePhase: InteractivePhase.SelectTarget,
    validTargetIds: ['stinger-stg-3r'],
  });
  const store = useGameplayStore.getState();
  render(
    <GameplayLayout
      session={battle.getSession()}
      selectedUnitId="warhammer"
      onUnitSelect={(id) => id && store.handleInteractiveTokenClick(id)}
      onAction={() => {}}
      isPlayerTurn
      unitWeapons={store.unitWeapons}
      interactiveSession={battle}
      interactivePhase={InteractivePhase.SelectTarget}
      hitChance={58}
    />,
  );
  fireEvent.click(screen.getByTestId('lock-facing'));
  fireEvent.click(
    within(screen.getByTestId('compact-targets')).getByRole('button', {
      name: /stin-3r/,
    }),
  );
  const odds = screen.getAllByTestId(/^weapon-chance-/);
  expect(odds.map((chance) => chance.textContent)).toContain('72%');
  expect(screen.queryByText('58%')).toBeNull();
});

it('hands the active mover the map automatically, previews the chosen gait and retains its locked route', async () => {
  const battle = await createBattle(true);
  useGameplayStore.getState().setInteractiveSession(battle);
  render(<GameSessionPage />);
  await waitFor(() =>
    expect(useGameplayStore.getState().ui.selectedUnitId).toBe('warhammer'),
  );
  expect(screen.getByTestId('movement-bands')).toBeInTheDocument();
  for (const kind of ['walk', 'run', 'evasion'])
    expect(screen.getByTestId('movement-band-' + kind)).toBeInTheDocument();
  fireEvent.click(screen.getByTestId('hex--2-4'));
  const pending = () =>
    screen
      .getAllByTestId('movement-arrow')
      .find((a) => a.getAttribute('data-state') === 'pending');
  expect(pending()).toHaveAttribute('data-mode', 'undecided');
  for (const gait of ['walk', 'run']) {
    const button = screen.getByTestId('budget-option-' + gait);
    expect(button).toHaveAttribute('data-budget-evasion', '0');
    fireEvent.click(button);
    expect(pending()).toHaveAttribute('data-mode', gait);
  }
  fireEvent.click(screen.getByTestId('movement-lock-in-btn'));
  await waitFor(() =>
    expect(screen.getByTestId('sp-advance-phase-button')).toBeEnabled(),
  );
  expect(screen.queryByTestId('movement-bands')).toBeNull();
  expect(
    screen
      .getAllByTestId('movement-arrow')
      .some(
        (arrow) =>
          arrow.getAttribute('data-mode') === 'run' &&
          arrow.getAttribute('data-state') === 'locked' &&
          arrow.getAttribute('data-from') === '-2,5',
      ),
  ).toBe(true);
});
