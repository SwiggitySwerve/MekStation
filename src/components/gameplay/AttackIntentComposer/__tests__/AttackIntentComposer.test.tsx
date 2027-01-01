/**
 * The weapon menu against the real gameplay store and the real forecast: turn
 * the torso, choose an enemy, choose the weapons, fire. The engine's side of a
 * volley is covered by `InteractiveSession.volley.scenario`; without a session
 * Fire commits nothing here.
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { IHex } from '@/types/gameplay/HexGridInterfaces';

import {
  BattleDraftContext,
  createBattleDraft,
  InteractivePhase,
  useGameplayStore,
} from '@/stores/useGameplayStore';
import {
  GameEventType,
  GamePhase,
  Facing,
  FiringArc,
  GameSide,
  MovementType,
  TokenUnitType,
  type IUnitToken,
  type IGameSession,
  type IHexGrid,
  type IUnitGameState,
  type IWeaponStatus,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { INFANTRY_PROTECTED } from '@/utils/gameplay/attackRefusal';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { determineArc } from '@/utils/gameplay/firingArcs';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import type { IGameplayLayoutViewProps } from '../../GameplayLayout.render';

import { BattleShotMarkers } from '../../compactBattle/BattleShotLayers';
import {
  BattleSurface,
  type IBattleSurface,
} from '../../compactBattle/BattleSurface';
import { useBattleShots } from '../../compactBattle/useBattleShots';
import { TabletopProjectionContext } from '../../HexMapDisplay/TabletopContext';
import { createTabletopProjection } from '../../HexMapDisplay/tabletopProjection';
import { AttackIntentComposer } from '../AttackIntentComposer';

// =============================================================================
// Fixtures
// =============================================================================

function makeGrid(): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -10; q <= 10; q++) {
    for (let r = -10; r <= 10; r++) {
      hexes.set(`${q},${r}`, {
        coord: { q, r },
        occupantId: null,
        terrain: 'clear',
        elevation: 0,
      });
    }
  }
  return { config: { radius: 10 }, hexes };
}

function weapon(
  id: string,
  overrides: Partial<IWeaponStatus> = {},
): IWeaponStatus {
  return {
    id,
    name: id,
    location: 'RA',
    mountingArc: FiringArc.Front,
    destroyed: false,
    firedThisTurn: false,
    heat: 4,
    damage: 5,
    ranges: { short: 3, medium: 6, long: 9 },
    ...overrides,
  } as IWeaponStatus;
}

const ATTACKER_STATE = {
  id: 'a1',
  side: GameSide.Player,
  pilotConscious: true,
  position: { q: 0, r: 0 },
  facing: Facing.North,
  movementThisTurn: MovementType.Stationary,
  hexesMovedThisTurn: 0,
  heat: 0,
  pilotWounds: 0,
  prone: false,
} as unknown as IUnitGameState;

function enemyState(q: number, r: number): IUnitGameState {
  return {
    position: { q, r },
    facing: Facing.South,
    movementThisTurn: MovementType.Stationary,
    heat: 0,
    prone: false,
    hexesMovedThisTurn: 0,
  } as unknown as IUnitGameState;
}

/** t1 two hexes toward base facing North (front arc); t2 one hex further. */
function makeSession(): IGameSession {
  return {
    config: { optionalRules: [] },
    units: [
      { id: 'a1', name: 'Attacker', side: GameSide.Player },
      { id: 't1', name: 'Enemy One', side: GameSide.Opponent },
      { id: 't2', name: 'Enemy Two', side: GameSide.Opponent },
    ],
    currentState: {
      units: {
        a1: ATTACKER_STATE,
        t1: enemyState(0, -2),
        t2: enemyState(0, -3),
      },
    },
    events: [],
  } as unknown as IGameSession;
}

function context(
  overrides: Partial<IAttackComposerContext> = {},
): IAttackComposerContext {
  return {
    active: true,
    attackerId: 'a1',
    unit: ATTACKER_STATE,
    weapons: [weapon('laser-1'), weapon('laser-2')],
    session: makeSession(),
    grid: makeGrid(),
    gunnery: 4,
    heatDissipation: 10,
    movementHeat: 0,
    ...overrides,
  };
}

function reportedShotContext(): IAttackComposerContext {
  const unit = {
    ...ATTACKER_STATE,
    id: 'a1',
    side: GameSide.Player,
    position: { q: -2, r: 4 },
    heat: 1,
    gunnery: 4,
    movementThisTurn: MovementType.Walk,
    hexesMovedThisTurn: 1,
    pilotConscious: true,
  };
  const target = {
    ...enemyState(-2, -4),
    id: 't1',
    side: GameSide.Opponent,
    movementThisTurn: MovementType.Run,
    hexesMovedThisTurn: 5,
    pilotConscious: true,
  };
  const session = makeSession();
  session.currentState.units.a1 = unit;
  session.currentState.units.t1 = target;
  const grid = makeGrid();
  grid.hexes.set('-2,-4', {
    coord: target.position,
    occupantId: 't1',
    terrain: 'heavy_woods',
    elevation: 1,
  });
  return context({
    unit,
    session,
    grid,
    weapons: ['ppc-left', 'ppc-right'].map((id) =>
      weapon(id, {
        name: 'PPC',
        heat: 10,
        damage: 10,
        ranges: { minimum: 3, short: 6, medium: 12, long: 18 },
      }),
    ),
    movementHeat: 1,
    heatDissipation: 18,
  });
}

// =============================================================================
// Tests
// =============================================================================

const store = () => useGameplayStore.getState();
const orders = () =>
  store().attackIntent.assignments.map(
    ({ weaponId, targetId }) => `${weaponId} > ${targetId}`,
  );
const by = (id: string) => screen.getByTestId(id);
const press = (id: string) => fireEvent.click(by(id));
/** The enemy as the list and a tap on the map both choose it. */
const choose = (id: string) => act(() => store().focusAttackTarget(id));
const fire = () => by('volley-fire-button');
const enemies = () => {
  if (screen.queryByTestId('target-list-toggle')) press('target-list-toggle');
  return within(by('compact-targets'))
    .queryAllByRole('button')
    .flatMap((button) => button.dataset.targetUnit ?? []);
};

