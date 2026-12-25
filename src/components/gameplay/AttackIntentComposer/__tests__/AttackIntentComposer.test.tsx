/**
 * AttackIntentComposer integration test (change `attack-phase-intent-composer`,
 * phase 2, tasks 2.1–2.4). Drives the compose flow through the REAL gameplay
 * store (attackIntent slice + phase-1 derive layer), proving the spec
 * scenarios:
 *
 *  - Composing assigns without declaring (zero-commit guarantee);
 *  - block-at-source rendering with rules-backed reasons (palette);
 *  - twist re-gates palette rows live and un-twist restores (D7);
 *  - always-visible threshold chips whose STATE changes (D10);
 *  - Fire disabled-with-hint until a legal assignment exists; explicit
 *    Hold Fire control present (resolver).
 *
 * The engine commit path is covered by `InteractiveSession.volley.scenario`
 * (single lock, primary-first groups) — here `commitComposedVolley` no-ops
 * without an interactive session, which is exactly the zero-commit check.
 *
 */

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IAttackComposerContext } from '@/lib/battle-session/planning/attackComposerContext';
import type { IHex } from '@/types/gameplay/HexGridInterfaces';

import { deriveTargetArcUnderIntent } from '@/lib/battle-session/planning/attackIntent.derive';
import { useGameplayStore } from '@/stores/useGameplayStore';
import {
  GameEventType,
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
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

import { BattleSurface } from '../../compactBattle/BattleSurface';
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

function assignBothPPCs(): void {
  act(() => useGameplayStore.getState().focusAttackTarget('t1'));
  fireEvent.click(screen.getByTestId('weapon-toggle-ppc-left'));
  fireEvent.click(screen.getByTestId('weapon-toggle-ppc-right'));
}

// =============================================================================
// Tests
// =============================================================================

describe('AttackIntentComposer', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    useGameplayStore.getState().clearAttackIntent();
  });

  it('explains a refused volley until the current shooter edits the draft', () => {
    const original = context({ session: { ...makeSession(), events: [] } });
    const { rerender } = render(<AttackIntentComposer context={original} />);
    act(() => useGameplayStore.getState().focusAttackTarget('t1'));
    fireEvent.click(screen.getByTestId('weapon-toggle-laser-1'));
    fireEvent.click(screen.getByTestId('volley-fire-button'));
    const rejected = {
      ...original,
      session: {
        ...original.session!,
        events: [
          {
            id: 'refused',
            type: GameEventType.AttackInvalid,
            payload: { attackerId: 'a1', targetId: 't1', reason: 'OutOfRange' },
          },
        ],
      } as unknown as IGameSession,
    };
    rerender(<AttackIntentComposer context={rejected} />);
    expect(screen.getByRole('alert')).toHaveTextContent(/out of range/i);
    expect(screen.getByTestId('weapon-toggle-laser-1')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    fireEvent.click(screen.getByTestId('weapon-toggle-laser-2'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('renders nothing when inactive', () => {
    const { container } = render(
      <AttackIntentComposer context={context({ active: false })} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('lets the player set a flamer to damage or to heat', () => {
    const flamer = weapon('flamer');
    render(<AttackIntentComposer context={context({ weapons: [flamer] })} />);
    act(() => useGameplayStore.getState().focusAttackTarget('t1'));
    fireEvent.click(screen.getByTestId('weapon-toggle-flamer'));
    const mode = screen.getByRole('combobox', { name: 'flamer fire mode' });
    expect(mode).toHaveTextContent('DamageHeat');
    fireEvent.change(mode, { target: { value: 'Heat' } });
    expect(useGameplayStore.getState().attackIntent.assignments[0]?.mode).toBe(
      'Heat',
    );
    expect(screen.getByTestId('volley-fire-button')).toBeEnabled();
  });

  it('keeps the mode selector usable when the chosen trajectory is blocked', () => {
    const launcher = weapon('lrm-5');
    render(<AttackIntentComposer context={context({ weapons: [launcher] })} />);
    act(() => useGameplayStore.getState().focusAttackTarget('t1'));
    fireEvent.click(screen.getByTestId('weapon-toggle-lrm-5'));
    const mode = screen.getByRole('combobox', { name: 'lrm-5 fire mode' });
    const fire = screen.getByTestId('volley-fire-button');
    expect(fire).toBeEnabled();
    fireEvent.change(mode, { target: { value: 'Indirect' } });
    expect(fire).toBeDisabled();
    expect(mode).toHaveAccessibleDescription(
      'Indirect fire impossible with direct LOS.',
    );
    expect(screen.queryByTestId('weapon-forecast-lrm-5')).toBeNull();
    fireEvent.change(mode, { target: { value: 'Direct' } });
    expect(fire).toBeEnabled();
    expect(screen.getByTestId('weapon-forecast-lrm-5')).toHaveTextContent(
      'TN 4',
    );
    expect(screen.queryByTestId('weapon-blocked-reason-lrm-5')).toBeNull();
  });

  it('lets an MML reach over an obstacle farther than its short-range missiles go', () => {
    const at = (r: number, side: GameSide) => ({
      ...enemyState(0, r),
      side,
      pilotConscious: true,
    });
    const unit = {
      ...at(5, GameSide.Player),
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
    session.currentState.units.a1 = unit;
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
    const launcher = weapon('mml-9', { name: 'MML 9', damage: 18 });
    render(
      <AttackIntentComposer
        context={context({ unit, session, grid, weapons: [launcher] })}
      />,
    );
    act(() => useGameplayStore.getState().focusAttackTarget('t1'));
    fireEvent.click(screen.getByTestId('weapon-toggle-mml-9'));
    expect(screen.getByTestId('volley-fire-button')).toBeDisabled();

    fireEvent.change(screen.getByTestId('weapon-mode-mml-9'), {
      target: { value: 'Indirect' },
    });

    expect(screen.getByTestId('weapon-forecast-mml-9')).toBeVisible();
    expect(screen.getByTestId('volley-fire-button')).toBeEnabled();
  });

  it('COMPOSING ASSIGNS WITHOUT DECLARING: toggles build intent, nothing commits', () => {
    render(<AttackIntentComposer context={context()} />);

    // Without a focused target, toggles are blocked with the pick-a-target
    // hint (D6 target-first — the palette says why).
    expect(screen.getByTestId('weapon-toggle-laser-1')).toBeDisabled();

    // Focus enemy t1 (the map click path calls this same store action).
    fireEvent.click(screen.getByTestId('weapon-toggle-laser-1')); // no-op while blocked
    act(() => useGameplayStore.getState().focusAttackTarget('t1'));

    fireEvent.click(screen.getByTestId('weapon-toggle-laser-1'));
    fireEvent.click(screen.getByTestId('weapon-toggle-laser-2'));

    // Intent items visible: both weapons assigned against Enemy One.
    expect(useGameplayStore.getState().attackIntent.assignments).toHaveLength(
      2,
    );
    expect(screen.getByTestId('volley-group-t1')).toHaveTextContent(
      '2 weapons → Enemy One',
    );
    expect(screen.getByTestId('volley-group-t1')).toHaveAttribute(
      'data-volley-primary',
      'true',
    );
    // Zero-commit guarantee: no declaration surface was touched.
    expect(useGameplayStore.getState().attackPlan.selectedWeapons).toEqual([]);
    expect(useGameplayStore.getState().session).toBeNull();
  });

  it('quotes the heat target numbers of a Hot Dog pilot as the heat phase rolls them', () => {
    render(
      <AttackIntentComposer
        context={context({
          unit: {
            ...ATTACKER_STATE,
            abilities: ['hot_dog'],
          } as unknown as IUnitGameState,
          weapons: [weapon('hot-gun', { heat: 25 })],
          heatDissipation: 0,
        })}
      />,
    );
    act(() => useGameplayStore.getState().focusAttackTarget('t1'));
    fireEvent.click(screen.getByTestId('weapon-toggle-hot-gun'));

    // Heat 25: shutdown 8 and ammunition 6, each one lower for Hot Dog.
    expect(screen.getByTestId('ledger-chip-shutdown')).toHaveTextContent(
      'TN 7 to avoid',
    );
    expect(screen.getByTestId('ledger-chip-ammo')).toHaveTextContent(
      'TN 5 to avoid',
    );
  });

  it.each([
    ['Multi-Trac', { unitQuirks: ['multi_trac'] }, 'secondary +0'],
    ['Multi-Tasker', { abilities: ['multi_tasker'] }, 'secondary +0'],
  ])(
    'quotes the secondary target penalty left by %s',
    (_name, facts, expected) => {
      const unit = {
        ...ATTACKER_STATE,
        ...facts,
      } as unknown as IUnitGameState;
      const session = makeSession();
      session.currentState.units.a1 = unit;
      render(<AttackIntentComposer context={context({ unit, session })} />);
      act(() => useGameplayStore.getState().focusAttackTarget('t1'));
      fireEvent.click(screen.getByTestId('weapon-toggle-laser-1'));
      act(() => useGameplayStore.getState().focusAttackTarget('t2'));
      fireEvent.click(screen.getByTestId('weapon-toggle-laser-2'));

      expect(
        screen.getByTestId('weapon-secondary-penalty-laser-2'),
      ).toHaveTextContent(expected);
    },
  );

  it('SECOND TARGET SHOWS SECONDARY PENALTY: assignment to a second target renders +1 inline', () => {
    render(<AttackIntentComposer context={context()} />);

    act(() => useGameplayStore.getState().focusAttackTarget('t1'));
    fireEvent.click(screen.getByTestId('weapon-toggle-laser-1'));
    act(() => useGameplayStore.getState().focusAttackTarget('t2'));
    fireEvent.click(screen.getByTestId('weapon-toggle-laser-2'));

    // t2 is in the (twist-free) front arc → +1 secondary penalty inline.
    expect(
      screen.getByTestId('weapon-secondary-penalty-laser-2'),
    ).toHaveTextContent('secondary +1');
    // Assistive tech reads the target and the badge as separate words.
    expect(screen.getByTestId('weapon-assignment-laser-2').textContent).toBe(
      '→ Enemy Two secondary +1',
    );
    expect(screen.getByTestId('volley-group-t2')).not.toHaveAttribute(
      'data-volley-primary',
    );
  });

  describe('blocked reassignment versus invalid assignment', () => {
    /** t2 sits beyond every laser's long range (distance 10 > 9). */
    function farSecondContext(): IAttackComposerContext {
      const session = makeSession();
      (session.currentState.units as Record<string, IUnitGameState>).t2 =
        enemyState(0, -10);
      return context({ session });
    }

    it('names the blocked destination and keeps the valid assigned shot clean', () => {
      render(<AttackIntentComposer context={farSecondContext()} />);
      act(() => useGameplayStore.getState().focusAttackTarget('t1'));
      fireEvent.click(screen.getByTestId('weapon-toggle-laser-1'));
      const forecastBefore = screen.getByTestId(
        'weapon-forecast-laser-1',
      ).textContent;

      act(() => useGameplayStore.getState().focusAttackTarget('t2'));

      // The assignment line names only the assigned target — no reason glued on.
      const assignment = screen.getByTestId('weapon-assignment-laser-1');
      expect(assignment.textContent).toBe('→ Enemy One');
      expect(screen.getByTestId('weapon-forecast-laser-1').textContent).toBe(
        forecastBefore,
      );
      expect(screen.queryByTestId('weapon-blocked-reason-laser-1')).toBeNull();

      // The blocked move is labelled with its destination.
      const reassign = screen.getByTestId('weapon-reassign-blocked-laser-1');
      expect(reassign).toHaveTextContent(
        "Can't move to Enemy Two: out of range",
      );
      expect(reassign).toHaveAttribute(
        'title',
        "Can't reassign to Enemy Two: out of range. The shot on Enemy One stays valid.",
      );
      const toggle = screen.getByTestId('weapon-toggle-laser-1');
      expect(toggle).toBeDisabled();
      expect(toggle).toHaveAccessibleName(
        "laser-1 (RA), assigned to Enemy One, can't move to Enemy Two: out of range",
      );
      expect(toggle).toHaveAccessibleDescription(
        "Can't move to Enemy Two: out of range",
      );
      // Semantics unchanged: still assigned to t1.
      expect(useGameplayStore.getState().attackIntent.assignments).toEqual([
        expect.objectContaining({ weaponId: 'laser-1', targetId: 't1' }),
      ]);
    });

    it('still reports a genuinely blocked assigned shot as the assignment problem', () => {
      const launcher = weapon('lrm-5');
      render(
        <AttackIntentComposer context={context({ weapons: [launcher] })} />,
      );
      act(() => useGameplayStore.getState().focusAttackTarget('t1'));
      fireEvent.click(screen.getByTestId('weapon-toggle-lrm-5'));
      fireEvent.change(screen.getByTestId('weapon-mode-lrm-5'), {
        target: { value: 'Indirect' },
      });

      expect(
        screen.getByTestId('weapon-blocked-reason-lrm-5'),
      ).toHaveTextContent('Indirect fire impossible with direct LOS.');
      expect(screen.queryByTestId('weapon-reassign-blocked-lrm-5')).toBeNull();
      expect(screen.getByTestId('weapon-toggle-lrm-5')).toBeEnabled();
    });

    it('keeps the plain reason for an ordinary unassigned blocked weapon', () => {
      render(<AttackIntentComposer context={farSecondContext()} />);
      act(() => useGameplayStore.getState().focusAttackTarget('t2'));

      expect(
        screen.getByTestId('weapon-blocked-reason-laser-1').textContent,
      ).toBe('out of range');
      expect(
        screen.queryByTestId('weapon-reassign-blocked-laser-1'),
      ).toBeNull();
      expect(screen.getByTestId('weapon-toggle-laser-1')).toHaveAccessibleName(
        'laser-1 (RA) (blocked: out of range)',
      );
    });
  });

  it("offers a prone 'Mech one arm, whichever the player takes first", () => {
    const unit = { ...ATTACKER_STATE, prone: true };
    const session = makeSession();
    session.currentState.units.a1 = unit;
    render(
      <AttackIntentComposer
        context={context({
          unit,
          session,
          weapons: [
            weapon('left', { location: 'LA' }),
            weapon('right', { location: 'RA' }),
            weapon('leg', { location: 'LL' }),
          ],
        })}
      />,
    );
    act(() => useGameplayStore.getState().focusAttackTarget('t1'));
    const toggle = (id: string) => screen.getByTestId(`weapon-toggle-${id}`);
    expect(toggle('leg')).toBeDisabled();
    expect(toggle('left')).toBeEnabled();
    fireEvent.click(toggle('right'));
    expect(toggle('left')).toBeDisabled();
    expect(
      screen.getByText(/fires the weapons of one arm only/),
    ).toBeInTheDocument();
    fireEvent.click(toggle('right'));
    expect(toggle('left')).toBeEnabled();
  });

  it('BLOCK AT SOURCE: destroyed and out-of-range weapons render disabled with reasons', () => {
    render(
      <AttackIntentComposer
        context={context({
          weapons: [
            weapon('operable'),
            weapon('broken', { destroyed: true }),
            weapon('short-reach', { ranges: { short: 1, medium: 1, long: 1 } }),
          ],
        })}
      />,
    );
    act(() => useGameplayStore.getState().focusAttackTarget('t1'));

    expect(screen.getByTestId('weapon-toggle-operable')).toBeEnabled();
    expect(screen.getByTestId('weapon-toggle-broken')).toBeDisabled();
    expect(
      screen.getByTestId('weapon-blocked-reason-broken'),
    ).toHaveTextContent(/destroyed/i);
    expect(screen.getByTestId('weapon-toggle-short-reach')).toBeDisabled();
    expect(
      screen.getByTestId('weapon-blocked-reason-short-reach'),
    ).toHaveTextContent('out of range');
  });

  describe('before a target is focused', () => {
    const weapons = [
      weapon('operable'),
      weapon('short-reach', { ranges: { short: 1, medium: 1, long: 1 } }),
    ];

    it('gives one instruction to pick a target instead of a per-weapon error', () => {
      render(<AttackIntentComposer context={context({ weapons })} />);

      const hints = screen.getAllByTestId('attack-weapon-palette-target-hint');
      expect(hints).toHaveLength(1);
      expect(hints[0]).toHaveTextContent(
        'Select an enemy on the map to assign weapons.',
      );
      for (const id of ['operable', 'short-reach']) {
        expect(screen.queryByTestId(`weapon-blocked-reason-${id}`)).toBeNull();
        const row = screen.getByTestId(`weapon-palette-row-${id}`);
        expect(
          row.querySelector('[data-weapon-blocked-glyph="true"]'),
        ).toBeNull();
        const toggle = screen.getByTestId(`weapon-toggle-${id}`);
        expect(toggle).toBeDisabled();
        expect(toggle).not.toHaveAttribute('data-weapon-blocked');
        expect(toggle.getAttribute('aria-label')).not.toMatch(/blocked/i);
        expect(toggle).toHaveAccessibleDescription(
          'Select an enemy on the map to assign weapons.',
        );
      }
      expect(screen.getByTestId('weapon-stats-operable')).toBeInTheDocument();
    });

    it('drops the instruction and shows genuine reasons once a target is focused', () => {
      render(<AttackIntentComposer context={context({ weapons })} />);
      act(() => useGameplayStore.getState().focusAttackTarget('t1'));

      expect(
        screen.queryByTestId('attack-weapon-palette-target-hint'),
      ).toBeNull();
      expect(screen.getByTestId('weapon-toggle-operable')).toBeEnabled();
      expect(
        screen.getByTestId('weapon-blocked-reason-short-reach'),
      ).toHaveTextContent('out of range');
      expect(screen.getByTestId('weapon-toggle-short-reach')).toHaveAttribute(
        'data-weapon-blocked',
        'true',
      );
    });
  });

  it('TWIST UNLOCKS ARC LIVE: twist re-gates a blocked row, un-twist restores (D7)', () => {
    // Find an enemy hex outside the front arc at base facing but inside it
    // under one of the two twist options — the arc module owns the exact
    // geometry; the composer must consume it live.
    const attacker = { position: { q: 0, r: 0 }, facing: Facing.North };
    let candidate: { q: number; r: number } | null = null;
    let twistKey: 'left' | 'right' = 'right';
    for (const twist of [
      { key: 'left' as const, facing: Facing.Northwest },
      { key: 'right' as const, facing: Facing.Northeast },
    ]) {
      for (let q = -3; q <= 3 && !candidate; q++) {
        for (let r = -3; r <= 3 && !candidate; r++) {
          if (q === 0 && r === 0) continue;
          const hex = { q, r };
          if (
            deriveTargetArcUnderIntent(attacker, null, hex) !==
              FiringArc.Front &&
            deriveTargetArcUnderIntent(attacker, twist.facing, hex) ===
              FiringArc.Front
          ) {
            candidate = hex;
            twistKey = twist.key;
          }
        }
      }
      if (candidate) break;
    }
    expect(candidate).not.toBeNull();

    const session = makeSession();
    (session.currentState.units as Record<string, IUnitGameState>).t1 =
      enemyState(candidate!.q, candidate!.r);
    render(<AttackIntentComposer context={context({ session })} />);
    act(() => useGameplayStore.getState().focusAttackTarget('t1'));

    expect(screen.getByTestId('weapon-toggle-laser-1')).toBeDisabled();
    expect(
      screen.getByTestId('weapon-blocked-reason-laser-1'),
    ).toHaveTextContent(/arc/i);

    fireEvent.click(screen.getByTestId(`twist-option-${twistKey}`));
    expect(screen.getByTestId('weapon-toggle-laser-1')).toBeEnabled();

    fireEvent.click(screen.getByTestId('twist-option-none'));
    expect(screen.getByTestId('weapon-toggle-laser-1')).toBeDisabled();
  });

  it('shows a vehicle no heat forecast, since it keeps no heat', () => {
    const sides: Record<string, number> = { Front: 20, Rear: 20 };
    const unit = {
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
    };
    render(<AttackIntentComposer context={context({ unit })} />);
    const ledger = screen.getByTestId('attack-heat-ledger');
    expect(within(ledger).getByTestId('ledger-expected-damage')).toBeVisible();
    for (const id of [
      'projected-heat',
      'net-heat',
      'weapon-heat',
      'total-heat',
    ])
      expect(screen.queryByTestId('ledger-' + id)).toBeNull();
    expect(screen.queryByTestId(/^ledger-chip-/)).toBeNull();
    expect(screen.queryByTestId('volley-commit-heat')).toBeNull();
  });

  it('ALWAYS-VISIBLE CHIPS (D10): chips render safe and flip to risk as composed heat crosses', () => {
    render(
      <AttackIntentComposer
        context={context({
          weapons: [weapon('hot-gun', { heat: 25 })],
          heatDissipation: 0,
        })}
      />,
    );

    // Chips are present BEFORE any assignment, in the safe state.
    expect(screen.getByTestId('ledger-chip-shutdown')).toHaveAttribute(
      'data-chip-state',
      'safe',
    );
    expect(screen.getByTestId('ledger-chip-ammo')).toHaveAttribute(
      'data-chip-state',
      'safe',
    );

    act(() => useGameplayStore.getState().focusAttackTarget('t1'));
    fireEvent.click(screen.getByTestId('weapon-toggle-hot-gun'));

    // 25 projected heat: shutdown check (TN) + ammo explosion risk — and the
    // volley stays composable and fireable (heat never blocks).
    expect(screen.getByTestId('ledger-chip-shutdown')).toHaveAttribute(
      'data-chip-state',
      'risk',
    );
    expect(screen.getByTestId('ledger-chip-ammo')).toHaveAttribute(
      'data-chip-state',
      'risk',
    );
    expect(screen.getByTestId('volley-fire-button')).toBeEnabled();
  });

  it('EXPLICIT FIRE + HOLD FIRE: Fire disabled with hint until a legal assignment exists', () => {
    render(<AttackIntentComposer context={context()} />);

    expect(screen.getByTestId('volley-fire-button')).toBeDisabled();
    expect(screen.getByTestId('volley-fire-hint')).toHaveTextContent(
      /assign at least one weapon/i,
    );
    expect(screen.getByTestId('volley-hold-fire-button')).toBeEnabled();

    act(() => useGameplayStore.getState().focusAttackTarget('t1'));
    fireEvent.click(screen.getByTestId('weapon-toggle-laser-1'));

    expect(screen.getByTestId('volley-fire-button')).toBeEnabled();
    expect(screen.queryByTestId('volley-fire-hint')).not.toBeInTheDocument();
  });
  it('matches the authoritative map forecast for the reported heavy-woods PPC shot', () => {
    const ctx = reportedShotContext();
    const tokens = Object.entries(ctx.session!.currentState.units).map(
      ([id, unit]) =>
        ({
          unitId: id,
          name: id,
          side: unit.side,
          position: unit.position,
          facing: unit.facing,
          unitType: TokenUnitType.Mech,
          isDestroyed: false,
          isSelected: false,
          isValidTarget: true,
          designation: id,
        }) as IUnitToken,
    );
    const projection = deriveCombatRangeHexes({
      attacker: tokens.find((t) => t.unitId === 'a1')!,
      targetUnitId: 't1',
      tokens,
      grid: ctx.grid!,
      hexes: [{ q: -2, r: -4 }],
      weapons: ctx.weapons,
      combatState: ctx.session!.currentState,
    })[0];
    expect(projection.toHitNumber).toBe(11);
    render(<AttackIntentComposer context={ctx} />);
    assignBothPPCs();
    expect(screen.getByTestId('weapon-forecast-ppc-left')).toHaveTextContent(
      /TN 11.*8%/,
    );
    expect(screen.getByTestId('weapon-forecast-ppc-right')).toHaveTextContent(
      /TN 11.*8%/,
    );
  });

  it('counts banked movement heat once and labels the combined generated heat', () => {
    render(<AttackIntentComposer context={reportedShotContext()} />);
    assignBothPPCs();
    expect(screen.getByTestId('ledger-weapon-heat')).toHaveTextContent(
      'Volley heat 20',
    );
    expect(screen.getByTestId('ledger-net-heat')).toHaveTextContent('net +3');
    expect(screen.getByTestId('ledger-projected-heat')).toHaveTextContent(
      'projected 3',
    );
    expect(screen.getByTestId('ledger-total-heat')).toHaveTextContent(
      /^Generated 21$/,
    );
    expect(screen.getByTestId('ledger-total-heat')).toHaveAttribute(
      'title',
      'Total generated heat',
    );
  });

  describe('ready-card readings before assignment', () => {
    it('previews the authoritative TN and hit chance against the focused target without assigning', () => {
      render(<AttackIntentComposer context={reportedShotContext()} />);
      act(() => useGameplayStore.getState().focusAttackTarget('t1'));

      const preview = screen.getByTestId('weapon-preview-ppc-left');
      expect(preview).toHaveTextContent(/TN 11.*8%/);
      expect(preview).toHaveAttribute('title', 'If assigned to Enemy One');
      expect(preview).toHaveAttribute('data-forecast-kind', 'preview');
      expect(screen.queryByTestId('weapon-forecast-ppc-left')).toBeNull();
      // Reading a preview never composes intent.
      expect(useGameplayStore.getState().attackIntent.assignments).toEqual([]);

      fireEvent.click(screen.getByTestId('weapon-toggle-ppc-left'));
      expect(screen.queryByTestId('weapon-preview-ppc-left')).toBeNull();
      expect(screen.getByTestId('weapon-forecast-ppc-left')).toHaveTextContent(
        /TN 11.*8%/,
      );
      expect(screen.getByTestId('weapon-preview-ppc-right')).toHaveTextContent(
        /TN 11.*8%/,
      );
    });

    it('previews a second target with the same secondary penalty the assignment shows', () => {
      render(<AttackIntentComposer context={context()} />);
      act(() => useGameplayStore.getState().focusAttackTarget('t1'));
      fireEvent.click(screen.getByTestId('weapon-toggle-laser-1'));
      act(() => useGameplayStore.getState().focusAttackTarget('t2'));

      const previewText = screen.getByTestId(
        'weapon-preview-laser-2',
      ).textContent;
      fireEvent.click(screen.getByTestId('weapon-toggle-laser-2'));
      const assignedText = screen.getByTestId(
        'weapon-forecast-laser-2',
      ).textContent;
      expect(previewText?.replace(/^If assigned: /, '')).toBe(assignedText);
    });

    it('shows no reading without a target or for blocked weapons', () => {
      render(
        <AttackIntentComposer
          context={context({
            weapons: [
              weapon('operable'),
              weapon('broken', { destroyed: true }),
              weapon('short-reach', {
                ranges: { short: 1, medium: 1, long: 1 },
              }),
            ],
          })}
        />,
      );
      expect(screen.queryByTestId('weapon-preview-operable')).toBeNull();

      act(() => useGameplayStore.getState().focusAttackTarget('t1'));
      expect(screen.getByTestId('weapon-preview-operable')).toHaveTextContent(
        /TN \d+/,
      );
      expect(screen.queryByTestId('weapon-preview-broken')).toBeNull();
      expect(screen.queryByTestId('weapon-preview-short-reach')).toBeNull();
      expect(
        screen.getByTestId('weapon-blocked-reason-short-reach'),
      ).toBeInTheDocument();
    });
  });

  describe('listed weapon stats', () => {
    it('shows the record heat, damage and short/medium/long range on one desktop line apart from the odds', () => {
      render(<AttackIntentComposer context={reportedShotContext()} />);
      act(() => useGameplayStore.getState().focusAttackTarget('t1'));

      const stats = screen.getByTestId('weapon-stats-ppc-left');
      expect(stats).toHaveAttribute('data-stat-kind', 'listed');
      expect(stats.className).toMatch(/(^|\s)hidden(\s|$)/);
      expect(stats.className).toMatch(/lg:flex/);
      expect(stats.className).toMatch(/whitespace-nowrap/);
      expect(stats.className).not.toMatch(/flex-wrap/);
      expect(
        within(stats).getByTestId('weapon-stat-heat-ppc-left'),
      ).toHaveTextContent(/^Heat\s*10$/);
      expect(
        within(stats).getByTestId('weapon-stat-damage-ppc-left'),
      ).toHaveTextContent(/^Dmg\s*10$/);
      expect(
        within(stats).getByTestId('weapon-stat-range-ppc-left'),
      ).toHaveTextContent(/^Rng\s*6\/12\/18\s*hex$/);
      expect(stats).toHaveTextContent(
        'Listed stats: heat 10, damage 10, range 6/12/18 hexes (short/medium/long)',
      );
      // Listed stats stay a separate element from the projected odds.
      const preview = screen.getByTestId('weapon-preview-ppc-left');
      expect(stats.contains(preview)).toBe(false);
      expect(preview.contains(stats)).toBe(false);
      expect(stats).not.toHaveTextContent(/TN|%/);
    });

    it('omits any stat the weapon record does not carry honestly', () => {
      render(
        <AttackIntentComposer
          context={context({
            weapons: [
              weapon('no-range', {
                damage: '',
                ranges: { short: 0, medium: 0, long: 0 },
              }),
              weapon('no-facts', {
                heat: Number.NaN,
                damage: Number.NaN,
                ranges: { short: 0, medium: 0, long: 0 },
              }),
              weapon('cluster', { damage: '2/msl' }),
            ],
          })}
        />,
      );
      const noRange = screen.getByTestId('weapon-stats-no-range');
      expect(within(noRange).getByTestId('weapon-stat-heat-no-range'));
      expect(screen.queryByTestId('weapon-stat-damage-no-range')).toBeNull();
      expect(screen.queryByTestId('weapon-stat-range-no-range')).toBeNull();
      expect(noRange).toHaveTextContent('Listed stats: heat 4');
      expect(screen.queryByTestId('weapon-stats-no-facts')).toBeNull();
      expect(
        screen.getByTestId('weapon-stat-damage-cluster'),
      ).toHaveTextContent(/^Dmg\s*2\/msl$/);
    });
  });

  describe('compact planning band', () => {
    it('draws from the shared tactical theme tokens, not an inline palette', () => {
      const { container } = render(
        <AttackIntentComposer context={context()} />,
      );
      expect(
        screen.getByTestId('attack-intent-composer').getAttribute('style'),
      ).toBeNull();
      expect(container.innerHTML).not.toMatch(/--aic-|#[0-9a-f]{6}/i);
      expect(screen.getByTestId('attack-intent-composer').className).toMatch(
        /(^|\s)bg-tactical-surface(\s|$)/,
      );
    });

    it('lays out one desktop row with the weapon list as the only scroll region', () => {
      render(<AttackIntentComposer context={context()} />);
      const root = screen.getByTestId('attack-intent-composer');
      expect(root.className).toMatch(/lg:@min-\[36rem\]:grid-cols-/);
      expect(root.className).not.toMatch(/(^|\s)flex-wrap(\s|$)/);
      const list = screen.getByTestId('attack-weapon-palette-list');
      expect(list.className).toMatch(/overflow-y-auto/);
      expect(list.className).toMatch(/lg:@min-\[36rem\]:max-h-/);
      // Twist sits in the weapons header instead of taking its own column.
      expect(
        within(screen.getByTestId('attack-weapons-section')).getByTestId(
          'attack-twist-control',
        ),
      ).toBeInTheDocument();
    });

    it('names the focused working target beside the weapons', () => {
      render(<AttackIntentComposer context={context()} />);
      const readout = screen.getByTestId('attack-focused-target');
      expect(readout).toHaveTextContent(/no target/i);
      expect(readout).not.toHaveAttribute('data-target-id');
      act(() => useGameplayStore.getState().focusAttackTarget('t1'));
      expect(readout).toHaveTextContent('Enemy One');
      expect(readout).toHaveAttribute('data-target-id', 't1');
    });

    it('makes Fire the primary resolution, ahead of Hold Fire', () => {
      render(<AttackIntentComposer context={context()} />);
      const fire = screen.getByTestId('volley-fire-button');
      const hold = screen.getByTestId('volley-hold-fire-button');
      expect(fire).toHaveAttribute('data-primary-action', 'true');
      expect(fire).toHaveAccessibleName('Fire');
      expect(hold).toHaveAccessibleName('Hold Fire');
      expect(
        fire.compareDocumentPosition(hold) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    describe('compact commit footer', () => {
      function renderInCommitHost(ctx: IAttackComposerContext) {
        const commit = document.createElement('div');
        document.body.appendChild(commit);
        const surface = { commit } as unknown as React.ContextType<
          typeof BattleSurface
        >;
        const result = render(
          <BattleSurface.Provider value={surface}>
            <AttackIntentComposer context={ctx} />
          </BattleSurface.Provider>,
        );
        return { commit, ...result };
      }

      afterEach(() => {
        document.body.innerHTML = '';
      });

      it('states the weapons, target and projected heat beside Fire', () => {
        const { commit } = renderInCommitHost(
          context({
            weapons: [weapon('hot-gun', { heat: 25 }), weapon('laser-2')],
            heatDissipation: 0,
          }),
        );
        act(() => useGameplayStore.getState().focusAttackTarget('t1'));
        fireEvent.click(screen.getByTestId('weapon-toggle-hot-gun'));

        const summary = within(commit).getByTestId('volley-commit-summary');
        expect(summary).toHaveTextContent('1 weapon → Enemy One');
        const heat = within(commit).getByTestId('volley-commit-heat');
        expect(heat).toHaveTextContent(
          `Heat ${screen.getByTestId('ledger-projected-heat').lastChild!.textContent}`,
        );
        expect(heat).toHaveAttribute('data-heat-state', 'risk');
        expect(within(commit).getByTestId('volley-fire-button')).toBeEnabled();
      });

      it('marks the heat threshold with the chip glyph and words, not colour alone', () => {
        const { commit } = renderInCommitHost(
          context({
            weapons: [weapon('hot-gun', { heat: 25 })],
            heatDissipation: 0,
          }),
        );
        act(() => useGameplayStore.getState().focusAttackTarget('t1'));
        const heat = within(commit).getByTestId('volley-commit-heat');
        expect(heat).toHaveAttribute('data-heat-state', 'safe');
        expect(heat.querySelector('[data-icon-name]')).toBeNull();
        expect(heat).toHaveTextContent(/^Heat \d+, below thresholds$/);

        fireEvent.click(screen.getByTestId('weapon-toggle-hot-gun'));
        expect(heat).toHaveAttribute('data-heat-state', 'risk');
        // The same glyph the ledger's worst chip shows.
        const chipGlyph = screen
          .getByTestId('ledger-chip-shutdown')
          .querySelector('[data-icon-name]')!
          .getAttribute('data-icon-name');
        expect(
          heat
            .querySelector('[data-icon-name]')
            ?.getAttribute('data-icon-name'),
        ).toBe(chipGlyph);
        expect(heat).toHaveTextContent(/^Heat \d+, threshold roll$/);
      });

      it('counts every assigned target and names the primary', () => {
        const { commit } = renderInCommitHost(context());
        act(() => useGameplayStore.getState().focusAttackTarget('t1'));
        fireEvent.click(screen.getByTestId('weapon-toggle-laser-1'));
        act(() => useGameplayStore.getState().focusAttackTarget('t2'));
        fireEvent.click(screen.getByTestId('weapon-toggle-laser-2'));
        expect(
          within(commit).getByTestId('volley-commit-summary'),
        ).toHaveTextContent('2 weapons → Enemy One +1');
      });

      it('keeps the blocked reason beside the disabled Fire', () => {
        const { commit } = renderInCommitHost(context());
        act(() => useGameplayStore.getState().focusAttackTarget('t1'));
        expect(
          within(commit).getByTestId('volley-commit-summary'),
        ).toHaveTextContent('No weapons → Enemy One');
        const fire = within(commit).getByTestId('volley-fire-button');
        expect(fire).toBeDisabled();
        const hint = within(commit).getByTestId('volley-fire-hint');
        expect(hint).toHaveTextContent(/assign at least one weapon/i);
        expect(fire).toHaveAttribute('aria-describedby', hint.id);
        expect(
          within(commit).getByTestId('volley-hold-fire-button'),
        ).toBeEnabled();
      });

      it('leaves the desktop band without a duplicate summary', () => {
        render(<AttackIntentComposer context={context()} />);
        expect(screen.queryByTestId('volley-commit-summary')).toBeNull();
      });
    });

    it('sizes its columns to its own panel so a narrow desktop panel never overflows', () => {
      const { container } = render(
        <AttackIntentComposer context={context()} />,
      );
      const root = screen.getByTestId('attack-intent-composer');
      expect(container.firstElementChild!.className).toMatch(
        /(^|\s)@container(\s|$)/,
      );
      // Desktop columns still need a desktop viewport and a wide panel.
      expect(root.className).toMatch(/(^|\s)lg:@min-\[36rem\]:grid-cols-/);
      expect(root.className).not.toMatch(/(^|\s)lg:grid-cols-/);
      expect(
        screen.getByTestId('attack-weapon-palette-list').className,
      ).toMatch(/minmax\(min\(13\.5rem,100%\),1fr\)/);
      const twist = screen.getByTestId('attack-twist-control');
      expect(twist.className).toMatch(/(^|\s)flex-wrap(\s|$)/);
      expect(twist.className).not.toMatch(/(^|\s)flex-none(\s|$)/);
      for (const option of within(twist).getAllByRole('radio')) {
        expect(option.className).not.toMatch(/whitespace-nowrap/);
        expect(option.className).toMatch(/(^|\s)min-w-0(\s|$)/);
      }
    });

    it('marks projected heat with the worst threshold consequence', () => {
      render(
        <AttackIntentComposer
          context={context({
            weapons: [weapon('hot-gun', { heat: 25 })],
            heatDissipation: 0,
          })}
        />,
      );
      const projected = screen.getByTestId('ledger-projected-heat');
      expect(projected).toHaveAttribute('data-heat-state', 'safe');
      act(() => useGameplayStore.getState().focusAttackTarget('t1'));
      fireEvent.click(screen.getByTestId('weapon-toggle-hot-gun'));
      expect(projected).toHaveAttribute('data-heat-state', 'risk');
    });
  });

  describe('weapon mount locations', () => {
    it('shows the record-sheet code, names the full location and keeps the source id', () => {
      render(
        <AttackIntentComposer
          context={context({
            weapons: [
              weapon('arm-laser', { location: 'right_arm' }),
              weapon('torso-srm', { location: 'left_torso' }),
            ],
          })}
        />,
      );
      const arm = screen.getByTestId('weapon-location-arm-laser');
      expect(arm).toHaveTextContent('RA');
      expect(arm).not.toHaveTextContent('right_arm');
      expect(arm).toHaveAttribute('title', 'Right Arm');
      expect(arm).toHaveAttribute('data-location', 'right_arm');
      expect(
        screen.getByTestId('weapon-toggle-arm-laser'),
      ).toHaveAccessibleName(/^arm-laser \(Right Arm\)/);
      expect(screen.getByTestId('weapon-location-torso-srm')).toHaveTextContent(
        'LT',
      );
      expect(
        screen.getByTestId('weapon-toggle-torso-srm'),
      ).toHaveAccessibleName(/^torso-srm \(Left Torso\)/);
    });

    it("labels a quad attacker's arm slots as legs", () => {
      render(
        <AttackIntentComposer
          context={context({
            unit: { ...ATTACKER_STATE, isQuad: true } as IUnitGameState,
            weapons: [weapon('leg-laser', { location: 'right_arm' })],
          })}
        />,
      );
      const leg = screen.getByTestId('weapon-location-leg-laser');
      expect(leg).toHaveTextContent('FRL');
      expect(leg).toHaveAttribute('data-location', 'right_arm');
      expect(
        screen.getByTestId('weapon-toggle-leg-laser'),
      ).toHaveAccessibleName(/^leg-laser \(Front Right Leg\)/);
    });

    it('keeps an unknown location as its source string', () => {
      render(
        <AttackIntentComposer
          context={context({
            weapons: [weapon('turret-gun', { location: 'Turret' })],
          })}
        />,
      );
      expect(
        screen.getByTestId('weapon-location-turret-gun'),
      ).toHaveTextContent('Turret');
      expect(
        screen.getByTestId('weapon-toggle-turret-gun'),
      ).toHaveAccessibleName(/^turret-gun \(Turret\)/);
    });
  });
});

describe('compact shooting on the board', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    useGameplayStore.getState().clearAttackIntent();
  });
  function setup(overrides: Partial<IAttackComposerContext> = {}) {
    const original = reportedShotContext();
    const ctx = { ...original, ...overrides };
    const tokens = Object.entries(ctx.session!.currentState.units).map(
      ([id, u]) => ({
        unitId: id,
        side: id === 'a1' ? GameSide.Player : GameSide.Opponent,
        position: u.position,
        unitType: TokenUnitType.Mech,
        facing: u.facing,
        isDestroyed: false,
        visibility: 'visible',
        name: id,
      }),
    ) as unknown as IUnitToken[];
    const context = { ...ctx, viewerTokens: ctx.viewerTokens ?? tokens };
    const node = (step: 0 | 1) => (
      <TabletopProjectionContext.Provider
        value={createTabletopProjection([{ q: 0, r: 0 }], new Map(), step)}
      >
        <AttackIntentComposer context={context} compact />
      </TabletopProjectionContext.Provider>
    );
    const { rerender } = render(node(0));
    return () => rerender(node(1));
  }
  const store = () => useGameplayStore.getState();
  const grip = () => screen.getByTestId('weapon-wheel-grip');
  const palette = () => screen.getByTestId('attack-weapon-palette');
  const current = () => palette().querySelector('[data-current]')!;
  const mount = (id: string) => screen.getByTestId('weapon-toggle-' + id);
  function drag(type: string, y: number, pointerId = 4, x = 275) {
    fireEvent(
      grip(),
      Object.assign(
        new MouseEvent(type, {
          bubbles: true,
          button: 0,
          clientX: x,
          clientY: y,
        }),
        { pointerId, isPrimary: true },
      ),
    );
  }
  it('keeps just the equipped mount in view and retargets the chosen one only after an explicit aim', () => {
    setup();
    expect(grip()).toHaveAttribute('aria-expanded', 'false');
    expect(palette().querySelectorAll('[data-wheel-offset]')).toHaveLength(1);
    act(() => store().focusAttackTarget('t1'));
    fireEvent.click(mount('ppc-left'));
    const one = [{ weaponId: 'ppc-left', targetId: 't1' }];
    expect(store().attackIntent.assignments).toEqual(one);
    fireEvent.click(grip());
    expect(grip()).toHaveAttribute('aria-expanded', 'true');
    expect(palette().querySelectorAll('[data-wheel-offset]')).toHaveLength(2);
    fireEvent.click(mount('ppc-right'));
    expect(grip()).toHaveAttribute('aria-expanded', 'false');
    expect(current()).toBe(mount('ppc-right'));
    expect(store().attackIntent.assignments).toEqual(one);
    expect(store().attackIntent.focusedTargetId).toBeNull();
    act(() => store().focusAttackTarget('t2'));
    const split = [...one, { weaponId: 'ppc-right', targetId: 't2' }];
    expect(store().attackIntent.assignments).toEqual(split);
    act(() => store().focusAttackTarget('t1'));
    expect(store().attackIntent.assignments).toEqual(split);
    fireEvent.click(grip());
    fireEvent.click(mount('ppc-right'));
    act(() => store().focusAttackTarget('t2'));
    expect(store().attackIntent.assignments).toEqual(split);
    fireEvent.click(grip());
    fireEvent.click(mount('ppc-right'));
    act(() => store().focusAttackTarget('t1'));
    expect(store().attackIntent.assignments).toEqual([
      ...one,
      { weaponId: 'ppc-right', targetId: 't1' },
    ]);
    expect(store().attackPlan.selectedWeapons).toEqual([]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('rolls through large loadouts from the closed grip and cannot double-pick on the compatibility click', () => {
    setup({
      weapons: Array.from({ length: 9 }, (_, i) =>
        weapon('gun-' + i, { ranges: { short: 6, medium: 12, long: 18 } }),
      ),
    });
    const before = store().attackIntent;
    drag('pointerdown', 280);
    drag('pointermove', 210);
    expect(grip()).toHaveAttribute('aria-expanded', 'true');
    expect(palette().querySelectorAll('[data-wheel-offset]')).toHaveLength(5);
    expect(current()).toBe(mount('gun-2'));
    expect(store().attackIntent).toBe(before);
    drag('pointermove', 248);
    expect(current()).toBe(mount('gun-1'));
    drag('pointermove', 215, 9);
    expect(current()).toBe(mount('gun-1'));
    drag('pointerup', 248);
    fireEvent.click(grip(), { detail: 1 });
    expect(grip()).toHaveAttribute('aria-expanded', 'false');
    expect(current()).toBe(mount('gun-1'));
    expect(store().attackIntent.assignments).toEqual([]);
    act(() => store().focusAttackTarget('t1'));
    expect(store().attackIntent.assignments).toEqual([
      { weaponId: 'gun-1', targetId: 't1' },
    ]);
  });
  it('keeps a pointed weapon under the finger until release and leaves the original draft alone during preview', () => {
    setup({
      weapons: Array.from({ length: 7 }, (_, i) =>
        weapon('gun-' + i, { ranges: { short: 6, medium: 12, long: 18 } }),
      ),
    });
    const before = store().attackIntent;
    drag('pointerdown', 250);
    drag('pointermove', 214, 4, 190);
    expect(current()).toBe(mount('gun-6'));
    expect(current().parentElement).toHaveAttribute('data-wheel-offset', '-1');
    drag('pointermove', 286, 4, 190);
    expect(current()).toBe(mount('gun-1'));
    expect(current().parentElement).toHaveAttribute('data-wheel-offset', '1');
    expect(store().attackIntent).toBe(before);
    drag('pointerup', 286, 4, 190);
    expect(current()).toBe(mount('gun-1'));
    expect(grip()).toHaveAttribute('aria-expanded', 'false');
    expect(store().attackIntent.assignments).toEqual([]);
    act(() => store().focusAttackTarget('t1'));
    expect(store().attackIntent.assignments).toEqual([
      { weaponId: 'gun-1', targetId: 't1' },
    ]);
  });
  it('discards browsing on an outside action or Escape without consuming the outside tap', () => {
    setup();
    const before = store().attackIntent;
    fireEvent.keyDown(grip(), { key: 'ArrowDown' });
    expect(current()).toBe(mount('ppc-right'));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(grip()).toHaveAttribute('aria-expanded', 'false');
    expect(current()).toBe(mount('ppc-left'));
    fireEvent.click(grip());
    const left = screen.getByTestId('twist-option-left');
    expect(fireEvent.pointerDown(left)).toBe(true);
    expect(grip()).toHaveAttribute('aria-expanded', 'false');
    expect(store().attackIntent).toBe(before);
    fireEvent.click(left);
    expect(store().attackIntent.composedTwist).toBe(Facing.Northwest);
    expect(store().attackIntent.assignments).toEqual([]);
  });
  it('keeps a single mount usable without showing an empty wheel when it is dragged', () => {
    setup({ weapons: [weapon('only')] });
    expect(screen.queryByTestId('weapon-wheel-grip')).toBeNull();
    const only = mount('only');
    fireEvent.pointerDown(only, { button: 0, pointerId: 8, clientY: 122 });
    fireEvent.pointerMove(only, { button: 0, pointerId: 8, clientY: 34 });
    expect(palette()).toHaveAttribute('data-expanded', 'false');
    fireEvent.pointerUp(only, { button: 0, pointerId: 8, clientY: 34 });
    fireEvent.keyDown(only, { key: 'ArrowDown' });
    expect(palette()).toHaveAttribute('data-expanded', 'false');
    expect(store().attackIntent.assignments).toEqual([]);
  });
  it('cancels a drag on lost capture, Escape or pointer cancellation without changing aim, and ignores tiny motions', () => {
    setup();
    act(() => store().focusAttackTarget('t1'));
    const before = store().attackIntent;
    for (const end of ['pointercancel', 'lostpointercapture', 'Escape']) {
      drag('pointerdown', 210);
      drag('pointermove', 174);
      expect(current()).toBe(mount('ppc-right'));
      if (end === 'Escape') fireEvent.keyDown(grip(), { key: end });
      else drag(end, 174);
      drag('pointerup', 174);
      expect(current()).toBe(mount('ppc-left'));
      expect(grip()).toHaveAttribute('aria-expanded', 'false');
      expect(store().attackIntent).toBe(before);
    }
    drag('pointerdown', 230);
    drag('pointermove', 232);
    drag('pointerup', 232);
    fireEvent.click(grip(), { detail: 1 });
    expect(grip()).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(grip(), { key: 'Escape' });
    expect(grip()).toHaveFocus();
    expect(store().attackIntent).toBe(before);
  });
  it('browses past unavailable weapons with keys, wraps and changes the pending choice without accumulating shots', () => {
    setup({
      weapons: Array.from({ length: 8 }, (_, i) =>
        weapon('gun-' + i, {
          destroyed: i === 1,
          ranges: { short: 6, medium: 12, long: 18 },
        }),
      ),
    });
    grip().focus();
    fireEvent.keyDown(grip(), { key: 'ArrowDown' });
    expect(current()).toBe(mount('gun-2'));
    expect(mount('gun-1')).toBeDisabled();
    fireEvent.keyDown(grip(), { key: 'End' });
    expect(current()).toBe(mount('gun-7'));
    fireEvent.keyDown(grip(), { key: 'ArrowDown' });
    expect(current()).toBe(mount('gun-0'));
    fireEvent.keyDown(grip(), { key: 'ArrowUp' });
    fireEvent.keyDown(grip(), { key: 'Enter' });
    expect(grip()).toHaveFocus();
    expect(grip()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(grip());
    fireEvent.click(mount('gun-6'));
    act(() => store().focusAttackTarget('t1'));
    expect(store().attackIntent.assignments).toEqual([
      { weaponId: 'gun-6', targetId: 't1' },
    ]);
  });
  it('can choose a weapon blocked against the old target, never assigning it to an illegal destination', () => {
    setup({
      weapons: [
        weapon('long'),
        weapon('close', { ranges: { short: 1, medium: 2, long: 3 } }),
      ],
    });
    act(() => store().focusAttackTarget('t1'));
    fireEvent.click(grip());
    expect(mount('close')).toBeEnabled();
    fireEvent.click(mount('close'));
    act(() => store().focusAttackTarget('t1'));
    expect(store().attackIntent.assignments).toEqual([]);
    expect(mount('close')).toBeDisabled();
    expect(screen.getByTestId('volley-fire-button')).toBeDisabled();
  });
  it('locks exactly left, straight or right relative to the legs, through aim and board rotation', () => {
    const rotate = setup();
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
    act(() => store().focusAttackTarget('t1'));
    rotate();
    expect(buttons[0].querySelector('svg')).toHaveAttribute('data-step', '1');
    expect(store().attackIntent.composedTwist).toBe(Facing.Northwest);
    fireEvent.keyDown(buttons[0], { key: 'ArrowRight' });
    expect(store().attackIntent.composedTwist).toBeNull();
    expect(buttons[1]).toHaveFocus();
    fireEvent.click(buttons[2]);
    expect(store().attackIntent.composedTwist).toBe(Facing.Northeast);
    expect(store().attackPlan.selectedWeapons).toEqual([]);
  });
  it('stages two weapons before choosing an enemy and uses the real forecast without declaring', () => {
    setup();
    const first = screen.getByTestId('weapon-toggle-ppc-left');
    expect(first).toBeEnabled();
    fireEvent.click(first);
    fireEvent.click(screen.getByTestId('weapon-wheel-grip'));
    const second = screen.getByTestId('weapon-toggle-ppc-right');
    fireEvent.click(second);
    expect(store().attackIntent.assignments).toHaveLength(0);
    expect(screen.getByTestId('volley-fire-button')).toBeDisabled();
    act(() => store().focusAttackTarget('t1'));
    expect(store().attackIntent.assignments).toEqual([
      { weaponId: 'ppc-left', targetId: 't1' },
      { weaponId: 'ppc-right', targetId: 't1' },
    ]);
    expect(screen.getByTestId('volley-fire-button')).toBeEnabled();
    expect(screen.getByTestId('weapon-forecast-ppc-right')).toHaveTextContent(
      /TN \d+/,
    );
    expect(screen.getByTestId('compact-shot-stats')).toHaveTextContent('PPC');
    expect(store().attackPlan.selectedWeapons).toEqual([]);
    fireEvent.click(screen.getByTestId('weapon-toggle-ppc-right'));
    expect(store().attackIntent.assignments).toHaveLength(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
  it('queues the next ready mount on the same enemy and removes the last shot without changing focus', () => {
    const c = reportedShotContext();
    const [first, second] = c.weapons;
    setup({
      weapons: [
        first,
        weapon('spent', { firedThisTurn: true }),
        weapon('out', { ranges: { short: 1, medium: 2, long: 3 } }),
        second,
      ],
    });
    act(() => store().focusAttackTarget('t1'));
    const add = screen.getByTestId('compact-add-shot');
    fireEvent.click(add);
    expect(store().attackIntent.assignments).toEqual([
      { targetId: 't1', weaponId: first.id },
    ]);
    fireEvent.click(screen.getByTestId('weapon-wheel-grip'));
    expect(screen.getByTestId('weapon-toggle-spent')).toBeDisabled();
    fireEvent.click(screen.getByTestId('weapon-wheel-grip'));
    expect(add).toHaveAttribute('data-weapon-id', second.id);
    fireEvent.click(add);
    expect(store().attackIntent.assignments).toHaveLength(2);
    expect(screen.queryByTestId('compact-add-shot')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Undo last shot' }));
    expect(store().attackIntent.focusedTargetId).toBe('t1');
    expect(store().attackIntent.assignments).toEqual([
      { targetId: 't1', weaponId: first.id },
    ]);
    expect(screen.getByTestId('compact-add-shot')).toHaveAttribute(
      'data-weapon-id',
      second.id,
    );
    expect(store().attackPlan.selectedWeapons).toEqual([]);
  });
  it('leaves a blocked weapon out of the volley and a prone shooter has no torso switch', () => {
    const c = reportedShotContext();
    setup({
      unit: { ...c.unit!, prone: true },
      weapons: [weapon('out', { ranges: { short: 1, medium: 2, long: 3 } })],
    });
    expect(
      screen.queryByRole('radiogroup', { name: 'Torso twist' }),
    ).toBeNull();
    fireEvent.click(screen.getByTestId('weapon-toggle-out'));
    act(() => store().focusAttackTarget('t1'));
    expect(store().attackIntent.assignments).toHaveLength(0);
    expect(screen.getByTestId('volley-fire-button')).toBeDisabled();
  });
  it('keeps target-first firing, can change mode without a select popup, and explains a blocked trajectory', () => {
    setup({ weapons: [weapon('lrm-5', { name: 'LRM 5' })] });
    act(() => store().focusAttackTarget('t1'));
    fireEvent.click(screen.getByTestId('weapon-toggle-lrm-5'));
    expect(store().attackIntent.assignments[0]?.targetId).toBe('t1');
    expect(screen.queryByRole('combobox')).toBeNull();
    const mode = screen.getByRole('button', { name: /LRM 5 fire mode/i });
    fireEvent.click(mode);
    expect(store().attackIntent.assignments[0]?.mode).toBe('Indirect');
    expect(screen.getByTestId('volley-fire-button')).toBeDisabled();
    expect(screen.getByTestId('weapon-blocked-reason-lrm-5')).toBeVisible();
    fireEvent.click(mode);
    expect(screen.getByTestId('volley-fire-button')).toBeEnabled();
  });
});
