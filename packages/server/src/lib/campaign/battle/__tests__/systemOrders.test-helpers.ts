/** Campaign battles in which the player's unit may be given a system order. */
import { findBattle } from '@/__tests__/helpers/findBattle';
import { readCatalogUnit } from '@/engine/__tests__/catalogBattle';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
  type IHexTerrain,
} from '@/types/gameplay';
import { hexDistance, hexesInRange } from '@/utils/gameplay/hexMath';
import { pendingInitiativeWinner } from '@/utils/gameplay/turnSequence';
import { mayOrderTurretJamCleared } from '@/utils/gameplay/vehicleTurretLifecycle';
import {
  clearableWeaponJams,
  mayOrderWeaponJamCleared,
} from '@/utils/gameplay/vehicleWeaponJam';

import { stepCampaignAutomation } from '../campaignAutomation';
import {
  CampaignActionRefused,
  createCampaignBattle,
  resolveCampaignAction,
  type ICampaignBattle,
} from '../campaignBattle';
import { open, opponentId, playerId } from './campaignBattleFixture';

const ARCHER = 'battlemechs/4-clan-invasion/advanced/Archer ARC-7L';
const DEMOLISHER = 'vehicles/Demolisher Heavy Tank (Defensive)';
const HANSE = 'vehicles/Hanse MBT';
const MANTICORE = 'vehicles/Manticore Heavy Tank';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const HARPAGOS = 'battlemechs/6-dark-age/experimental/Harpagos Unknown';
const COLOSSUS = 'battlemechs/4-clan-invasion/standard/Colossus CLS-5S';

export function battleOf(
  player: string,
  opponent: string,
  seed = 1,
  abilities?: readonly string[],
  hexTerrain?: readonly IHexTerrain[],
): ICampaignBattle {
  const { session, deployment } = open({
    sequencedTurns: true,
    damaged: false,
    mapRadius: 5,
    seed,
  });
  const adapted = (file: string, side: GameSide, id: string) => {
    const unit = adaptUnitFromData(readCatalogUnit(file), { side });
    if (!unit) throw new Error(`Unit did not load: ${file}`);
    return { ...unit, id };
  };
  return createCampaignBattle({
    sequencedTurns: true,
    matchId: session.id,
    startedAt: session.createdAt,
    config: session.config,
    hexTerrain,
    deployment: {
      ...deployment,
      playerAdapted: [adapted(player, GameSide.Player, playerId)],
      opponentAdapted: [adapted(opponent, GameSide.Opponent, opponentId)],
      gameUnits: session.units.map(
        ({ id, name, side, unitRef, pilotRef, gunnery, piloting }) => ({
          id,
          name,
          side,
          unitRef,
          pilotRef,
          gunnery,
          piloting,
          ...(abilities ? { abilities } : {}),
        }),
      ),
    },
  });
}

/** Both sides hold until this unit's activation in this phase. */
export function holdUntil(
  battle: ICampaignBattle,
  phase: GamePhase,
  unitId: string,
): ICampaignBattle {
  for (let step = 0; step < 24; step++) {
    const active = campaignActivation(battle.session);
    if (active === unitId && battle.session.currentState.phase === phase)
      return battle;
    battle = resolveCampaignAction(
      battle,
      active
        ? { kind: 'Pass', unitId: active }
        : {
            kind: 'AdvancePhase',
            ...(pendingInitiativeWinner(battle.session)
              ? { firstMover: GameSide.Player }
              : {}),
          },
    );
  }
  throw new Error(`${unitId} never acted in ${phase}`);
}

export const stealthBattle = (): ICampaignBattle =>
  holdUntil(battleOf(ARCHER, ATLAS), GamePhase.WeaponAttack, playerId);

export const enemyStealthBattle = (): ICampaignBattle =>
  holdUntil(battleOf(ATLAS, ARCHER), GamePhase.WeaponAttack, opponentId);

/** A 'Mech with PPC capacitors, about to shoot. */
export const capacitorBattle = (): ICampaignBattle =>
  holdUntil(battleOf(COLOSSUS, ATLAS), GamePhase.WeaponAttack, playerId);

export const tankBattle = (): ICampaignBattle =>
  holdUntil(battleOf(DEMOLISHER, ATLAS), GamePhase.WeaponAttack, playerId);

