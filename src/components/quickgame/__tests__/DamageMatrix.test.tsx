import { render, screen, within } from '@testing-library/react';
import React from 'react';
import '@testing-library/jest-dom';
import type { IGameEvent } from '@/types/gameplay';
import type { IQuickGameUnit } from '@/types/quickgame/QuickGameInterfaces';

import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';

import { DamageMatrix } from '../DamageMatrix';

function createMockUnit(
  overrides: Partial<IQuickGameUnit> = {},
): IQuickGameUnit {
  return {
    instanceId: 'unit-1',
    sourceUnitId: 'atlas-as7d',
    name: 'Atlas AS7-D',
    chassis: 'Atlas',
    variant: 'AS7-D',
    bv: 1897,
    tonnage: 100,
    gunnery: 4,
    piloting: 5,
    maxArmor: { head: 9 },
    maxStructure: { head: 3 },
    armor: { head: 9 },
    structure: { head: 3 },
    heat: 0,
    isDestroyed: false,
    isWithdrawn: false,
    ...overrides,
  };
}

function createDamageEvent(
  sourceUnitId: string | undefined,
  targetUnitId: string,
  damage: number,
  eventId: string = `event-${Math.random()}`,
): IGameEvent {
  return {
    id: eventId,
    gameId: 'test-game',
    sequence: 1,
    timestamp: '2025-01-01T00:00:00Z',
    type: GameEventType.DamageApplied,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    payload: {
      unitId: targetUnitId,
      location: 'center_torso',
      damage,
      armorRemaining: 10,
      structureRemaining: 10,
      locationDestroyed: false,
      sourceUnitId,
    },
  };
}

function createNonDamageEvent(): IGameEvent {
  return {
    id: 'event-start',
    gameId: 'test-game',
    sequence: 1,
    timestamp: '2025-01-01T00:00:00Z',
    type: GameEventType.GameStarted,
    turn: 1,
    phase: GamePhase.Initiative,
    payload: {
      firstSide: GameSide.Player,
    },
  };
}

function createAttackResolvedEvent(
  attackerId: string,
  targetId: string,
  hit: boolean,
): IGameEvent {
  return {
    id: `attack-${attackerId}-${targetId}`,
    gameId: 'test-game',
    sequence: 1,
    timestamp: '2025-01-01T00:00:00Z',
    type: GameEventType.AttackResolved,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    payload: {
      attackerId,
      targetId,
      weaponId: 'medium-laser',
      roll: hit ? 9 : 3,
      toHitNumber: 7,
      hit,
    },
  };
}

