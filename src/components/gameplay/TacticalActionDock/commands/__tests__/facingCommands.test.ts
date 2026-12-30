/**
 * Facing command family tests.
 */

import { GamePhase } from '@/types/gameplay';

import { makeCtx } from '../../__tests__/tacticalCommandFixtures.test-helpers';
import { buildFacingCommands } from '../facingCommands';

describe('facingCommands', () => {
  const commands = buildFacingCommands();

  it('exposes rotate-left / rotate-right / torso-twist', () => {
    expect(commands.map((c) => c.id)).toEqual([
      'facing.rotate-left',
      'facing.rotate-right',
      'facing.torso-twist',
    ]);
  });

  it('identifies the round an equipment order takes effect without changing its name', () => {
    const [order] = buildFacingCommands(
      makeCtx({
        movementComposerActive: true,
        attackComposerActive: true,
        activeUnitEquipmentOrders: [
          {
            label: 'Turn On',
            detail: 'Cannot turn left this turn. Takes effect next turn.',
            on: true,
          },
        ],
      }),
    );
    expect(order.label).toBe('Turn On');
    expect(order.confirmationDetail).toBe(
      'Cannot turn left this round. Takes effect next round.',
    );
  });

  it('torso-twist applies in WeaponAttack phase (not Movement)', () => {
    const cmd = commands.find((c) => c.id === 'facing.torso-twist')!;
    expect(cmd.phaseConstraints).toEqual([GamePhase.WeaponAttack]);
  });

  it('rotate-left disabled-with-reason when no unit is active', () => {
    const cmd = commands.find((c) => c.id === 'facing.rotate-left')!;
    const result = cmd.availability(makeCtx({ activeUnitId: null }));
    expect(result.available).toBe(false);
  });

  it('rotate-right commit dispatches facing-right actionId', () => {
    const cmd = commands.find((c) => c.id === 'facing.rotate-right')!;
    expect(cmd.commit(makeCtx()).actionId).toBe('facing-right');
  });

  it('labels no unbound hotkey (Q/D/E rotate the camera, T has no handler)', () => {
    expect(commands.map((c) => c.hotkey)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  it('withholds in-place rotation while the composer owns the order', () => {
    expect(
      buildFacingCommands(makeCtx({ movementComposerActive: true })).map(
        (c) => c.id,
      ),
    ).toEqual(['facing.torso-twist']);
  });

  it('withholds the immediate torso twist while the attack composer owns the order', () => {
    const composerIds = buildFacingCommands(
      makeCtx({ phase: GamePhase.WeaponAttack, attackComposerActive: true }),
    ).map((c) => c.id);
    expect(composerIds).not.toContain('facing.torso-twist');
    expect(composerIds).toEqual(['facing.rotate-left', 'facing.rotate-right']);
  });

  it('rotate-left commit dispatches facing-left actionId', () => {
    const cmd = commands.find((c) => c.id === 'facing.rotate-left')!;
    expect(cmd.commit(makeCtx()).actionId).toBe('facing-left');
  });

  it('torso-twist commit carries a source-backed direction payload', () => {
    const cmd = commands.find((c) => c.id === 'facing.torso-twist')!;
    expect(cmd.commit(makeCtx({ phase: GamePhase.WeaponAttack }))).toEqual({
      actionId: 'torso-twist',
      payload: { direction: 'left' },
    });
  });
});
