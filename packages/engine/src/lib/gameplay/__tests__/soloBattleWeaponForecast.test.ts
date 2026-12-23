/**
 * The solo battle board's weapon forecast previews the committed attack
 * projection the engine stamps on the declaration it records, and names why
 * a weapon cannot fire.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import type { IGameSession, IHexGrid, IUnitGameState } from '@/types/gameplay';
import type { IAttackDeclaredPayload } from '@/types/gameplay/GameSessionAttackEvents';

import {
  open,
  opponentId,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { campaignActivation } from '@/lib/campaign/battle/campaignAction';
import {
  resolveCampaignAction,
  type ICampaignBattle,
} from '@/lib/campaign/battle/campaignBattle';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import {
  Facing,
  FiringArc,
  GameEventType,
  GamePhase,
  RangeBracket,
} from '@/types/gameplay';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { weaponOptions, type IWeaponOption } from '../soloBattleWeaponForecast';

const [PPC_1, PPC_2, PPC_3, SMALL_LASER] = [
  'awesome-aws-8q-ppc-1',
  'awesome-aws-8q-ppc-2',
  'awesome-aws-8q-ppc-3',
  'awesome-aws-8q-small-laser-1',
];
const PPC_READY = 'Medium · TN 4 · 92%';

/** Accepted Pass and AdvancePhase commands until the player may fire. */
function atPlayerWeaponAttack(): ICampaignBattle {
  let battle = open({ damaged: false, mapRadius: 9 });
  for (let step = 0; step < 80; step += 1) {
    const active = campaignActivation(battle.session);
    if (
      battle.session.currentState.phase === GamePhase.WeaponAttack &&
      active === playerId
    )
      return battle;
    battle = resolveCampaignAction(
      battle,
      active ? { kind: 'Pass', unitId: active } : { kind: 'AdvancePhase' },
    );
  }
  throw new Error('The player never reached a weapon attack activation');
}

function withUnit(
  session: IGameSession,
  unitId: string,
  patch: Partial<IUnitGameState>,
): IGameSession {
  const { units } = session.currentState;
  return {
    ...session,
    currentState: {
      ...session.currentState,
      units: { ...units, [unitId]: { ...units[unitId], ...patch } },
    },
  };
}

function notes(options: readonly IWeaponOption[]): Record<string, string> {
  return Object.fromEntries(options.map((option) => [option.id, option.note]));
}

let battle: ICampaignBattle;
let grid: IHexGrid;

beforeAll(() => {
  battle = atPlayerWeaponAttack();
  grid = createRecoveredGridFromSession(battle.session);
});

function forecast(
  session: IGameSession,
  targetId: string | null = opponentId,
  adapted = battle.deployment.playerAdapted[0],
): readonly IWeaponOption[] {
  return weaponOptions(session, grid, adapted, targetId);
}

describe('weaponOptions', () => {
  it('forecasts each ready weapon at the target number and bracket the engine records', () => {
    const { session } = battle;
    const options = forecast(session);
    expect(notes(options)).toEqual({
      [PPC_1]: PPC_READY,
      [PPC_2]: PPC_READY,
      [PPC_3]: PPC_READY,
      [SMALL_LASER]: 'Out of range',
    });
    const ready = options.filter((option) => option.available);
    expect(ready.map((option) => option.id)).toEqual([PPC_1, PPC_2, PPC_3]);
    for (const option of ready) {
      const accepted = resolveCampaignAction(battle, {
        kind: 'Attack',
        attackerId: playerId,
        targetId: opponentId,
        weaponIds: [option.id],
      });
      const declared = accepted.session.events
        .slice(session.events.length)
        .find((event) => event.type === GameEventType.AttackDeclared)
        ?.payload as IAttackDeclaredPayload | undefined;
      const recorded = declared?.weaponAttacks?.find(
        (attack) => attack.weaponId === option.id,
      );
      expect([recorded?.toHitNumber, declared?.range]).toEqual([
        option.toHit,
        option.bracket,
      ]);
    }
  });

  it('forecasts the same from the player view that withholds opposing combat profiles', () => {
    const view = soloPlayerView(battle);
    expect(
      weaponOptions(
        view.session,
        createRecoveredGridFromSession(view.session),
        view.playerAdapted[0],
        opponentId,
      ),
    ).toEqual(forecast(battle.session));
  });

  it('asks for a target before it forecasts', () => {
    for (const targetId of [null, 'not-deployed']) {
      const options = forecast(battle.session, targetId);
      expect(options.some((option) => option.available)).toBe(false);
      expect(new Set(options.map((option) => option.note))).toEqual(
        new Set(['Choose a target']),
      );
    }
  });

  it('names a jammed or destroyed weapon and still forecasts the rest', () => {
    const jammed = withUnit(battle.session, playerId, {
      jammedWeapons: [PPC_1],
    });
    const destroyed = withUnit(battle.session, playerId, {
      destroyedEquipment: [PPC_1],
    });
    const rest = {
      [PPC_2]: PPC_READY,
      [PPC_3]: PPC_READY,
      [SMALL_LASER]: 'Out of range',
    };
    expect(notes(forecast(jammed))).toEqual({ [PPC_1]: 'Jammed', ...rest });
    expect(notes(forecast(destroyed))).toEqual({
      [PPC_1]: 'Destroyed',
      ...rest,
    });
  });

  it('has no forecast for a target off the board', () => {
    const offBoard = withUnit(battle.session, opponentId, {
      position: { q: 40, r: 40 },
    });
    expect(new Set(forecast(offBoard).map((option) => option.note))).toEqual(
      new Set(['No forecast for this target']),
    );
  });

  it('shows minimum range and short-range numbers beside the target', () => {
    const enemy = battle.session.currentState.units[opponentId].position;
    const adjacent = withUnit(battle.session, playerId, {
      position: { q: enemy.q, r: enemy.r - 1 },
      facing: Facing.South,
      secondaryFacing: Facing.South,
    });
    const options = forecast(adjacent);
    expect(notes(options)).toEqual({
      [PPC_1]: 'Short · TN 5 · 83% · Minimum range',
      [PPC_2]: 'Short · TN 5 · 83% · Minimum range',
      [PPC_3]: 'Short · TN 5 · 83% · Minimum range',
      [SMALL_LASER]: 'Short · TN 2 · 100%',
    });
    expect(
      options.every(
        (option) => option.available && option.bracket === RangeBracket.Short,
      ),
    ).toBe(true);
  });

  it('gives the projection’s reason when a weapon cannot fire at the target', () => {
    const attacker = battle.session.currentState.units[playerId];
    const away = ((attacker.facing + 3) % 6) as Facing;
    const turned = withUnit(battle.session, playerId, {
      facing: away,
      secondaryFacing: away,
    });
    const [awesome] = battle.deployment.playerAdapted;
    const frontMounted = {
      ...awesome,
      weapons: awesome.weapons.map((weapon) => ({
        ...weapon,
        mountingArc: FiringArc.Front,
        mountingArcs: [FiringArc.Front],
      })),
    };
    expect(notes(forecast(turned, opponentId, frontMounted))).toEqual({
      [PPC_1]: 'Out of rear arc',
      [PPC_2]: 'Out of rear arc',
      [PPC_3]: 'Out of rear arc',
      [SMALL_LASER]: 'Out of range',
    });
    expect(notes(forecast(battle.session, playerId))).toEqual(
      Object.fromEntries(
        [PPC_1, PPC_2, PPC_3, SMALL_LASER].map((id) => [
          id,
          'Attacker and target occupy the same hex',
        ]),
      ),
    );
  });
});
