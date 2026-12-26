/**
 * A Blood Stalker in a hosted match: the pilot comes from the lobby without a
 * target, and the player names one in the battle from the orders their own
 * screen offers. With hidden information only an enemy in sight can be named.
 */
import type {
  IAttackDeclaredPayload,
  IEquipmentSwitchedPayload,
  IGameEvent,
} from '@/types/gameplay';
import type { IPilot } from '@/types/pilot';

import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import { unitPick } from '@/lib/multiplayer/matchRoster';
import { buildMirrorSession } from '@/lib/multiplayer/mirrorMatchSession';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';

import { CrewBattle, refusals } from './coopUnitControl.test-helpers';
import { publicCatalogFetch } from './publicCatalogFetch.test-helpers';

const ATLAS = 'atlas-as7-d';
const LRM = 'atlas-as7-d-lrm-20-1';
/** Saved with a target of an earlier battle, which means nothing here. */
const PILOT = {
  id: 'pilot-hana',
  name: 'Hana',
  skills: { gunnery: 4, piloting: 5 },
  abilities: [
    {
      abilityId: 'blood_stalker',
      acquiredDate: '3050-01-01',
      designation: {
        kind: 'target',
        targetUnitId: 'opponent-1',
        displayLabel: 'Enemy',
      },
    },
  ],
} as unknown as IPilot;

const realFetch = global.fetch;
let battle: CrewBattle;

beforeEach(() => {
  resetCanonicalUnitService();
  global.fetch = publicCatalogFetch();
  // Each step comes a while after the last, inside the server's rate limit.
  let clock = Date.now();
  jest.spyOn(Date, 'now').mockImplementation(() => (clock += 1_000));
});

afterEach(async () => {
  await battle.dispose();
  global.fetch = realFetch;
  resetCanonicalUnitService();
  jest.restoreAllMocks();
});

/**
 * `host` brings the pilot, `guest` the enemy. With hidden information they
 * start on opposite edges: in sight on a map of radius 4, not on one of 8.
 */
async function open(fogOfWar: boolean, mapRadius = 4): Promise<void> {
  const {
    unitRef: _unit,
    pilotRef,
    ...pilot
  } = unitPick(ATLAS, { pilotName: '', gunnery: 4, piloting: 5 }, PILOT);
  battle = await CrewBattle.open({
    versus: true,
    mapRadius,
    meta: (meta) => ({
      ...meta,
      layout: '1v1',
      config: { ...meta.config!, fogOfWar },
      unitBootstrap: meta.unitBootstrap?.map((unit) => ({
        ...unit,
        unitRef: ATLAS,
        ...(unit.unitId === 'unit-host' && { pilotRef, ...pilot }),
      })),
    }),
  });
  while (battle.state.phase !== GamePhase.WeaponAttack) {
    const winner = pendingInitiativeWinner(battle.host.getSessionForTests());
    if (winner)
      await battle.order(winner === GameSide.Player ? 'host' : 'guest', {
        kind: 'AdvancePhase',
        firstMover: GameSide.Player,
      });
    else await battle.nextPhase('host');
  }
  await battle.untilActive('unit-host');
}

/** The battle as the frames sent to this player's screen tell it. */
function screen(playerId: string) {
  const events = battle.sockets.get(playerId)!.frames.flatMap((frame) => {
    if (frame.kind === 'Event')
      return [
        { ...(frame.event as IGameEvent), sequence: frame.deliverySequence },
      ];
    return frame.kind === 'ReplayChunk'
      ? frame.events.map((event, index) => ({
          ...(event as IGameEvent),
          sequence: frame.deliverySequences?.[index],
        }))
      : [];
  });
  return buildMirrorSession(events)!;
}

/** The hunts this player's screen offers the unit. */
const hunts = (playerId = 'host') =>
  equipmentOrders(screen(playerId), 'unit-host')
    .map(({ weaponId }) => weaponId)
    .filter((weaponId) => weaponId?.startsWith('stalk:'));

const hunt = (playerId = 'host') =>
  battle.order(playerId, {
    kind: 'SwitchEquipment',
    unitId: 'unit-host',
    on: true,
    weaponId: 'stalk:unit-guest',
  });

const named = (playerId: string) =>
  screen(playerId)
    .events.filter(({ type }) => type === GameEventType.EquipmentSwitched)
    .map(({ payload }) => (payload as IEquipmentSwitchedPayload).weaponId);

it.each([
  ['open', false],
  ['hidden', true],
])('is named once, with %s information', async (_, fogOfWar) => {
  await open(fogOfWar);
  expect(battle.state.units['unit-host'].designatedTargetId).toBeUndefined();
  expect(hunts()).toEqual(['stalk:unit-guest']);
  expect(refusals(await hunt('guest'))).toHaveLength(1);

  expect(refusals(await hunt())).toEqual([]);
  expect(battle.state.units['unit-host'].designatedTargetId).toBe('unit-guest');
  expect(battle.activeUnitId).toBe('unit-host');
  expect(hunts()).toEqual([]);
  expect(refusals(await hunt())).toHaveLength(1);
  // An unseen order would tell the enemy which ability the pilot has.
  expect(named('host')).toEqual(['stalk:unit-guest']);
  expect(named('guest')).toEqual(fogOfWar ? [] : ['stalk:unit-guest']);

  expect(
    refusals(
      await battle.order('host', {
        kind: 'Attack',
        attackerId: 'unit-host',
        targetId: 'unit-guest',
        weaponIds: [LRM],
      }),
    ),
  ).toEqual([]);
  const { modifiers, weaponAttacks } = screen('host').events.findLast(
    ({ type }) => type === GameEventType.AttackDeclared,
  )!.payload as IAttackDeclaredPayload;
  expect(weaponAttacks?.[0]?.modifiers ?? modifiers).toContainEqual(
    expect.objectContaining({ name: 'Blood Stalker', value: -1 }),
  );
});

it('cannot be an enemy out of sight', async () => {
  await open(true, 8);
  expect(hunts()).toEqual([]);
  expect(refusals(await hunt())).toHaveLength(1);
  expect(battle.state.units['unit-host'].designatedTargetId).toBeUndefined();
});