describe('DamageMatrix', () => {
  describe('Empty State', () => {
    it('renders empty state when no damage events', () => {
      render(<DamageMatrix events={[]} units={[]} />);

      expect(screen.getByText('No Damage Dealt')).toBeInTheDocument();
      expect(
        screen.getByText('No combat damage was recorded in this battle.'),
      ).toBeInTheDocument();
    });

    it('renders empty state when events exist but no damage events', () => {
      render(<DamageMatrix events={[createNonDamageEvent()]} units={[]} />);

      expect(screen.getByText('No Damage Dealt')).toBeInTheDocument();
    });
  });

  describe('Unit Names Display', () => {
    it('displays unit names in headers when units are provided', () => {
      const unit1 = createMockUnit({ instanceId: 'unit-1', name: 'Atlas' });
      const unit2 = createMockUnit({ instanceId: 'unit-2', name: 'Centurion' });
      const units = [unit1, unit2];

      const events = [createDamageEvent('unit-1', 'unit-2', 10, 'dmg-1')];

      render(<DamageMatrix events={events} units={units} />);

      expect(screen.getByText('Atlas')).toBeInTheDocument();
      expect(screen.getByText('Centurion')).toBeInTheDocument();
    });

    it('falls back to instanceId when unit not found', () => {
      const events = [createDamageEvent('unknown', 'target', 10, 'dmg-1')];

      render(<DamageMatrix events={events} units={[]} />);

      expect(screen.getByText('unknown')).toBeInTheDocument();
      expect(screen.getByText('target')).toBeInTheDocument();
    });

    it('shows long unit names in full', () => {
      const longNameUnit = createMockUnit({
        instanceId: 'unit-1',
        name: 'Battlemaster BLR-1G',
      });
      const targetUnit = createMockUnit({
        instanceId: 'unit-2',
        name: 'Atlas',
      });

      const events = [createDamageEvent('unit-1', 'unit-2', 10, 'dmg-1')];

      render(
        <DamageMatrix events={events} units={[longNameUnit, targetUnit]} />,
      );

      expect(screen.getByText('Battlemaster BLR-1G')).toBeInTheDocument();
    });
  });

  describe('Damage Values Display', () => {
    it('shows damage values in cells', () => {
      const unit1 = createMockUnit({ instanceId: 'unit-1', name: 'Unit A' });
      const unit2 = createMockUnit({ instanceId: 'unit-2', name: 'Unit B' });

      const events = [createDamageEvent('unit-1', 'unit-2', 25, 'dmg-1')];

      render(<DamageMatrix events={events} units={[unit1, unit2]} />);

      const cells = screen.getAllByText('25');
      expect(cells.length).toBeGreaterThan(0);
    });

    it('aggregates multiple damage events between same units', () => {
      const unit1 = createMockUnit({ instanceId: 'unit-1', name: 'Unit A' });
      const unit2 = createMockUnit({ instanceId: 'unit-2', name: 'Unit B' });

      const events = [
        createDamageEvent('unit-1', 'unit-2', 10, 'dmg-1'),
        createDamageEvent('unit-1', 'unit-2', 15, 'dmg-2'),
        createDamageEvent('unit-1', 'unit-2', 5, 'dmg-3'),
      ];

      render(<DamageMatrix events={events} units={[unit1, unit2]} />);

      const cells = screen.getAllByText('30');
      expect(cells.length).toBeGreaterThan(0);
    });
  });

  describe('Self-Damage Highlighting', () => {
    it('highlights self-damage cells with different styling', () => {
      const unit1 = createMockUnit({ instanceId: 'unit-1', name: 'Unit A' });

      const events = [createDamageEvent('unit-1', 'unit-1', 5, 'dmg-1')];

      render(<DamageMatrix events={events} units={[unit1]} />);

      const selfDamageCell = screen.getByTestId('self-damage-cell');
      expect(selfDamageCell).toBeInTheDocument();
      expect(selfDamageCell).toHaveClass(
        'bg-surface-raised',
        'text-text-theme-muted',
      );
    });
  });

  describe('Row and Column Totals', () => {
    it('shows Total Dealt column header', () => {
      const unit1 = createMockUnit({ instanceId: 'unit-1', name: 'Unit A' });
      const unit2 = createMockUnit({ instanceId: 'unit-2', name: 'Unit B' });

      const events = [createDamageEvent('unit-1', 'unit-2', 10, 'dmg-1')];

      render(<DamageMatrix events={events} units={[unit1, unit2]} />);

      expect(screen.getByText('Total Dealt')).toBeInTheDocument();
    });

    it('shows Total Received row header', () => {
      const unit1 = createMockUnit({ instanceId: 'unit-1', name: 'Unit A' });
      const unit2 = createMockUnit({ instanceId: 'unit-2', name: 'Unit B' });

      const events = [createDamageEvent('unit-1', 'unit-2', 10, 'dmg-1')];

      render(<DamageMatrix events={events} units={[unit1, unit2]} />);

      expect(screen.getByText('Total Received')).toBeInTheDocument();
    });

    it('calculates correct row totals (damage dealt)', () => {
      const unit1 = createMockUnit({ instanceId: 'unit-1', name: 'Unit A' });
      const unit2 = createMockUnit({ instanceId: 'unit-2', name: 'Unit B' });
      const unit3 = createMockUnit({ instanceId: 'unit-3', name: 'Unit C' });

      const events = [
        createDamageEvent('unit-1', 'unit-2', 10, 'dmg-1'),
        createDamageEvent('unit-1', 'unit-3', 15, 'dmg-2'),
      ];

      render(<DamageMatrix events={events} units={[unit1, unit2, unit3]} />);

      const cells = screen.getAllByText('25');
      expect(cells.length).toBeGreaterThan(0);
    });

    it('calculates correct column totals (damage received)', () => {
      const unit1 = createMockUnit({ instanceId: 'unit-1', name: 'Unit A' });
      const unit2 = createMockUnit({ instanceId: 'unit-2', name: 'Unit B' });

      const events = [
        createDamageEvent('unit-1', 'unit-2', 10, 'dmg-1'),
        createDamageEvent('unit-1', 'unit-2', 20, 'dmg-2'),
      ];

      render(<DamageMatrix events={events} units={[unit1, unit2]} />);

      const cells = screen.getAllByText('30');
      expect(cells.length).toBeGreaterThan(0);
    });

    it('shows grand total in corner cell', () => {
      const unit1 = createMockUnit({ instanceId: 'unit-1', name: 'Unit A' });
      const unit2 = createMockUnit({ instanceId: 'unit-2', name: 'Unit B' });

      const events = [
        createDamageEvent('unit-1', 'unit-2', 10, 'dmg-1'),
        createDamageEvent('unit-2', 'unit-1', 15, 'dmg-2'),
      ];

      render(<DamageMatrix events={events} units={[unit1, unit2]} />);

      const cells = screen.getAllByText('25');
      expect(cells.length).toBeGreaterThan(0);
    });
  });

  describe('Damage Credit', () => {
    it('credits sourceless damage to the directly preceding hit and notes it', () => {
      const unit1 = createMockUnit({ instanceId: 'unit-1', name: 'Unit A' });
      const unit2 = createMockUnit({ instanceId: 'unit-2', name: 'Unit B' });
      const events = [
        createAttackResolvedEvent('unit-1', 'unit-2', true),
        createDamageEvent(undefined, 'unit-2', 7, 'dmg-1'),
      ];

      render(<DamageMatrix events={events} units={[unit1, unit2]} />);

      expect(screen.queryByTitle('Self/Environment')).not.toBeInTheDocument();
      expect(screen.queryByText('Unattributed')).not.toBeInTheDocument();
      expect(screen.getByText('Unit A')).toBeInTheDocument();
      expect(
        screen.getByTestId('damage-matrix-inferred-note'),
      ).toHaveTextContent(
        '7 damage credited from the recorded hit that immediately preceded it; the damage events did not name a source.',
      );
    });

    it('labels sourceless damage without a reliable hit as Unattributed', () => {
      const unit2 = createMockUnit({ instanceId: 'unit-2', name: 'Unit B' });
      const events = [
        createAttackResolvedEvent('unit-1', 'unit-2', false),
        createDamageEvent(undefined, 'unit-2', 7, 'dmg-1'),
      ];

      render(<DamageMatrix events={events} units={[unit2]} />);

      expect(screen.getByText('Unattributed')).toBeInTheDocument();
      expect(screen.queryByTitle('Self/Environment')).not.toBeInTheDocument();
      expect(
        screen.queryByTestId('damage-matrix-inferred-note'),
      ).not.toBeInTheDocument();
    });

    it('shows no inferred note when every source is explicit', () => {
      const unit1 = createMockUnit({ instanceId: 'unit-1', name: 'Unit A' });
      const unit2 = createMockUnit({ instanceId: 'unit-2', name: 'Unit B' });
      const events = [createDamageEvent('unit-1', 'unit-2', 10, 'dmg-1')];

      render(<DamageMatrix events={events} units={[unit1, unit2]} />);

      expect(
        screen.queryByTestId('damage-matrix-inferred-note'),
      ).not.toBeInTheDocument();
    });
  });

  describe('Accessibility', () => {
    it('has data-testid for matrix container', () => {
      const unit1 = createMockUnit({ instanceId: 'unit-1', name: 'Unit A' });
      const events = [createDamageEvent('unit-1', 'unit-1', 5, 'dmg-1')];

      render(<DamageMatrix events={events} units={[unit1]} />);

      expect(screen.getByTestId('damage-matrix')).toBeInTheDocument();
    });

    it('labels each value for a phone and leaves out units that were not hit', () => {
      const units = ['Atlas', 'Locust'].map((name, i) =>
        createMockUnit({ instanceId: `unit-${i}`, name }),
      );
      const events = [
        createDamageEvent('unit-0', 'unit-1', 10, 'dmg-1'),
        createDamageEvent('unit-1', 'unit-0', 4, 'dmg-2'),
      ];

      render(<DamageMatrix events={events} units={units} />);

      const row = screen
        .getByRole('rowheader', { name: 'Atlas' })
        .closest('tr')!;
      const hit = within(row)
        .getAllByRole('cell')
        .filter((cell) => !cell.className.includes(':hidden'))
        .map((cell) => [cell.getAttribute('data-label'), cell.textContent]);
      expect(hit).toEqual([
        ['Damage to Locust', '10'],
        ['Total Dealt', '10'],
      ]);
    });
  });
});
