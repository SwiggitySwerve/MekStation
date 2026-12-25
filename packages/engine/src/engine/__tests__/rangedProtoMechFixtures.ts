import { emitDesignatorMarkerApplied } from '@/simulation/runner/phases/weaponAttackDesignatorMarkers';
import { Facing, GamePhase, GameSide } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createCriticalHitResolvedEvent,
  createDamageAppliedEvent,
  createUnitDestroyedEvent,
} from '@/utils/gameplay/gameEvents';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import { SAMPLE_PROTO_INIT } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { seedHexTerrainFromGrid } from '@/utils/gameplay/sessionTerrain';

import {
  buildWeaponAttackSession,
  makeGrid,
  makeMediumLaser,
  makeLrm10,
  playerC3Network,
} from './attackSessionFixtures';
export const board = makeGrid(8);
export const laser = makeMediumLaser('laser', {
  shortRange: 2,
  mediumRange: 4,
  longRange: 6,
  extremeRange: 8,
  location: 'Torso',
});
export const longer = makeMediumLaser('longer', { location: 'Torso' });
export const missile = makeLrm10('lrm-10-1', {
  shortRange: 2,
  mediumRange: 4,
  longRange: 6,
  extremeRange: 8,
  minRange: 0,
  location: 'Torso',
});

export function battle(
  distance: number,
  {
    hits = 2,
    spotter,
    loss,
    grid = board,
    playtest = false,
  }: {
    hits?: 0 | 1 | 2 | 'destroyed';
    spotter?: number;
    loss?: 'unit' | 'equipment' | 'ecm';
    grid?: typeof board;
    playtest?: boolean;
  } = {},
) {
  const session = buildWeaponAttackSession({
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        facing: Facing.North,
        details: {
          unitType: UnitType.PROTOMECH,
          protoMechInit: SAMPLE_PROTO_INIT,
          ammoConstruction: [
            {
              binId: 'bin',
              weaponType: 'lrm-10',
              location: 'Torso',
              maxRounds: 12,
              damagePerRound: 10,
              isExplosive: true,
            },
          ],
        },
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: { q: 0, r: -distance },
        facing: Facing.South,
      },
      {
        id: 'p2',
        side: GameSide.Player,
        position: { q: spotter ?? 2, r: -distance },
        facing: Facing.Southwest,
        details: {
          c3Equipment: [
            {
              role: 'c3i',
              sourceEquipmentId: 'C3i Computer',
              sourceLocation: 'LEFT_TORSO',
            },
          ],
          criticalSlotManifest: {
            left_torso: [
              {
                slotIndex: 0,
                componentType: 'equipment',
                componentName: 'C3i Computer',
                destroyed: false,
              },
            ],
          },
        },
      },
    ],
    optionalRules: playtest ? ['PLAYTEST_3'] : [],
    setup: {
      hexTerrain: seedHexTerrainFromGrid(grid),
      ...(spotter !== undefined ? { c3Network: playerC3Network() } : {}),
    },
    turn1Mutations(initial) {
      let s = initial;
      if (hits === 'destroyed') {
        s = appendEvent(
          s,
          createDamageAppliedEvent({
            gameId: s.id,
            sequence: s.events.length,
            turn: 1,
            unitId: 'p1',
            location: 'Head',
            damage: 3,
            armorRemaining: 0,
            structureRemaining: 0,
            locationDestroyed: true,
          }),
        );
      } else {
        for (let i = 0; i < hits; i++)
          s = appendEvent(
            s,
            createCriticalHitResolvedEvent(
              s.id,
              s.events.length,
              1,
              GamePhase.WeaponAttack,
              'p1',
              'Head',
              i,
              'sensor',
              'Sensors',
              'Head critical',
              true,
            ),
          );
      }
      if (loss === 'ecm') {
        const events = [...s.events];
        emitDesignatorMarkerApplied({
          gameId: s.id,
          events,
          payload: {
            turn: 1,
            attackerId: 'e1',
            targetId: 'p2',
            weaponId: 'inarc',
            marker: 'inarc',
            podType: 'ecm',
            persistent: true,
            teamId: GameSide.Opponent,
          },
        });
        s = appendEvent(s, events[events.length - 1]);
      }
      if (loss === 'unit')
        s = appendEvent(
          s,
          createUnitDestroyedEvent(
            s.id,
            s.events.length,
            1,
            GamePhase.WeaponAttack,
            'p2',
            'damage',
          ),
        );
      if (loss === 'equipment')
        s = appendEvent(
          s,
          createCriticalHitResolvedEvent(
            s.id,
            s.events.length,
            1,
            GamePhase.WeaponAttack,
            'p2',
            'left_torso',
            0,
            'equipment',
            'C3i Computer',
            'Destroyed',
            true,
          ),
        );
      return s;
    },
  });
  return hydrateGameSessionFromEvents(session.id, session.events);
}
