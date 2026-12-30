/**
 * GM / referee command family tests.
 *
 * Registry-level mode-gating (GM commands only appear when
 * shellMode === 'gm') is covered in the registry test; this file
 * verifies the command shapes themselves.
 */

import { GM_TACTICAL_PREVIEW_ACTION_ID } from '@/lib/interventions';
import { GamePhase } from '@/types/gameplay';

import { makeCtx } from '../../__tests__/tacticalCommandFixtures.test-helpers';
import { buildGmReferralCommands } from '../gmReferralCommands';

const UNIT_SCOPED_COMMAND_IDS = [
  'gm.set-position-facing',
  'gm.set-damage',
  'gm.set-heat-ammo',
  'gm.set-lifecycle',
] as const;

const AVAILABLE_UNIT_CONTEXTS = [
  { activeUnitId: null, selectedUnitId: 'unit-selected' },
  { activeUnitId: 'unit-active', selectedUnitId: null },
  { activeUnitId: 'unit-active', selectedUnitId: 'unit-selected' },
] as const;

describe('gmReferralCommands', () => {
  const commands = buildGmReferralCommands();

  it('offers every correction', () => {
    // Written out: the commands are built from the adapter's own id list.
    expect(commands.map((c) => c.id)).toEqual([
      'gm.advance-phase',
      'gm.set-position-facing',
      'gm.set-damage',
      'gm.set-heat-ammo',
      'gm.set-initiative',
      'gm.set-lifecycle',
      'gm.correct-attack',
      'gm.restore-equipment',
      'gm.set-objective',
    ]);
  });

  it('all GM commands are in category gm', () => {
    for (const command of commands) {
      expect(command.category).toBe('gm');
    }
  });

  it('unit-scoped GM corrections can use selected or active unit context', () => {
    for (const id of UNIT_SCOPED_COMMAND_IDS) {
      const cmd = commands.find((command) => command.id === id)!;
      for (const context of AVAILABLE_UNIT_CONTEXTS) {
        expect(cmd.availability(makeCtx(context))).toEqual({
          available: true,
        });
      }
      expect(
        cmd.availability(makeCtx({ activeUnitId: null, selectedUnitId: null })),
      ).toEqual({
        available: false,
        reason: 'Select a unit for its orders',
      });
    }
  });

  it('advance-phase is always available (force-advance bypass)', () => {
    const cmd = commands.find((c) => c.id === 'gm.advance-phase')!;
    expect(
      cmd.availability(makeCtx({ activeUnitId: null, canAct: false })),
    ).toEqual({
      available: true,
    });
    expect(cmd.requiresConfirmation).toBe(true);
  });

  it('commits structured GM intervention preview intents instead of legacy stubs', () => {
    const advance = commands.find((c) => c.id === 'gm.advance-phase')!;
    const damage = commands.find((c) => c.id === 'gm.set-damage')!;

    expect(advance.commit(makeCtx())).toEqual({
      actionId: GM_TACTICAL_PREVIEW_ACTION_ID,
      payload: {
        commandId: 'gm.advance-phase',
        activeUnitId: 'unit-a',
        selectedUnitId: 'unit-a',
        targetUnitId: null,
        phase: GamePhase.Movement,
      },
    });
    expect(damage.commit(makeCtx()).actionId).toBe(
      GM_TACTICAL_PREVIEW_ACTION_ID,
    );
  });
});