/** The unit and the tokens of the viewer, as the battle screen hands them on. */
function seen(ctx: IAttackComposerContext): IAttackComposerContext {
  const units = ctx.session!.currentState.units;
  units.a1 = ctx.unit!;
  for (const [id, unit] of Object.entries(units))
    units[id] = {
      ...{
        side: id === 'a1' ? GameSide.Player : GameSide.Opponent,
        pilotConscious: true,
      },
      ...unit,
      id,
    };
  const viewerTokens = Object.entries(units).map(([unitId, unit]) => ({
    unitId,
    name: unitId,
    designation: unitId,
    side: unit.side,
    position: unit.position,
    facing: unit.facing,
    unitType: TokenUnitType.Mech,
    isDestroyed: false,
    isSelected: false,
    isValidTarget: true,
    visibility: 'visible',
  })) as unknown as readonly IUnitToken[];
  return { ...ctx, viewerTokens: ctx.viewerTokens ?? viewerTokens };
}

function board(
  overrides: Partial<IAttackComposerContext> = {},
  compact = true,
) {
  const ctx = seen(context(overrides));
  const view = render(<AttackIntentComposer context={ctx} compact={compact} />);
  return { ...view, ctx };
}

beforeEach(() => {
  store().reset();
  store().clearAttackIntent();
});

describe('choosing the enemy', () => {
  it('browses one target at a time without aiming or reordering the list', () => {
    board();
    expect(by('target-list-toggle')).toHaveTextContent(/Enemy One\d+\+ \d+%/);
    press('target-next');
    expect(by('target-browse-status')).toHaveTextContent(/Enemy Two.*\d+%/);
    expect(by('target-list-toggle')).toHaveTextContent('Enemy Two');
    expect(orders()).toEqual([]);
    press('target-list-toggle');
    expect(enemies()).toEqual(['t1', 't2']);
    press('target-list-close');
    expect(by('target-list-toggle')).toHaveFocus();
    expect(by('target-list-toggle')).toHaveTextContent('Enemy Two');
    press('target-previous');
    expect(by('target-list-toggle')).toHaveTextContent('Enemy One');
  });

  it('lists the enemies in reach, the nearest first, and shows no weapons yet', () => {
    board();
    expect(enemies()).toEqual(['t1', 't2']);
    const first = within(by('compact-targets')).getAllByRole('button')[0];
    expect(first).toHaveAccessibleName(
      /Enemy One, 2 hexes, 2 weapons can reach \d+\+ \d+%/,
    );
    expect(first).toHaveTextContent(/Enemy One2\d+\+ \d+%2/);
    const chevron = first.querySelector('[data-icon-name="chevron-right"]');
    expect(chevron).not.toBeNull();
    expect(chevron).not.toHaveClass('text-tactical-primary');
    expect(screen.queryByTestId('weapon-types')).toBeNull();
    expect(orders()).toEqual([]);
  });

  it.each([
    [
      'the list',
      () => {
        press('target-list-toggle');
        fireEvent.click(screen.getByText('Enemy One'));
      },
    ],
    ['the map', () => choose('t1')],
  ])('switches on every weapon in reach when chosen on %s', (_where, pick) => {
    board();
    pick();
    expect(by('attack-focused-target')).toHaveAttribute('data-target-id', 't1');
    expect(orders()).toEqual(['laser-1 > t1', 'laser-2 > t1']);
    expect(fire()).toHaveAccessibleName('Fire 2 weapons');
    // Nothing is declared before Fire.
    expect(store().attackPlan.selectedWeapons).toEqual([]);
    expect(store().session).toBeNull();
  });

  it('goes back to the list with the orders in place', () => {
    board();
    choose('t1');
    press('attack-focused-target');
    expect(orders()).toEqual(['laser-1 > t1', 'laser-2 > t1']);
    expect(
      within(by('compact-targets')).getAllByRole('button')[0],
    ).toHaveAccessibleName(
      /Enemy One, 2 hexes, 2 weapons can reach \d+\+ \d+%, 2 aimed/,
    );
    expect(fire()).toBeEnabled();
  });

  it('lets go of the target of the map as well, so the same enemy can be chosen again', () => {
    // A press on the unit that the plan still names takes the target back.
    board();
    choose('t1');
    act(() =>
      useGameplayStore.setState((state) => ({
        attackPlan: { ...state.attackPlan, targetUnitId: 't1' },
        interactivePhase: InteractivePhase.SelectWeapons,
      })),
    );
    press('attack-focused-target');
    expect(store().attackPlan.targetUnitId).toBeNull();
    expect(store().interactivePhase).toBe(InteractivePhase.SelectTarget);
  });

  it('moves the keyboard on to the chosen enemy, and back to it in the list', () => {
    board();
    press('target-list-toggle');
    const row = within(by('compact-targets')).getAllByRole('button')[1];
    row.focus();
    fireEvent.click(row);
    expect(by('attack-focused-target')).toHaveFocus();
    press('attack-focused-target');
    expect(document.activeElement).toHaveAttribute('data-target-unit', 't2');
  });

  it('goes up and down the rows with the arrow keys', () => {
    board();
    press('target-list-toggle');
    const [first, second] = within(by('compact-targets')).getAllByRole(
      'button',
    );
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    fireEvent.keyDown(second, { key: 'ArrowDown' });
    expect(first).toHaveFocus();
  });

  it('says so when no enemy can be hit, and still explains one tapped on the map', () => {
    board({
      weapons: [weapon('stub', { ranges: { short: 1, medium: 1, long: 1 } })],
    });
    expect(by('compact-targets')).toHaveTextContent('No Valid Targets');
    choose('t1');
    expect(by('weapon-count-stub')).toHaveTextContent('0/0');
    expect(by('weapon-pick-stub')).toHaveAccessibleName(/out of range/i);
    expect(by('weapon-blocked-reason-stub')).toHaveTextContent('out of range');
    expect(orders()).toEqual([]);
  });

  it('keeps excluded enemies behind one count and lets the player inspect the reason', () => {
    board({
      weapons: [weapon('stub', { ranges: { short: 1, medium: 2, long: 2 } })],
    });
    press('target-list-toggle');
    const targets = by('compact-targets');
    const expand = within(targets).getByRole('button', {
      name: '1 without a shot',
    });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(targets).toHaveTextContent('Enemy One');
    expect(targets).not.toHaveTextContent('Enemy Two');
    fireEvent.click(expand);
    expect(expand).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(within(targets).getByText('Enemy Two'));
    expect(by('attack-focused-target')).toHaveTextContent('Enemy Two');
    expect(by('weapon-blocked-reason-stub')).toHaveTextContent('out of range');
    expect(orders()).toEqual([]);
    press('attack-focused-target');
    expect(document.activeElement).toHaveAttribute('data-target-unit', 't2');
  });

  it('never lists or names an enemy that the player cannot see', () => {
    const ctx = seen(context());
    board({
      ...ctx,
      viewerTokens: ctx.viewerTokens!.filter(({ unitId }) => unitId !== 't2'),
    });
    expect(enemies()).toEqual(['t1']);
    expect(by('compact-targets')).not.toHaveTextContent('without a shot');
    choose('t2');
    expect(screen.queryByTestId('weapon-types')).toBeNull();
    expect(by('attack-intent-composer')).not.toHaveTextContent('Enemy Two');
    expect(orders()).toEqual([]);
  });
});

