/**
 * Every order a player gives in a local battle reaches the saved match log at
 * once, and once only, so a reload finds the whole battle.
 */
import type { IGameEvent } from '@/types/gameplay';

import { recoverLocalBattleRandom } from '@/simulation/core/recoverLocalBattleRandom';
import { GamePhase, GameSide } from '@/types/gameplay';

import type { InteractiveSession } from '../InteractiveSession';

import { GameEngine } from '../GameEngine';
import {
  setInteractiveSessionHost,
  type IInteractiveMatchLog,
} from '../InteractiveSession.host';
import {
  adapted,
  catalogBattle,
  pilot,
  type ICatalogBattle,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Stealth armor and a Guardian ECM suite. */
const ARCHER = 'battlemechs/4-clan-invasion/advanced/Archer ARC-7L';
const COLOSSUS = 'battlemechs/4-clan-invasion/standard/Colossus CLS-5S';
const HERMES = 'battlemechs/4-clan-invasion/advanced/Hermes HER-4K';
const BATTLEMASTER = 'battlemechs/4-clan-invasion/advanced/BattleMaster BLR-CM';
const DEMOLISHER = 'vehicles/Demolisher Heavy Tank (Defensive)';
const MANTICORE = 'vehicles/Manticore Heavy Tank';
const FIGHTER = 'aerospace/Stuka STU-K5';

let saved: IGameEvent[] = [];

beforeEach(() => {
  saved = [];
  setInteractiveSessionHost({
    matchLog: {
      appendEvent: async (_matchId: string, event: IGameEvent) => {
        saved.push(event);
      },
      markMatchCompleted: async () => undefined,
    } as unknown as IInteractiveMatchLog,
    showError: () => {},
  });
});

/** A medium laser hits the vehicle's turret; the dice after pick the critical. */
function hitTurret(battle: ICatalogBattle, critical: readonly number[]): void {
  const laser = battle.attacker.weapons.find(({ name }) =>
    /medium laser/i.test(name),
  )!;
  battle.fire([laser.id], [6, 6, 6, 6, 3, 3, ...critical]);
  battle.nextWeaponPhase();
}

/** A local battle as the app starts one, played to its first `phase`. */
function localBattle(
  phase: GamePhase,
  player: Readonly<Record<string, string>>,
): InteractiveSession {
  const units = Object.entries(player).map(([id, file]) =>
    adapted(file, GameSide.Player, id),
  );
  const session = new GameEngine({
    seed: 3,
    mapRadius: 12,
    turnLimit: 10,
  }).createInteractiveSession(
    units,
    [adapted(ATLAS, GameSide.Opponent, 'target')],
    [
      ...units.map(({ id }) => pilot(id, GameSide.Player)),
      pilot('target', GameSide.Opponent),
    ],
  );
  for (let step = 0; session.getState().phase !== phase; step++) {
    if (step > 6) throw new Error(`The battle never reached ${phase}`);
    session.advancePhase();
  }
  return session;
}

const ORDERS: Readonly<
  Record<string, () => { session: InteractiveSession; give: () => void }>
> = {
  clearTurretJam: () => {
    const battle = catalogBattle(ATLAS, 3, DEMOLISHER);
    hitTurret(battle, [4, 3]);
    const { session } = battle;
    return { session, give: () => session.clearTurretJam('target') };
  },
  clearWeaponJam: () => {
    const battle = catalogBattle(ATLAS, 3, MANTICORE);
    hitTurret(battle, [5, 3, 1, 3, 3]);
    const { session, target } = battle;
    const { id } = target.weapons.find(({ name }) => name === 'SRM 6')!;
    return { session, give: () => session.clearWeaponJam('target', id) };
  },
  giveUnitOrder: () => {
    const { session } = catalogBattle(ATLAS, 9, ARCHER);
    return { session, give: () => session.giveUnitOrder('target', 'eccm') };
  },
  switchStealthArmor: () => {
    const { session } = catalogBattle(ATLAS, 9, ARCHER);
    return { session, give: () => session.switchStealthArmor('target', false) };
  },
  switchEquipment: () => {
    const { session, attacker } = catalogBattle(COLOSSUS, 6);
    session.applyAttack('target', 'attacker', []);
    const { id } = attacker.weapons.find(({ name }) => name === 'PPC')!;
    return {
      session,
      give: () => session.switchEquipment('attacker', true, id),
    };
  },
  chooseC3Network: () => {
    const session = localBattle(GamePhase.Initiative, {
      slave: HERMES,
      master: BATTLEMASTER,
      other: BATTLEMASTER,
    });
    return { session, give: () => session.chooseC3Network('slave', 'other') };
  },
  fly: () => {
    const session = localBattle(GamePhase.Movement, { fighter: FIGHTER });
    return {
      session,
      give: () =>
        session.fly('fighter', { velocity: 0, altitude: 0, turns: [] }),
    };
  },
};

describe.each(Object.entries(ORDERS))('%s', (_name, prepare) => {
  it('is saved with the order, once', () => {
    const { session, give } = prepare();
    const before = session.getSession().events.length;
    saved = [];

    give();

    const given = session.getSession().events.slice(before);
    expect(given.length).toBeGreaterThan(0);
    expect(saved).toEqual(given);
  });

  it('is saved once when a host validates the command first', () => {
    const { session, give } = prepare();
    const before = session.getSession().events.length;
    saved = [];

    session.withValidatedCommand(give, () => {
      expect(saved).toEqual([]);
    });

    const given = session.getSession().events.slice(before);
    expect(given.length).toBeGreaterThan(0);
    expect(saved).toEqual(given);
  });
});

it('leaves a battle that loads again after an order', () => {
  const session = localBattle(GamePhase.WeaponAttack, { archer: ARCHER });
  for (let step = 0; session.getActiveUnitId() !== 'archer'; step++) {
    if (step > 3) throw new Error('The Archer never acts');
    session.passActivation(session.getActiveUnitId()!);
  }
  session.switchStealthArmor('archer', false);
  session.advancePhase();

  const log = session.getSession();
  expect(saved.map(({ sequence }) => sequence)).toEqual(
    log.events.slice(2).map(({ sequence }) => sequence),
  );
  const reloaded = {
    ...log,
    events: [...log.events.slice(0, 2), ...saved],
  };
  expect(() =>
    recoverLocalBattleRandom(JSON.parse(JSON.stringify(reloaded))),
  ).not.toThrow();
});
