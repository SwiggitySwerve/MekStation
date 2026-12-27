import { GameSide, type IUnitGameState } from '@/types/gameplay';

import { unitWith } from '../../__tests__/unitFlagDomain.test-helpers';
import {
  buildConservativeC3NetworkStateFromUnits,
  evaluateConservativeC3NetworkFormationFromUnits,
} from '../automaticFormation';
import { canUnitParticipateInC3 } from '../stateHydration';
import { C3I_MAX_UNITS, C3_NOVA_MAX_UNITS, type C3UnitRole } from '../types';

function buildUnit(
  id: string,
  side: GameSide,
  roles: readonly C3UnitRole[],
  abilities: readonly string[] = [],
): IUnitGameState {
  return {
    ...unitWith(id, side),
    ...(abilities.length > 0 ? { abilities } : {}),
    ...(roles.length > 0
      ? {
          c3Equipment: roles.map((role, index) => ({
            role,
            sourceEquipmentId: `${id}-${role}-${index}`,
          })),
        }
      : {}),
  };
}

describe('evaluateConservativeC3NetworkFormationFromUnits', () => {
  it('forms a single unambiguous mounted C3 master/slave network', () => {
    const result = evaluateConservativeC3NetworkFormationFromUnits({
      master: buildUnit('master', GameSide.Player, ['master']),
      slave: buildUnit('slave', GameSide.Player, ['slave']),
      opponent: buildUnit('opponent', GameSide.Opponent, []),
    });

    expect(result.denials).toEqual([]);
    expect(result.state?.networks).toHaveLength(1);
    expect(result.state?.networks[0]).toMatchObject({
      networkId: 'player-c3-master-slave-1',
      type: 'master-slave',
      teamId: GameSide.Player,
    });
    expect(
      result.state?.networks[0].members.map((member) => member.role),
    ).toEqual(['master', 'slave']);
  });

  it.each([
    ['on its way out by an order', { isWithdrawing: true }, 2],
    ['on its way out by itself', { isRetreating: true }, 2],
    ['off the board', { isRetreating: true, hasRetreated: true }, 1],
  ])('links a unit %s', (_name, leaving, linked) => {
    const units = {
      c3iA: buildUnit('c3iA', GameSide.Player, ['c3i']),
      c3iB: { ...buildUnit('c3iB', GameSide.Player, ['c3i']), ...leaving },
    };
    const { state } = evaluateConservativeC3NetworkFormationFromUnits(units);
    expect(
      (state?.networks[0]?.members ?? []).filter(
        ({ operational }) => operational,
      ),
    ).toHaveLength(linked);
    expect(canUnitParticipateInC3(units.c3iB, 'c3i', undefined)).toBe(
      linked > 1,
    );
  });

  it.each<[string, string, readonly C3UnitRole[], readonly string[]]>([
    ['mounted C3i', 'c3i', ['c3i'], []],
    ['Boosted Comm Implant C3i', 'implant', [], ['boost_comm_implant']],
  ])(
    'forms a single unambiguous %s peer network',
    (_source, prefix, roles, abilities) => {
      const result = evaluateConservativeC3NetworkFormationFromUnits({
        [`${prefix}A`]: buildUnit(
          `${prefix}A`,
          GameSide.Player,
          roles,
          abilities,
        ),
        [`${prefix}B`]: buildUnit(
          `${prefix}B`,
          GameSide.Player,
          roles,
          abilities,
        ),
        opponent: buildUnit('opponent', GameSide.Opponent, []),
      });

      expect(result.denials).toEqual([]);
      expect(result.state?.networks).toHaveLength(1);
      expect(result.state?.networks[0]).toMatchObject({
        networkId: 'player-c3i-1',
        type: 'improved',
        teamId: GameSide.Player,
      });
      expect(
        result.state?.networks[0].members.map((member) => member.role),
      ).toEqual(['c3i', 'c3i']);
    },
  );

  it('keeps singleton Boosted Comm Implant C3i access non-networked', () => {
    const result = evaluateConservativeC3NetworkFormationFromUnits({
      implant: buildUnit(
        'implant',
        GameSide.Player,
        [],
        ['boost_comm_implant'],
      ),
    });

    expect(result.state).toBeUndefined();
    expect(result.denials).toEqual([
      expect.objectContaining({
        teamId: GameSide.Player,
        reason: 'insufficient-c3i-members',
        unitIds: ['implant'],
        roles: ['c3i'],
      }),
    ]);
  });

  it('forms a single unambiguous mounted Nova CEWS peer network', () => {
    const result = evaluateConservativeC3NetworkFormationFromUnits({
      novaA: buildUnit('novaA', GameSide.Player, ['nova']),
      novaB: buildUnit('novaB', GameSide.Player, ['nova']),
      opponent: buildUnit('opponent', GameSide.Opponent, []),
    });

    expect(result.denials).toEqual([]);
    expect(result.state?.networks).toHaveLength(1);
    expect(result.state?.networks[0]).toMatchObject({
      networkId: 'player-nova-cews-1',
      type: 'nova',
      teamId: GameSide.Player,
    });
    expect(
      result.state?.networks[0].members.map((member) => member.role),
    ).toEqual(['nova', 'nova']);
  });

  it('keeps automatic formation isolated per side when one side needs authored assignment', () => {
    const result = evaluateConservativeC3NetworkFormationFromUnits({
      playerMaster: buildUnit('playerMaster', GameSide.Player, ['master']),
      playerSlave: buildUnit('playerSlave', GameSide.Player, ['slave']),
      opponentAmbiguous: buildUnit('opponentAmbiguous', GameSide.Opponent, [
        'master',
        'slave',
      ]),
    });

    expect(result.state?.networks).toHaveLength(1);
    expect(result.state?.networks[0]).toMatchObject({
      networkId: 'player-c3-master-slave-1',
      type: 'master-slave',
      teamId: GameSide.Player,
    });
    expect(result.denials).toEqual([
      expect.objectContaining({
        teamId: GameSide.Opponent,
        reason: 'ambiguous-unit-equipment',
        unitIds: ['opponentAmbiguous'],
        roles: ['master', 'slave'],
      }),
    ]);
  });

  it('explicitly denies ambiguous mounted roles instead of guessing membership', () => {
    const roster = {
      ambiguous: buildUnit('ambiguous', GameSide.Player, ['master', 'slave']),
      slave: buildUnit('slave', GameSide.Player, ['slave']),
    };
    const result = evaluateConservativeC3NetworkFormationFromUnits(roster);

    expect(result.state).toBeUndefined();
    expect(buildConservativeC3NetworkStateFromUnits(roster)).toBeUndefined();
    expect(result.denials).toEqual([
      expect.objectContaining({
        teamId: GameSide.Player,
        reason: 'ambiguous-unit-equipment',
        unitIds: ['ambiguous'],
        roles: ['master', 'slave'],
      }),
    ]);
  });

  it('forms one network for each kind of C3 on a side', () => {
    const result = evaluateConservativeC3NetworkFormationFromUnits({
      master: buildUnit('master', GameSide.Player, ['master']),
      slave: buildUnit('slave', GameSide.Player, ['slave']),
      c3iA: buildUnit('c3iA', GameSide.Player, ['c3i']),
      c3iB: buildUnit('c3iB', GameSide.Player, ['c3i']),
      novaA: buildUnit('novaA', GameSide.Player, ['nova']),
      novaB: buildUnit('novaB', GameSide.Player, ['nova']),
    });

    expect(result.denials).toEqual([]);
    expect(
      result.state?.networks.map((network) => [
        network.networkId,
        network.members.map((member) => member.entityId),
      ]),
    ).toEqual([
      ['player-c3i-1', ['c3iA', 'c3iB']],
      ['player-nova-cews-1', ['novaA', 'novaB']],
      ['player-c3-master-slave-1', ['master', 'slave']],
    ]);
  });

  it('holds back only the kinds of C3 an ambiguous unit could join', () => {
    const result = evaluateConservativeC3NetworkFormationFromUnits({
      ambiguous: buildUnit('ambiguous', GameSide.Player, ['master', 'slave']),
      slave: buildUnit('slave', GameSide.Player, ['slave']),
      c3iA: buildUnit('c3iA', GameSide.Player, ['c3i']),
      c3iB: buildUnit('c3iB', GameSide.Player, ['c3i']),
    });

    expect(result.state?.networks.map((network) => network.networkId)).toEqual([
      'player-c3i-1',
    ]);
    expect(result.denials.map((denial) => denial.reason)).toEqual([
      'ambiguous-unit-equipment',
    ]);
  });

  it('explicitly denies multiple mounted masters instead of assigning slaves', () => {
    const result = evaluateConservativeC3NetworkFormationFromUnits({
      masterA: buildUnit('masterA', GameSide.Player, ['master']),
      masterB: buildUnit('masterB', GameSide.Player, ['master']),
      slave: buildUnit('slave', GameSide.Player, ['slave']),
    });

    expect(result.state).toBeUndefined();
    expect(result.denials).toEqual([
      expect.objectContaining({
        teamId: GameSide.Player,
        reason: 'multiple-master-units',
        unitIds: ['masterA', 'masterB'],
        roles: ['master'],
      }),
    ]);
  });

  it.each([
    ['c3i', 'insufficient-c3i-members'],
    ['nova', 'insufficient-nova-members'],
    ['master', 'incomplete-master-slave-network'],
    ['slave', 'incomplete-master-slave-network'],
  ] as const)(
    'explicitly denies a lone mounted %s instead of forming a network',
    (role, reason) => {
      const result = evaluateConservativeC3NetworkFormationFromUnits({
        [role]: buildUnit(role, GameSide.Player, [role]),
      });

      expect(result.state).toBeUndefined();
      expect(result.denials).toEqual([
        expect.objectContaining({
          teamId: GameSide.Player,
          reason,
          unitIds: [role],
          roles: [role],
        }),
      ]);
    },
  );

  // The expected ids are literals: they guard the size limits.
  it.each([
    [
      'C3i',
      'c3i',
      C3I_MAX_UNITS,
      'oversized-c3i-network',
      ['c3i-1', 'c3i-2', 'c3i-3', 'c3i-4', 'c3i-5', 'c3i-6', 'c3i-7'],
    ],
    [
      'Nova CEWS',
      'nova',
      C3_NOVA_MAX_UNITS,
      'oversized-nova-network',
      ['nova-1', 'nova-2', 'nova-3', 'nova-4'],
    ],
  ] as const)(
    'explicitly denies oversized mounted %s groups instead of splitting networks',
    (_name, role, limit, reason, unitIds) => {
      const result = evaluateConservativeC3NetworkFormationFromUnits(
        Object.fromEntries(
          Array.from({ length: limit + 1 }, (_, index) => {
            const unitId = `${role}-${index + 1}`;
            return [unitId, buildUnit(unitId, GameSide.Player, [role])];
          }),
        ),
      );

      expect(result.state).toBeUndefined();
      expect(result.denials).toEqual([
        expect.objectContaining({
          teamId: GameSide.Player,
          reason,
          unitIds,
          roles: [role],
        }),
      ]);
    },
  );

  it('explicitly denies oversized mounted master/slave groups', () => {
    const result = evaluateConservativeC3NetworkFormationFromUnits({
      master: buildUnit('master', GameSide.Player, ['master']),
      slaveA: buildUnit('slaveA', GameSide.Player, ['slave']),
      slaveB: buildUnit('slaveB', GameSide.Player, ['slave']),
      slaveC: buildUnit('slaveC', GameSide.Player, ['slave']),
      slaveD: buildUnit('slaveD', GameSide.Player, ['slave']),
    });

    expect(result.state).toBeUndefined();
    expect(result.denials).toEqual([
      expect.objectContaining({
        teamId: GameSide.Player,
        reason: 'oversized-master-slave-network',
        unitIds: ['master', 'slaveA', 'slaveB', 'slaveC', 'slaveD'],
        roles: ['master', 'slave'],
      }),
    ]);
  });
});