describe('choosing the weapons', () => {
  const lasers = ['m1', 'm2', 'm3'].map((id) =>
    weapon(id, { name: 'Medium Laser' }),
  );

  it('has one row for each type and takes or adds one weapon at a time', () => {
    board({ weapons: [...lasers, weapon('ppc', { name: 'PPC' })] });
    choose('t1');
    expect(
      within(by('weapon-types'))
        .getAllByRole('group')
        .map((row) => row.getAttribute('data-weapon-type')),
    ).toEqual(['Medium Laser', 'PPC']);
    expect(by('weapon-count-medium-laser')).toHaveTextContent('3/3');
    press('weapon-less-medium-laser');
    press('weapon-less-medium-laser');
    expect(by('weapon-count-medium-laser')).toHaveTextContent('1/3');
    expect(orders()).toEqual(['m1 > t1', 'ppc > t1']);
    press('weapon-more-medium-laser');
    expect(by('weapon-count-medium-laser')).toHaveTextContent('2/3');
    expect(fire()).toHaveAccessibleName('Fire 3 weapons');
  });

  it('marks just the bottom half of a tall wheel after the last row scrolls into view', () => {
    board({ weapons: [...lasers, weapon('ppc', { name: 'PPC' })] });
    choose('t1');
    const list = by('weapon-types');
    Object.defineProperties(list, {
      clientHeight: { value: 188 },
      scrollHeight: { value: 376 },
    });
    fireEvent.scroll(list, { target: { scrollTop: 188 } });
    expect(
      list.parentElement!.querySelector('[data-wheel-rim] path:last-child'),
    ).toHaveStyle({ clipPath: 'inset(50% 0 0% 0)' });
  });

  it('leaves the count alone at both ends', () => {
    board();
    choose('t1');
    expect(by('weapon-more-laser-1')).toHaveAttribute('aria-disabled', 'true');
    press('weapon-more-laser-1');
    expect(by('weapon-count-laser-1')).toHaveTextContent('1/1');
    press('weapon-less-laser-1');
    expect(by('weapon-less-laser-1')).toHaveAttribute('aria-disabled', 'true');
    press('weapon-less-laser-1');
    expect(by('weapon-count-laser-1')).toHaveTextContent('0/1');
  });

  it('gives a second enemy only the weapons that are free and wanted', () => {
    board();
    choose('t1');
    press('weapon-less-laser-1');
    press('attack-focused-target');
    choose('t2');
    // laser-1 was switched off, laser-2 shoots at the first enemy.
    expect(orders()).toEqual(['laser-2 > t1']);
    press('weapon-more-laser-1');
    expect(orders()).toEqual(['laser-2 > t1', 'laser-1 > t2']);
  });

  it('moves a weapon here from another enemy, and says where it is until then', () => {
    board();
    choose('t1');
    choose('t2');
    const row = by('weapon-type-laser-1');
    expect(row.querySelector('[data-elsewhere="t1"]')).not.toBeNull();
    expect(by('weapon-count-laser-1')).toHaveTextContent('0/1');
    press('weapon-more-laser-1');
    expect(orders()).toEqual(['laser-2 > t1', 'laser-1 > t2']);
    expect(row.querySelector('[data-elsewhere]')).toBeNull();
    // Taking it off here does not send it back.
    press('weapon-less-laser-1');
    expect(orders()).toEqual(['laser-2 > t1']);
  });

  it('keeps a shot at one enemy when another is out of its range', () => {
    const session = makeSession();
    session.currentState.units.t2 = enemyState(0, -10);
    board({ session });
    choose('t1');
    choose('t2');
    expect(by('weapon-count-laser-1')).toHaveTextContent('0/0');
    expect(by('weapon-pick-laser-1')).toHaveAccessibleName(/out of range/i);
    press('weapon-more-laser-1');
    expect(orders()).toEqual(['laser-1 > t1', 'laser-2 > t1']);
    expect(fire()).toBeEnabled();
  });

  it('shows the range of chances where the weapons of a type differ, and each in the tooltip', () => {
    board({
      weapons: [
        weapon('near', {
          name: 'Laser',
          location: 'RA',
          ranges: { short: 1, medium: 2, long: 9 },
        }),
        weapon('far', { name: 'Laser', location: 'LA' }),
      ],
    });
    choose('t1');
    const shown = by('weapon-chance-laser').textContent!;
    expect(shown).toMatch(/^\d+–\d+%$/);
    const [low, high] = shown.replace('%', '').split('–');
    expect(by('weapon-pick-laser')).toHaveAttribute(
      'title',
      `Laser: RA ${low}%, LA ${high}%`,
    );
    // Minus takes the worst shot first.
    press('weapon-less-laser');
    expect(orders()).toEqual(['far > t1']);
    expect(by('weapon-chance-laser')).toHaveTextContent(`${high}%`);
  });

  it('shows the ammunition of a type', () => {
    board({ weapons: [weapon('ac', { name: 'AC/5', ammoRemaining: 20 })] });
    choose('t1');
    expect(by('weapon-pick-ac-5')).toHaveTextContent('20');
    expect(by('weapon-pick-ac-5')).toHaveAccessibleName(/ammunition 20/);
  });

  it('offers no destroyed or short weapon, and says why', () => {
    board({
      weapons: [
        weapon('operable'),
        weapon('broken', { destroyed: true }),
        weapon('short-reach', { ranges: { short: 1, medium: 1, long: 1 } }),
      ],
    });
    choose('t1');
    expect(orders()).toEqual(['operable > t1']);
    expect(screen.queryByTestId('weapon-blocked-operable')).toBeNull();
    for (const [id, reason] of [
      ['broken', /destroyed/i],
      ['short-reach', /out of range/],
    ] as const) {
      expect(by(`weapon-blocked-${id}`)).toBeInTheDocument();
      expect(by(`weapon-more-${id}`)).toHaveAttribute('aria-disabled', 'true');
      expect(by(`weapon-pick-${id}`)).toHaveAccessibleName(reason);
      expect(by(`weapon-pick-${id}`).title).toMatch(reason);
    }
  });

  it("offers a prone 'Mech one arm, whichever the player takes first", () => {
    board({
      unit: { ...ATTACKER_STATE, prone: true },
      weapons: [
        weapon('left', { location: 'LA' }),
        weapon('right', { location: 'RA' }),
        weapon('leg', { location: 'LL' }),
      ],
    });
    choose('t1');
    expect(orders()).toEqual(['left > t1']);
    expect(by('weapon-more-right')).toHaveAttribute('aria-disabled', 'true');
    expect(by('weapon-pick-right')).toHaveAccessibleName(
      /fires the weapons of one arm only/,
    );
    press('weapon-less-left');
    press('weapon-more-right');
    expect(orders()).toEqual(['right > t1']);
    expect(by('weapon-more-left')).toHaveAttribute('aria-disabled', 'true');
    expect(by('weapon-more-leg')).toHaveAttribute('aria-disabled', 'true');
    // It lies on the ground: there is no torso to turn.
    expect(
      screen.queryByRole('radiogroup', { name: 'Torso twist' }),
    ).toBeNull();
  });

  it.each([
    ['nothing', {}, 1],
    ['Multi-Trac', { unitQuirks: ['multi_trac'] }, 0],
    ['Multi-Tasker', { abilities: ['multi_tasker'] }, 0],
  ])(
    'counts the penalty of a secondary target, less %s',
    (_name, facts, penalty) => {
      board({ unit: { ...ATTACKER_STATE, ...facts } as IUnitGameState });
      choose('t2');
      const alone = by('weapon-chance-laser-1').textContent;
      press('weapon-less-laser-1');
      press('weapon-less-laser-2');
      choose('t1');
      press('weapon-more-laser-2');
      choose('t2');
      press('weapon-more-laser-1');
      const top = by('attack-focused-target');
      expect(top).not.toHaveAttribute('data-volley-primary');
      const mark = top.querySelector('[data-shot-symbol="secondary_target"]');
      if (penalty) {
        expect(mark).toHaveTextContent('+1');
        expect(by('weapon-chance-laser-1').textContent).not.toBe(alone);
      } else {
        expect(mark).toBeNull();
        expect(by('weapon-chance-laser-1').textContent).toBe(alone);
      }
      press('attack-focused-target');
      expect(
        by('compact-targets').querySelector('[data-volley-primary]'),
      ).toHaveAttribute('data-target-unit', 't1');
    },
  );
});

