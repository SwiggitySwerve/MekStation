/**
 * Clear Turret Jam, Stealth Armor, MASC and Supercharger in a solo campaign
 * battle: decided by the server, recorded as commands and recovered from them.
 */
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  GamePhase,
  GameSide,
  GameStatus,
  type UnitOrder,
} from '@/types/gameplay';

import { playCampaignBattle } from '../campaignAutomation';
import {
  recoverCampaignBattle,
  resolveCampaignAction,
  saveCampaignBattle,
  type ICampaignBattle,
} from '../campaignBattle';
import recorded from './battlesBeforeSystemOrders.json';
import { open, opponentId, playerId } from './campaignBattleFixture';
import {
  boosterBattle,
  capacitorBattle,
  enemyStealthBattle,
  flyingSquadBattle,
  holdUntil,
  jammedGunBattle,
  jammedTankBattle,
  stealthBattle,
  tankBattle,
  vtolBattle,
} from './systemOrders.test-helpers';

const clear = { kind: 'ClearTurretJam', unitId: playerId } as const;
const stealth = (on: boolean, unitId = playerId) =>
  ({ kind: 'SwitchStealthArmor', unitId, on }) as const;
const boost = (enhancement: 'MASC' | 'Supercharger', unitId = playerId) =>
  ({ kind: 'ActivateMovementEnhancement', unitId, enhancement }) as const;
const order = (battle: ICampaignBattle, action: unknown) =>
  resolveCampaignAction(battle, action, GameSide.Player);
const unit = ({ session }: ICampaignBattle) =>
  session.currentState.units[playerId];

function turretJammed(battle: ICampaignBattle) {
  const { combatState } = unit(battle);
  if (combatState?.kind !== 'vehicle') throw new Error('Not a vehicle');
  return combatState.state.turretLock.primaryJammed;
}

const reopen = (battle: ICampaignBattle) =>
  recoverCampaignBattle(JSON.parse(JSON.stringify(saveCampaignBattle(battle))));

/** The saved copy is the same battle and plays on to the same end. */
function expectRecovered(battle: ICampaignBattle) {
  const copy = reopen(battle);
  expect(copy.session.currentState).toEqual(battle.session.currentState);
  expect(copy.commands).toEqual(battle.commands);
  expect(copy.diceState).toBe(battle.diceState);
  const end = playCampaignBattle(battle);
  expect(end.session.currentState.status).toBe(GameStatus.Completed);
  expect(saveCampaignBattle(playCampaignBattle(copy)).digest).toBe(
    saveCampaignBattle(end).digest,
  );
  expect(reopen(end).diceState).toBe(end.diceState);
}

it('clears a jammed turret in place of firing, and recovers it', async () => {
  const battle = await jammedTankBattle();
  expect(turretJammed(battle)).toBe(true);
  const after = order(battle, clear);
  expect(turretJammed(after)).toBe(false);
  expect(after.commands.at(-1)?.action).toEqual(clear);
  expect(campaignActivation(after.session)).not.toBe(playerId);
  expectRecovered(after);
});

it('clears a jammed gun in place of firing, and recovers it', async () => {
  const [battle, weaponId] = await jammedGunBattle();
  const clearGun = { kind: 'ClearWeaponJam', unitId: playerId, weaponId };
  expect(unit(battle).jammedWeapons).toContain(weaponId);
  expect(() => order(battle, { ...clearGun, weaponId: 'no-such-gun' })).toThrow(
    'That weapon jam cannot be cleared now',
  );
  const after = order(battle, clearGun);
  expect(unit(after).jammedWeapons).not.toContain(weaponId);
  expect(after.commands.at(-1)?.action).toEqual(clearGun);
  expect(campaignActivation(after.session)).not.toBe(playerId);
  expectRecovered(after);
});

it('charges a PPC capacitor, and recovers it', () => {
  const battle = capacitorBattle();
  const weaponId = Object.values(
    unit(battle).criticalSlotManifest?.left_arm ?? [],
  ).find((slot) => slot.componentName === 'PPC')?.weaponId;
  const charge = {
    kind: 'SwitchEquipment',
    unitId: playerId,
    on: true,
    weaponId,
  };
  const after = order(battle, charge);
  expect(after.commands.at(-1)?.action).toEqual(charge);
  expect(unit(after).ppcCapacitors).toEqual({ [weaponId!]: 'charging' });
  expect(() => order(after, { ...charge, weaponId: 'no-such-gun' })).toThrow();
  expectRecovered(after);
});

it('switches stealth armor from the next turn, and recovers it', () => {
  const battle = stealthBattle();
  const after = order(battle, stealth(false));
  expect(after.commands.at(-1)?.action).toEqual(stealth(false));
  // The unit keeps its activation, and may take the order back.
  expect(campaignActivation(after.session)).toBe(playerId);
  expect(unit(after).pendingStealthArmorOn).toBe(false);
  expect(
    unit(order(after, stealth(true))).pendingStealthArmorOn,
  ).toBeUndefined();
  const next = holdUntil(after, GamePhase.Movement, playerId);
  expect(unit(next).stealthArmorOn).toBe(false);
  expectRecovered(after);
});

it('arms a supercharger, moves further with it, and recovers it', () => {
  const battle = boosterBattle();
  const after = order(battle, boost('Supercharger'));
  expect(after.commands.at(-1)?.action).toEqual(boost('Supercharger'));
  expect(campaignActivation(after.session)).toBe(playerId);
  expect(unit(after).activeSupercharger).toBe(true);
  expect(() => order(after, boost('Supercharger'))).toThrow(
    'Supercharger cannot be activated now',
  );
  expectRecovered(after);
});