/** The same tank with a belt of heavy woods between it and the Atlas. */
export const blindTankBattle = (): ICampaignBattle => {
  const woods: IHexTerrain[] = [-1, 0, 1].flatMap((r) =>
    Array.from({ length: 11 }, (_, index) => ({
      coordinate: { q: index - 5, r },
      elevation: 0,
      features: [{ type: TerrainType.HeavyWoods, level: 2 }],
    })),
  );
  return holdUntil(
    battleOf(DEMOLISHER, ATLAS, 1, undefined, woods),
    GamePhase.WeaponAttack,
    playerId,
  );
};

/** A tank with a supercharger, about to move. */
export const boosterBattle = (): ICampaignBattle =>
  holdUntil(battleOf(HANSE, ATLAS), GamePhase.Movement, playerId);

/** A QuadVee on its legs, about to move. */
export const quadVeeBattle = (): ICampaignBattle =>
  holdUntil(battleOf(HARPAGOS, ATLAS), GamePhase.Movement, playerId);

/** A 'Mech with five ammunition bins, about to move. */
export const ammunitionBattle = (): ICampaignBattle =>
  holdUntil(battleOf(ATLAS, ARCHER), GamePhase.Movement, playerId);

/** Flying battle armor, or a VTOL, about to move. */
export const flyingSquadBattle = (): ICampaignBattle =>
  holdUntil(
    battleOf('battlearmor/Sylph Battle Armor (Sqd4)', ATLAS),
    GamePhase.Movement,
    playerId,
  );

export const vtolBattle = (): ICampaignBattle =>
  holdUntil(
    battleOf('vehicles/Cobra VTOL Transport (Fusion)', ATLAS),
    GamePhase.Movement,
    playerId,
  );

/** The same 'Mech, about to shoot. */
export const shootingAmmunitionBattle = (): ICampaignBattle =>
  holdUntil(battleOf(ATLAS, ARCHER), GamePhase.WeaponAttack, playerId);

/** This unit runs as near to the other one as it may. */
function close(battle: ICampaignBattle, unitId: string): ICampaignBattle {
  const { units } = battle.session.currentState;
  const { position, facing } = units[unitId];
  const goal = units[unitId === playerId ? opponentId : playerId].position;
  const near = hexesInRange(position, 5)
    .filter((hex) => hexDistance(hex, goal) > 0)
    .sort((a, b) => hexDistance(a, goal) - hexDistance(b, goal));
  for (const to of near)
    try {
      return resolveCampaignAction(battle, {
        kind: 'Move',
        unitId,
        to,
        facing,
        movementType: MovementType.Run,
      });
    } catch (error) {
      if (!(error instanceof CampaignActionRefused)) throw error;
    }
  throw new Error(`${unitId} cannot run`);
}

/** The same 'Mech, about to strike with its fists or feet. */
export function meleeAmmunitionBattle(): ICampaignBattle {
  const moved = close(ammunitionBattle(), playerId);
  return holdUntil(
    campaignActivation(moved.session) === opponentId
      ? close(moved, opponentId)
      : moved,
    GamePhase.PhysicalAttack,
    playerId,
  );
}

const jammed = ({ session }: ICampaignBattle): boolean =>
  mayOrderTurretJamCleared(session, playerId);

/** A tank whose turret the Atlas jammed, about to shoot. */
export const jammedTankBattle = (): Promise<ICampaignBattle> =>
  findBattle({
    needs: 'a jammed turret on a tank that can still shoot',
    firstSeed: 118,
    seeds: 400,
    play: (seed) => {
      let battle = battleOf(DEMOLISHER, ATLAS, seed);
      const over = () => battle.session.currentState.status !== 'active';
      for (let step = 0; step < 90 && !over() && !jammed(battle); step++)
        battle = stepCampaignAutomation(battle);
      return battle;
    },
    fits: jammed,
  });

const jammedGun = ({ session }: ICampaignBattle): string | undefined =>
  clearableWeaponJams(session.currentState.units[playerId]).find((id) =>
    mayOrderWeaponJamCleared(session, playerId, id),
  );

/** A tank with a gun the Atlas jammed, about to shoot, and that gun's id. */
export const jammedGunBattle = async (): Promise<
  readonly [ICampaignBattle, string]
> => {
  const found = await findBattle({
    needs: 'a jammed gun on a tank that can still shoot',
    firstSeed: 20,
    seeds: 400,
    play: (seed) => {
      let battle = battleOf(MANTICORE, ATLAS, seed);
      const over = () => battle.session.currentState.status !== 'active';
      for (let step = 0; step < 90 && !over() && !jammedGun(battle); step++)
        battle = stepCampaignAutomation(battle);
      return battle;
    },
    fits: (battle) => jammedGun(battle) !== undefined,
  });
  return [found, jammedGun(found) ?? ''];
};