it('numbers only a real split volley, through browsing, undo and fog', () => {
  const session = makeSession();
  session.currentState.units.t3 = enemyState(0, -4);
  const ctx = seen(
    context({
      session: {
        ...session,
        units: [
          ...session.units,
          { ...session.units[1], id: 't3', name: 'Enemy Three' },
        ],
      },
    }),
  );
  const tokens = ctx.viewerTokens!.map((t) =>
    t.unitId === 't2' ? { ...t, side: GameSide.Third } : t,
  );
  // Keep the last known side in the map even when fog takes away the name.
  const sides = new Map(tokens.map((t) => [t.unitId, t.side]));
  function Battle({ tokens }: { tokens: readonly IUnitToken[] }) {
    const source = { ...ctx, viewerTokens: tokens };
    const shots = useBattleShots({
      session: {
        ...ctx.session,
        currentState: {
          ...ctx.session!.currentState,
          phase: GamePhase.WeaponAttack,
        },
      },
      attackComposerContext: source,
      phaseQueueProjection: { activeSide: GameSide.Player, activeUnitId: 'a1' },
      playerSide: GameSide.Player,
      selectedUnitId: 'a1',
      isPlayerTurn: true,
      visibleEvents: [],
      controls: { handleTokenClick: choose },
    } as unknown as IGameplayLayoutViewProps);
    return (
      <BattleSurface.Provider
        value={
          {
            ...shots,
            panel: null,
            mapSides: sides,
          } as unknown as IBattleSurface
        }
      >
        <AttackIntentComposer context={source} compact />
        <svg>
          <BattleShotMarkers tokens={tokens} mapId="board" />
        </svg>
      </BattleSurface.Provider>
    );
  }
  const { rerender } = render(<Battle tokens={tokens} />);
  const wheel = () => by('attack-weapon-palette');
  const number = (id: string) =>
    document.querySelector(`[data-split-target="${id}"]`);
  const noNumbers = () => {
    expect(wheel().querySelector('[data-target-number]')).toBeNull();
    expect(wheel()).not.toHaveTextContent('#?');
    expect(document.querySelector('[data-split-target]')).toBeNull();
  };
  press('lock-facing');
  expect(enemies()).toEqual(['t1', 't2', 't3']);
  noNumbers();
  choose('t1');
  expect(orders()).toEqual(['laser-1 > t1', 'laser-2 > t1']);
  expect(by('attack-focused-target')).toHaveAccessibleName(/^Enemy One,/);
  noNumbers();
  choose('t2');
  expect(by('attack-focused-target')).toHaveAccessibleName(/^Enemy Two,/);
  noNumbers();
  rerender(<Battle tokens={[...tokens].reverse()} />);
  press('weapon-more-laser-1');
  expect(by('attack-focused-target')).toHaveAccessibleName(
    /^Target 2, Enemy Two,/,
  );
  expect(by('attack-focused-target')).toHaveAttribute(
    'data-target-number',
    '2',
  );
  expect(by('weapon-type-laser-2')).toHaveTextContent('#1×1');
  expect(number('t1')).toHaveTextContent('1');
  expect(number('t2')).toHaveTextContent('2');
  expect(number('t3')).toBeNull();
  expect(number('t1')).toHaveAttribute('fill', 'var(--tactical-opposing)');
  expect(number('t2')).toHaveAttribute('fill', '#a855f7');
  expect(within(by('attack-focused-target')).getByText('2')).toHaveStyle(
    '--side-color: #a855f7',
  );
  press('volley-undo-button');
  noNumbers();
  press('weapon-more-laser-1');
  press('attack-focused-target');
  expect(
    within(by('compact-targets')).getByRole('button', {
      name: /^Target 1, Enemy One,/,
    }),
  ).toHaveAttribute('data-target-number', '1');
  expect(
    within(by('compact-targets')).getByRole('button', {
      name: /^Enemy Three,/,
    }),
  ).not.toHaveAttribute('data-target-number');
  expect(number('t1')).toHaveTextContent('1');
  expect(number('t2')).toHaveTextContent('2');
  choose('t1');
  const other = wheel().querySelector('[data-elsewhere="t2"]');
  expect(other).toHaveTextContent('#2×1');
  // The light shade: purple itself is too dark for small text on the glass.
  expect(other).toHaveStyle('--side-color: #d8b4fe');
  press('weapon-less-laser-2');
  expect(orders()).toEqual(['laser-1 > t2']);
  noNumbers();
  const aim = wheel().querySelector('[data-elsewhere="t2"]');
  expect(aim?.querySelector('[data-icon-name="aim"]')).toBeInTheDocument();
  expect(aim).toHaveStyle('--side-color: #d8b4fe');
  press('volley-undo-button');
  rerender(<Battle tokens={tokens.filter((t) => t.unitId !== 't2')} />);
  const hidden = wheel().querySelector<HTMLElement>('[data-elsewhere=""]');
  expect(hidden).toBeInTheDocument();
  expect(hidden?.style.getPropertyValue('--side-color')).toBe('');
  expect(orders()).toHaveLength(2);
  expect(fire()).toBeDisabled();
  noNumbers();
});

