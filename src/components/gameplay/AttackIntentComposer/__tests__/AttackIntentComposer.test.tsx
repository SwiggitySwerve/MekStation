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
 * @spec openspec/changes/attack-phase-intent-composer/specs/tactical-attack-intent/spec.md
 */

import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import type { IHex } from '@/types/gameplay/HexGridInterfaces';

import { useGameplayStore } from '@/stores/useGameplayStore';
import { deriveTargetArcUnderIntent } from '@/stores/useGameplayStore.attackIntent.derive';
import {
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
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';

import type { IAttackComposerContext } from '../composer.types';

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

  it('renders nothing when inactive', () => {
    const { container } = render(
      <AttackIntentComposer context={context({ active: false })} />,
    );
    expect(container).toBeEmptyDOMElement();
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

  it('TWIST UNLOCKS ARC LIVE: twist re-gates a blocked row, un-twist restores (D7)', () => {
    // Find an enemy hex outside the front arc at base facing but inside it
    // under one of the two twist options — the arc module owns the exact
    // geometry; the composer must consume it live.
    const attacker = { position: { q: 0, r: 0 }, facing: Facing.North };
    let candidate: { q: number; r: number } | null = null;
    let twistKey: 'left' | 'right' = 'right';
    // Canonical twist mapping (`getTwistedFacing`): left = +1 hexside
    // (North → Northeast), right = -1 (North → Northwest).
    for (const twist of [
      { key: 'left' as const, facing: Facing.Northeast },
      { key: 'right' as const, facing: Facing.Northwest },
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
      expect(root.className).toMatch(/lg:grid-cols-/);
      expect(root.className).not.toMatch(/(^|\s)flex-wrap(\s|$)/);
      const list = screen.getByTestId('attack-weapon-palette-list');
      expect(list.className).toMatch(/overflow-y-auto/);
      expect(list.className).toMatch(/lg:max-h-/);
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