it('refuses a booster the unit does not carry, or one that is not its own', () => {
  const battle = boosterBattle();
  expect(() => order(battle, boost('MASC'))).toThrow(
    'MASC cannot be activated now',
  );
  expect(() => order(stealthBattle(), boost('Supercharger'))).toThrow(
    'Supercharger cannot be activated now',
  );
  expect(() => order(battle, boost('Supercharger', opponentId))).toThrow(
    'Expected the active campaign unit',
  );
});

it('refuses an order the unit may not be given, and records nothing', () => {
  const tank = tankBattle();
  const archer = stealthBattle();
  const before = [tank, archer].map((b) => saveCampaignBattle(b).digest);
  expect(() => order(tank, clear)).toThrow('No turret jam can be cleared now');
  expect(() => order(tank, stealth(false))).toThrow(
    'Stealth armor cannot be switched now',
  );
  expect(() => order(archer, stealth(true))).toThrow(
    'Stealth armor cannot be switched now',
  );
  expect(() => order(archer, { ...stealth(false), extra: 1 })).toThrow();
  expect([tank, archer].map((b) => saveCampaignBattle(b).digest)).toEqual(
    before,
  );
});

it("refuses an order for the opponent's unit", () => {
  const battle = enemyStealthBattle();
  expect(() => order(battle, stealth(false, opponentId))).toThrow(
    'A player cannot act for the opponent',
  );
  expect(() => order(battle, stealth(false))).toThrow(
    'Expected the active campaign unit',
  );
  // The unit itself could switch: only the player may not order it.
  expect(() =>
    resolveCampaignAction(battle, stealth(false, opponentId)),
  ).not.toThrow();
});

const given = (name: UnitOrder) =>
  ({ kind: 'UnitOrder', unitId: playerId, order: name }) as const;

it('switches an ECM suite from the next turn, and recovers it', () => {
  const after = order(stealthBattle(), given('eccm'));
  expect(after.commands.at(-1)?.action).toEqual(given('eccm'));
  expect(campaignActivation(after.session)).toBe(playerId);
  expect(unit(after).pendingECMMode).toBe('eccm');
  // Its stealth armor is on, so the suite is not switched off.
  expect(() => order(after, given('ecm-off'))).toThrow(
    'That order cannot be given now',
  );
  const next = holdUntil(after, GamePhase.Movement, playerId);
  expect(unit(next).ecmMode).toBe('eccm');
  expectRecovered(after);
});

it('shuts a unit down in place of moving, starts it up, and recovers it', () => {
  const ready = holdUntil(stealthBattle(), GamePhase.Movement, playerId);
  const down = order(ready, given('shut-down'));
  expect(unit(down).shutdown).toBe(true);
  expect(campaignActivation(down.session)).not.toBe(playerId);
  const next = holdUntil(down, GamePhase.Movement, playerId);
  expect(unit(next).shutdown).toBe(true);
  const up = order(next, given('start-up'));
  expect(unit(up).shutdown).toBe(false);
  expectRecovered(up);
});

/**
 * Played and saved by the code before these orders existed. The digests cover
 * the events and commands of the save. A later rules fix may change them, and
 * the recorded digests then need refreshing. Such a save still opens as it was
 * recorded (soloEarlierRules.test.ts).
 */
it.each([
  ['alternating turns', true, recorded.alternating],
  ['simultaneous orders', false, recorded.simultaneous],
] as const)(
  'opens, recovers and finishes a battle saved before them: %s',
  (_, sequencedTurns, save) => {
    let battle = open({ sequencedTurns, damaged: false, mapRadius: 6 });
    for (const action of save.commands.slice(0, save.pausedAfter))
      battle = resolveCampaignAction(battle, action);
    expect(saveCampaignBattle(battle).digest).toBe(save.pausedDigest);
    const copy = reopen(battle);
    expect(copy.diceState).toBe(battle.diceState);
    const end = playCampaignBattle(copy);
    expect(end.commands.map(({ action }) => action)).toEqual(save.commands);
    expect(saveCampaignBattle(end).digest).toBe(save.finishedDigest);
    expect(saveCampaignBattle(reopen(end)).digest).toBe(save.finishedDigest);
  },
);

const altitude = (direction: 'up' | 'down', unitId = playerId) =>
  ({ kind: 'ChangeAltitude', unitId, direction }) as const;
const altitudeOf = (battle: ICampaignBattle) => {
  const { combatState } = unit(battle);
  return combatState?.kind === 'vehicle' || combatState?.kind === 'squad'
    ? combatState.state.altitude
    : undefined;
};

it('lands a flying squad and takes it off again, one level at a time', () => {
  const battle = flyingSquadBattle();
  expect(() => order(battle, altitude('up'))).toThrow();
  expect(() => order(battle, altitude('down', opponentId))).toThrow();

  const down = order(battle, altitude('down'));
  expect(altitudeOf(down)).toBe(0);
  expect(unit(down).pendingAltitudeControlMpCost).toBe(1);
  expect(down.commands.at(-1)?.action).toEqual(altitude('down'));
  expect(() => order(down, altitude('down'))).toThrow();
  expect(altitudeOf(order(down, altitude('up')))).toBe(1);
  expect(reopen(down).session.currentState).toEqual(down.session.currentState);
});

it('climbs a VTOL, and refuses an altitude order outside movement', () => {
  const battle = vtolBattle();
  const up = order(battle, altitude('up'));
  expect(altitudeOf(up)).toBe((altitudeOf(battle) ?? 0) + 1);
  expect(() => order(tankBattle(), altitude('up'))).toThrow();
});