it('says nothing about an aimed enemy that has gone out of sight', () => {
  const { ctx, rerender } = board();
  choose('t2');
  act(() => store().focusAttackTarget(null));
  rerender(
    <AttackIntentComposer
      compact
      context={{
        ...ctx,
        viewerTokens: ctx.viewerTokens!.filter(({ unitId }) => unitId !== 't2'),
      }}
    />,
  );
  expect(enemies()).toEqual(['t1']);
  choose('t1');
  const row = by('weapon-type-laser-1');
  expect(row.querySelector('[data-elsewhere]')).toHaveTextContent(/^×1$/);
  expect(by('weapon-pick-laser-1')).toHaveAccessibleName(/→ hidden target/);
  expect(document.body.innerHTML).not.toContain('Enemy Two');
  // The order stands until it is taken back, but it cannot be fired blindly.
  expect(orders()).toHaveLength(2);
  expect(fire()).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Target no longer visible. Undo that order.',
  );
});

it('shows the shot of a weapon under a resting mouse, never under a touch', () => {
  const previewWeapon = jest.fn();
  const surface = {
    shooting: { previewWeapon, choices: new Map(), chooseWeapon: jest.fn() },
  } as unknown as IBattleSurface;
  render(
    <BattleSurface.Provider value={surface}>
      <AttackIntentComposer context={seen(context())} compact />
    </BattleSurface.Provider>,
  );
  choose('t1');
  const over = (pointerType: string) =>
    fireEvent(
      by('weapon-type-laser-2'),
      Object.assign(new MouseEvent('pointerover', { bubbles: true }), {
        pointerType,
      }),
    );
  over('touch');
  expect(previewWeapon).not.toHaveBeenCalled();
  over('mouse');
  expect(previewWeapon).toHaveBeenLastCalledWith('laser-2');
  fireEvent.pointerLeave(by('weapon-type-laser-2'));
  expect(previewWeapon).toHaveBeenLastCalledWith(null);
  expect(orders()).toHaveLength(2);
});

describe('undo', () => {
  it('takes back one whole step at a time', () => {
    board();
    choose('t1');
    press('weapon-less-laser-1');
    expect(orders()).toEqual(['laser-2 > t1']);
    press('volley-undo-button');
    expect(orders()).toEqual(['laser-1 > t1', 'laser-2 > t1']);
    press('volley-undo-button');
    expect(orders()).toEqual([]);
    expect(by('attack-weapon-palette')).toHaveAttribute(
      'data-wheel-side',
      'enemies',
    );
    expect(screen.queryByTestId('volley-undo-button')).toBeNull();
    // The same enemy starts afresh.
    choose('t1');
    expect(orders()).toHaveLength(2);
  });

  it('keeps the torso where it is now', () => {
    board();
    choose('t1');
    act(() => store().setComposedTwist(Facing.Northwest));
    press('volley-undo-button');
    expect(store().attackIntent.composedTwist).toBe(Facing.Northwest);
  });

  it('takes back an order of a battle on a server, which has a draft of its own', () => {
    const draft = createBattleDraft();
    render(
      <BattleDraftContext.Provider value={draft}>
        <AttackIntentComposer context={seen(context())} compact />
      </BattleDraftContext.Provider>,
    );
    act(() => draft.getState().focusAttackTarget('t1'));
    expect(draft.getState().attackIntent.assignments).toHaveLength(2);
    press('volley-undo-button');
    expect(draft.getState().attackIntent.assignments).toEqual([]);
    expect(orders()).toEqual([]);
  });
});

