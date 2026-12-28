import {
  GameSide,
  addC3Network,
  createC3MasterSlaveNetwork,
  createC3Unit,
  createEmptyC3State,
  createUnit,
  createWeaponAttackState,
  type IGameState,
} from './weaponAttackToHitModifiers.behavior.test-helpers';

/**
 * `player-1` at q 5 fires at the target at q 0 with `spotter-1` on the same C3
 * network. With `lostMaster`, a destroyed `master-1` is the network's master
 * and `player-1` one of its slaves.
 */
export function createC3Scenario(options: {
  networkId: string;
  spotterPosition?: { q: number; r: number };
  attacker?: Partial<IGameState['units'][string]>;
  lostMaster?: boolean;
}): IGameState {
  const attackerPosition = { q: 5, r: 0 };
  const spotterPosition = options.spotterPosition ?? { q: 2, r: 0 };
  const member = (
    entityId: string,
    role: 'master' | 'slave',
    position: { q: number; r: number },
  ) => createC3Unit({ entityId, teamId: GameSide.Player, role, position });
  const network = createC3MasterSlaveNetwork(options.networkId, [
    ...(options.lostMaster
      ? [member('master-1', 'master', attackerPosition)]
      : []),
    member(
      'player-1',
      options.lostMaster ? 'slave' : 'master',
      attackerPosition,
    ),
    member('spotter-1', 'slave', spotterPosition),
  ]);
  const state = createWeaponAttackState({
    attacker: { position: attackerPosition, ...options.attacker },
    target: { position: { q: 0, r: 0 } },
  });

  expect(network).not.toBeNull();

  return {
    ...state,
    c3Network: addC3Network(createEmptyC3State(), network!),
    units: {
      ...state.units,
      ...(options.lostMaster
        ? {
            'master-1': createUnit({
              id: 'master-1',
              side: GameSide.Player,
              position: attackerPosition,
              overrides: { destroyed: true },
            }),
          }
        : {}),
      'spotter-1': createUnit({
        id: 'spotter-1',
        side: GameSide.Player,
        position: spotterPosition,
      }),
    },
  };
}
