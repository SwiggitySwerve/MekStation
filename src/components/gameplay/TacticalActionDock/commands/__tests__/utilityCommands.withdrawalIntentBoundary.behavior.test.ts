import { buildUtilityCommands } from '@/components/gameplay/TacticalActionDock/commands/utilityCommands';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { GAME_INTENT_TYPES, GamePhase } from '@/types/gameplay';
import { IntentPayloadSchema } from '@/types/multiplayer/Protocol';

describe('withdrawal command intent boundary', () => {
  it('distinguishes the helper-only command from the integrated edge-picking control', () => {
    const withdrawCommand = buildUtilityCommands().find(
      (command) => command.id === 'utility.withdraw',
    );

    expect(withdrawCommand).toBeDefined();
    expect(
      withdrawCommand?.availability({
        activeUnitId: 'player-1',
        selectedUnitId: 'player-1',
        targetUnitId: null,
        hoveredHex: null,
        phase: GamePhase.Movement,
        canAct: true,
      }),
    ).toEqual({ available: true });
    expect(withdrawCommand?.commit({} as never)).toEqual({
      actionId: 'withdraw',
      payload: {},
    });

    expect(GAME_INTENT_TYPES).toContain('withdraw');
    expect(
      toServerIntent({
        type: 'withdraw',
        payload: { unitId: 'player-1', edge: 'north' },
        authorPeerId: 'player-peer',
      }),
    ).toEqual({
      kind: 'Withdraw',
      unitId: 'player-1',
      edge: 'north',
    });
    expect(
      IntentPayloadSchema.safeParse({
        kind: 'Withdraw',
        unitId: 'player-1',
        edge: 'north',
      }).success,
    ).toBe(true);
  });
});