describe('the ways to fire', () => {
  const mode = (id: string) => by(`weapon-mode-${id}`);

  it('lets the player set a flamer to damage or to heat', () => {
    board({ weapons: [weapon('flamer')] });
    choose('t1');
    expect(mode('flamer')).toHaveAccessibleName('flamer fire mode · Damage');
    press('weapon-mode-flamer');
    expect(store().attackIntent.assignments[0]?.mode).toBe('Heat');
    expect(mode('flamer')).toHaveAccessibleName('flamer fire mode · Heat');
    expect(mode('flamer')).toHaveTextContent(/^$/);
    expect(mode('flamer').querySelector('svg')).not.toBeNull();
    expect(fire()).toBeEnabled();
  });

  it('keeps the mode button usable when the chosen trajectory is blocked', () => {
    board({ weapons: [weapon('lrm-5')] });
    choose('t1');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(mode('lrm-5')).toHaveAccessibleName('lrm-5 fire mode · Direct');
    expect(fire()).toBeEnabled();
    const chance = by('weapon-chance-lrm-5').textContent;
    press('weapon-mode-lrm-5');
    expect(fire()).toBeDisabled();
    expect(by('weapon-blocked-reason-lrm-5')).toHaveTextContent(
      'Indirect fire impossible with direct LOS.',
    );
    expect(by('weapon-pick-lrm-5')).toHaveAccessibleName(
      /Indirect fire impossible with direct LOS/,
    );
    expect(by('weapon-chance-lrm-5')).toHaveTextContent('–');
    // The blocked shot can still be taken off.
    expect(by('weapon-less-lrm-5')).not.toHaveAttribute('aria-disabled');
    press('weapon-mode-lrm-5');
    expect(fire()).toBeEnabled();
    expect(by('weapon-chance-lrm-5').textContent).toBe(chance);
    expect(screen.queryByTestId('weapon-blocked-reason-lrm-5')).toBeNull();
  });

  it('lets an MML reach over an obstacle farther than its short-range missiles go', () => {
    const at = (r: number, side: GameSide) => ({
      ...enemyState(0, r),
      side,
      pilotConscious: true,
    });
    const unit = {
      ...ATTACKER_STATE,
      ...at(5, GameSide.Player),
      id: 'a1',
      facing: Facing.North,
      ammoState: {
        lrm: {
          binId: 'lrm',
          weaponType: 'mml-9-lrm',
          location: 'left_torso',
          remainingRounds: 13,
          maxRounds: 13,
          isExplosive: true,
        },
      },
    };
    const session = makeSession();
    session.currentState.units.t1 = at(-7, GameSide.Opponent);
    session.currentState.units.t2 = {
      ...at(-7, GameSide.Player),
      position: { q: 1, r: -7 },
    };
    const grid = makeGrid();
    for (const r of [0, 1]) {
      const hex = grid.hexes.get(`0,${r}`)!;
      grid.hexes.set(`0,${r}`, { ...hex, terrain: 'heavy_woods' });
    }
    board({
      unit,
      session,
      grid,
      weapons: [weapon('mml-9', { name: 'MML 9', damage: 18 })],
    });
    choose('t1');
    expect(store().attackIntent.assignments[0]?.mode).toBe('Indirect');
    expect(by('weapon-chance-mml-9')).toHaveTextContent(/\d%$/);
    expect(fire()).toBeEnabled();
  });
});

describe('the torso', () => {
  /** An enemy hex outside the front arc, but inside it after one twist. */
  function besideTheArc() {
    const coord = { q: 0, r: 0 };
    const arcTo = (facing: Facing, hex: { q: number; r: number }) =>
      determineArc({ unitId: 'a', coord, facing, prone: false }, hex).arc;
    for (const [key, facing] of [
      ['left', Facing.Northwest],
      ['right', Facing.Northeast],
    ] as const)
      for (let q = -3; q <= 3; q++)
        for (let r = -3; r <= 3; r++)
          if (
            (q || r) &&
            arcTo(Facing.North, { q, r }) !== FiringArc.Front &&
            arcTo(facing, { q, r }) === FiringArc.Front
          )
            return { key, q, r };
    throw new Error('no such hex');
  }

  it('brings an enemy into the arc, and out of it again', () => {
    const { key, q, r } = besideTheArc();
    const session = makeSession();
    session.currentState.units.t1 = enemyState(q, r);
    board({ session });
    expect(enemies()).toEqual(['t2']);
    press(`twist-option-${key}`);
    expect(enemies()).toContain('t1');
    press('twist-option-none');
    expect(enemies()).toEqual(['t2']);
    choose('t1');
    expect(by('weapon-pick-laser-1')).toHaveAccessibleName(/arc/i);
    expect(orders()).toEqual([]);
  });

  it('turns exactly left, straight or right relative to the legs, through aim and board rotation', () => {
    const ctx = seen(context());
    const node = (step: 0 | 1) => (
      <TabletopProjectionContext.Provider
        value={createTabletopProjection([{ q: 0, r: 0 }], new Map(), step)}
      >
        <AttackIntentComposer context={ctx} compact />
      </TabletopProjectionContext.Provider>
    );
    const { rerender } = render(node(0));
    const arc = screen.getByRole('radiogroup', { name: 'Torso twist' });
    const buttons = within(arc).getAllByRole('radio');
    expect(buttons).toHaveLength(3);
    expect(buttons[1]).toHaveAttribute('aria-checked', 'true');
    expect(
      buttons.map((b) => b.querySelector('svg')?.getAttribute('data-facing')),
    ).toEqual(['5', '0', '1']);
    fireEvent.click(buttons[0]);
    expect(store().attackIntent.composedTwist).toBe(Facing.Northwest);
    expect(buttons[0]).toHaveAttribute('aria-checked', 'true');
    choose('t1');
    rerender(node(1));
    expect(buttons[0].querySelector('svg')).toHaveAttribute('data-step', '1');
    expect(store().attackIntent.composedTwist).toBe(Facing.Northwest);
    fireEvent.keyDown(buttons[0], { key: 'ArrowRight' });
    expect(store().attackIntent.composedTwist).toBeNull();
    expect(buttons[1]).toHaveFocus();
    fireEvent.click(buttons[2]);
    expect(store().attackIntent.composedTwist).toBe(Facing.Northeast);
    expect(store().attackPlan.selectedWeapons).toEqual([]);
  });
});

