import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IUnitGameState,
} from '@/types/gameplay';

import type { C3UnitRole, IC3NetworkState } from '../types';

import { assignC3Network, type C3Assignment } from '../assignment';

function unit(
  id: string,
  roles: readonly C3UnitRole[],
  side = GameSide.Player,
): IUnitGameState {
  return {
    id,
    side,
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    c3Equipment: roles.map((role) => ({ role, sourceEquipmentId: role })),
  };
}

const units: Record<string, IUnitGameState> = Object.fromEntries(
  [
    unit('m1', ['master']),
    unit('m2', ['master']),
    ...['s1', 's2', 's3', 's4'].map((id) => unit(id, ['slave'])),
    ...['i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'i7'].map((id) =>
      unit(id, ['c3i']),
    ),
    ...['n1', 'n2', 'n3', 'n4'].map((id) => unit(id, ['nova'])),
    unit('enemy', ['master'], GameSide.Opponent),
    unit('plain', []),
  ].map((each) => [each.id, each]),
);

/** The state after each [unit, peer] choice in turn. */
function after(
  ...choices: readonly (readonly [string, string | null])[]
): IC3NetworkState {
  return choices.reduce<IC3NetworkState>(
    (state, [unitId, peerId]) => {
      const result = assignC3Network(units, state, unitId, peerId);
      if ('refusal' in result) throw new Error(result.refusal);
      return result.state;
    },
    { networks: [] },
  );
}

const members = (state: IC3NetworkState) =>
  state.networks.map((network) => network.members.map((m) => m.entityId));

const refusal = (result: C3Assignment) =>
  'refusal' in result ? result.refusal : undefined;

describe('assignC3Network', () => {
  it('gives each master the slaves that pick it', () => {
    const state = after(['s1', 'm1'], ['s2', 'm2'], ['s3', 'm1']);
    expect(members(state)).toEqual([
      ['m1', 's1', 's3'],
      ['m2', 's2'],
    ]);
    expect(state.networks.map((n) => n.networkId)).toEqual([
      'player-c3-master-slave-1',
      'player-c3-master-slave-2',
    ]);
  });

  it('moves a slave to another master', () => {
    expect(members(after(['s1', 'm1'], ['s2', 'm1'], ['s1', 'm2']))).toEqual([
      ['m1', 's2'],
      ['m2', 's1'],
    ]);
  });

  it('releases the slaves when a master leaves', () => {
    expect(members(after(['s1', 'm1'], ['s2', 'm1'], ['m1', null]))).toEqual(
      [],
    );
  });

  it('lets a master head another, whose slaves come along', () => {
    const state = after(['s1', 'm2'], ['m2', 'm1']);
    expect(members(state)).toEqual([['m1', 'm2', 's1']]);
  });

  it('drops a network left with one unit', () => {
    expect(members(after(['i1', 'i2'], ['i1', null]))).toEqual([]);
    expect(members(after(['i1', 'i2'], ['i3', 'i1'], ['i1', null]))).toEqual([
      ['i2', 'i3'],
    ]);
  });

  it.each([
    [
      'a fourth slave',
      after(['s1', 'm1'], ['s2', 'm1'], ['s3', 'm1']),
      's4',
      'm1',
    ],
    [
      'a seventh C3i unit',
      after(
        ['i2', 'i1'],
        ['i3', 'i1'],
        ['i4', 'i1'],
        ['i5', 'i1'],
        ['i6', 'i1'],
      ),
      'i7',
      'i1',
    ],
    ['a fourth Nova unit', after(['n2', 'n1'], ['n3', 'n1']), 'n4', 'n1'],
  ])('refuses %s', (_name, state, unitId, peerId) => {
    expect(refusal(assignC3Network(units, state, unitId, peerId))).toMatch(
      /already holds/,
    );
  });

  it.each([
    ['another side', 's1', 'enemy'],
    ['another kind', 's1', 'i1'],
    ['a slave under a slave', 's1', 's2'],
    ['a unit with no C3', 'plain', 'm1'],
    ['itself', 'i1', 'i1'],
    ['no network to leave', 's1', null],
  ])('refuses %s', (_name, unitId, peerId) => {
    expect(
      refusal(assignC3Network(units, undefined, unitId, peerId)),
    ).toBeDefined();
  });
});