describe('the total', () => {
  const hot = {
    weapons: [weapon('hot-gun', { heat: 25 })],
    heatDissipation: 0,
  };
  const chip = (id: string) => by(`ledger-chip-${id}`);

  it('points to the next selection while the volley is empty', () => {
    board();
    expect(by('shot-total')).toHaveTextContent('Pick a target');
    choose('t1');
    expect(by('shot-total')).not.toHaveTextContent('Pick a target');
    press('weapon-less-laser-1');
    press('weapon-less-laser-2');
    expect(by('shot-total')).toHaveTextContent('Add a weapon');
    expect(fire()).toBeDisabled();
    press('weapon-more-laser-1');
    expect(by('shot-total')).not.toHaveTextContent('Add a weapon');
    expect(fire()).toBeEnabled();
  });

  it('keeps Fire in view with its reason, and offers Hold Fire until something is aimed', () => {
    board();
    expect(fire()).toBeDisabled();
    expect(fire()).toHaveAccessibleName('Fire');
    expect(fire()).toHaveAttribute('data-primary-action', 'true');
    expect(by('volley-fire-hint')).toHaveTextContent(
      /assign at least one weapon/i,
    );
    expect(fire()).toHaveAttribute(
      'aria-describedby',
      by('volley-fire-hint').id,
    );
    const hold = by('volley-hold-fire-button');
    expect(hold).toBeEnabled();
    expect(hold).toHaveAccessibleName('Hold Fire');
    expect(hold.textContent).toBe('');
    choose('t1');
    expect(fire()).toBeEnabled();
    expect(fire()).toHaveTextContent(/^2$/);
    expect(screen.queryByTestId('volley-fire-hint')).toBeNull();
    expect(screen.queryByTestId('volley-hold-fire-button')).toBeNull();
  });

  it('counts every target and names the primary', () => {
    board();
    choose('t1');
    choose('t2');
    press('weapon-more-laser-1');
    expect(fire()).toHaveAccessibleName('Fire 2 weapons');
    expect(fire().title).toMatch(
      /^Fire: 1 at Enemy One \(primary\), 1 at Enemy Two\. Expected damage \d/,
    );
  });

  it('counts the heat still to come once', () => {
    render(
      <AttackIntentComposer context={seen(reportedShotContext())} compact />,
    );
    choose('t1');
    // 1 from before, 21 made of which 20 by the guns, 18 shed.
    const heat = by('volley-commit-heat');
    expect(heat).toHaveTextContent('+20 → 4');
    expect(heat).toHaveAccessibleName('Weapon heat +20, end heat 4');
    expect(heat.title).toContain('all heat made 21');
  });

  it('shows the heat checks before they matter, and never lets heat stop the volley', () => {
    board(hot);
    expect(chip('shutdown')).toHaveAttribute('data-chip-state', 'safe');
    expect(chip('ammo')).toHaveAttribute('data-chip-state', 'safe');
    choose('t1');
    expect(chip('shutdown')).toHaveAttribute('data-chip-state', 'risk');
    expect(chip('shutdown')).toHaveTextContent('8+');
    expect(chip('ammo')).toHaveAttribute('data-chip-state', 'risk');
    expect(chip('ammo')).toHaveTextContent('6+');
    expect(fire()).toBeEnabled();
  });

  it('quotes the heat target numbers of a Hot Dog pilot as the heat phase rolls them', () => {
    board({
      ...hot,
      unit: { ...ATTACKER_STATE, abilities: ['hot_dog'] } as IUnitGameState,
    });
    choose('t1');
    // Heat 25: shutdown 8 and ammunition 6, each one lower for Hot Dog.
    expect(chip('shutdown')).toHaveTextContent('7+');
    expect(chip('ammo')).toHaveTextContent('5+');
  });

  it('shows a vehicle no heat, since it keeps none', () => {
    const sides: Record<string, number> = { Front: 20, Rear: 20 };
    board({
      unit: {
        ...ATTACKER_STATE,
        combatState: {
          kind: 'vehicle' as const,
          state: createVehicleCombatState({
            unitId: 'a1',
            motionType: GroundMotionType.TRACKED,
            originalCruiseMP: 4,
            armor: sides,
            structure: sides,
          }),
        },
      },
    });
    expect(screen.queryByTestId('attack-heat-ledger')).toBeNull();
    expect(screen.queryByTestId(/^ledger-chip-/)).toBeNull();
    expect(screen.queryByTestId('volley-commit-heat')).toBeNull();
    expect(fire()).toBeInTheDocument();
  });

  it.each([
    ['OutOfRange', /out of range/i],
    [undefined, /attack was not possible/i],
  ] as const)(
    'explains a refused volley (%s) until the current shooter edits the draft',
    (reason, message) => {
      const { ctx, rerender } = board();
      choose('t1');
      fireEvent.click(fire());
      const events = [
        {
          id: 'refused',
          type: GameEventType.AttackInvalid,
          payload: { attackerId: 'a1', targetId: 't1', reason },
        },
      ];
      rerender(
        <AttackIntentComposer
          compact
          context={{
            ...ctx,
            session: { ...ctx.session!, events } as unknown as IGameSession,
          }}
        />,
      );
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      expect(orders()).toHaveLength(2);
      press('weapon-less-laser-2');
      expect(screen.queryByRole('alert')).toBeNull();
    },
  );
});

describe('the details of a shot', () => {
  it('matches the authoritative map forecast for the reported heavy-woods PPC shot', () => {
    const ctx = seen(reportedShotContext());
    const projection = deriveCombatRangeHexes({
      attacker: ctx.viewerTokens!.find((t) => t.unitId === 'a1')!,
      targetUnitId: 't1',
      tokens: ctx.viewerTokens!,
      grid: ctx.grid!,
      hexes: [{ q: -2, r: -4 }],
      weapons: ctx.weapons,
      combatState: ctx.session!.currentState,
    })[0];
    expect(projection.toHitNumber).toBe(11);
    render(<AttackIntentComposer context={ctx} compact />);
    choose('t1');
    expect(by('weapon-chance-ppc')).toHaveTextContent(/^8%$/);
    expect(
      by('compact-shot-modifiers').querySelector('[data-shot-symbol="roll"]'),
    ).toHaveTextContent('11+');
  });

  it('gives the record heat, damage and ranges, and leaves out what the record lacks', () => {
    const { unmount } = render(
      <AttackIntentComposer context={seen(reportedShotContext())} compact />,
    );
    choose('t1');
    // The heat of the shooter may stand before the heat of the shot.
    const read = (symbol: string) =>
      Array.from(
        by('compact-shot-modifiers').querySelectorAll(
          `[data-shot-symbol="${symbol}"]`,
        ),
      ).at(-1) ?? null;
    expect(read('heat')).toHaveTextContent('+10');
    expect(read('damage')).toHaveTextContent('10');
    expect(by('compact-shot-modifiers')).toHaveTextContent('S/M/L 6/12/18');
    unmount();
    act(() => store().clearAttackIntent());
    board({
      weapons: [
        weapon('no-facts', {
          heat: Number.NaN,
          damage: '',
          ranges: { short: 0, medium: 0, long: 0 },
        }),
      ],
    });
    choose('t1');
    expect(read('heat')).toBeNull();
    expect(read('damage')).toBeNull();
    expect(by('compact-shot-modifiers')).not.toHaveTextContent('S/M/L');
  });

  it('starts with the first weapon ordered, and follows the player from there', () => {
    board();
    choose('t1');
    const current = () =>
      by('weapon-types')
        .querySelector('[aria-current]')
        ?.getAttribute('data-weapon-id');
    expect(current()).toBe('laser-1');
    expect(by('compact-shot-modifiers')).toHaveTextContent('laser-1');
    press('weapon-less-laser-2');
    expect(current()).toBe('laser-2');
  });

  it('goes through the weapons of one type, each by its place', () => {
    board({
      weapons: [
        weapon('arm', { name: 'Laser', location: 'right_arm' }),
        weapon('torso', { name: 'Laser', location: 'left_torso' }),
      ],
    });
    choose('t1');
    const next = () => by('shot-next-mount');
    const places = [next().textContent];
    press('shot-next-mount');
    places.push(next().textContent);
    expect(places.sort()).toEqual(['Laser · LT', 'Laser · RA']);
    expect(next()).toHaveAccessibleName(/of 2/);
  });

  it.each([
    ['a quad', { isQuad: true }, 'right_arm', 'FRL'],
    ["a 'Mech", {}, 'right_arm', 'RA'],
    ['an unknown place', {}, 'Turret', 'Turret'],
  ])('names the place of a weapon on %s', (_name, facts, location, code) => {
    board({
      unit: { ...ATTACKER_STATE, ...facts } as IUnitGameState,
      weapons: [weapon('gun', { location })],
    });
    choose('t1');
    expect(by('compact-shot-modifiers')).toHaveTextContent(`gun · ${code}`);
  });
});

it('is the same menu in a panel as over the map', () => {
  board({}, false);
  choose('t1');
  expect(by('weapon-count-laser-1')).toHaveTextContent('1/1');
  expect(fire()).toBeEnabled();
});

it('renders nothing when inactive', () => {
  const { container } = render(
    <AttackIntentComposer context={context({ active: false })} />,
  );
  expect(container).toBeEmptyDOMElement();
});

it('offers the building instead of the platoon inside it', () => {
  const session = makeSession();
  const hex = { q: 0, r: -3 };
  session.currentState.units.t2 = {
    ...enemyState(hex.q, hex.r),
    unitType: UnitType.INFANTRY,
    unitHeight: 0,
  };
  const grid = makeGrid();
  grid.hexes.set('0,-3', {
    ...grid.hexes.get('0,-3')!,
    terrain: terrainStringFromFeatures([
      { type: TerrainType.Building, level: 1, constructionFactor: 40 },
    ]),
  });
  const ctx = seen(context({ session, grid }));
  const clickHex = jest.fn();
  const clickToken = jest.fn();
  function Battle() {
    const shots = useBattleShots({
      session: {
        ...ctx.session,
        currentState: {
          ...ctx.session!.currentState,
          phase: GamePhase.WeaponAttack,
        },
      },
      attackComposerContext: ctx,
      phaseQueueProjection: { activeSide: GameSide.Player, activeUnitId: 'a1' },
      playerSide: GameSide.Player,
      selectedUnitId: 'a1',
      isPlayerTurn: true,
      visibleEvents: [],
      controls: { handleTokenClick: clickToken, handleHexClick: clickHex },
    } as unknown as IGameplayLayoutViewProps);
    return (
      <BattleSurface.Provider
        value={{ ...shots, panel: null } as unknown as IBattleSurface}
      >
        <AttackIntentComposer context={ctx} compact />
      </BattleSurface.Provider>
    );
  }
  render(<Battle />);
  press('lock-facing');
  expect(enemies()).toEqual(['t1']);
  fireEvent.click(screen.getByText('1 without a shot'));
  const row = screen.getByRole('button', { name: /^Enemy Two/ });
  expect(row).toHaveAccessibleName(new RegExp(INFANTRY_PROTECTED));
  expect(row).toHaveTextContent('Inside a Building');
  fireEvent.click(row);
  expect(clickHex).toHaveBeenCalledWith(hex);
  expect(clickToken).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /^Enemy One/ }));
  expect(clickToken).toHaveBeenCalledWith('t1');
});
