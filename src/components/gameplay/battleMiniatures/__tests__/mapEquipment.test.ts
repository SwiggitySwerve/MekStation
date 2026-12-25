/**
 * Exhaustive table for the miniature-model gate in the real mapEquipment.
 * Ported from the TLA-ts audit's map model (docs/audits/2026-12-18-tla-ts.md,
 * docs/audits/2026-12-18-tla-ts/observations.json), which caught a removed
 * current-side guard. ServerBattle.mapRoster.test.tsx covers the rendered path.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import {
  GameSide,
  type IGameSession,
  type IWeaponStatus,
} from '@/types/gameplay';

import { mapEquipment, type MapBattleSource } from '../mapEquipment';

type Mode = 'hosted' | 'campaign' | 'local';
type Profiles = 'both' | 'own' | 'other' | 'none';
type Current = 'kept' | 'swapped' | 'missing';

const ids = {
  [GameSide.Player]: 'player-unit',
  [GameSide.Opponent]: 'opponent-unit',
} as Record<GameSide, string>;
const other = (side: GameSide) =>
  side === GameSide.Player ? GameSide.Opponent : GameSide.Player;

const laser = { weaponId: 'medium-laser' } as unknown as IWeaponStatus;
// One armed and one explicitly unarmed unit: empty rosters stay empty.
const unitWeapons = {
  [ids[GameSide.Player]]: [laser],
  [ids[GameSide.Opponent]]: [],
};

/** Only the fields mapEquipment reads. */
function session(current: Current, fogOfWar?: boolean): IGameSession {
  const side = (original: GameSide) =>
    current === 'swapped' ? other(original) : original;
  return {
    units: [
      { id: ids[GameSide.Player], side: GameSide.Player },
      { id: ids[GameSide.Opponent], side: GameSide.Opponent },
    ],
    currentState: {
      units:
        current === 'missing'
          ? {}
          : {
              [ids[GameSide.Player]]: { side: side(GameSide.Player) },
              [ids[GameSide.Opponent]]: { side: side(GameSide.Opponent) },
            },
    },
    config: fogOfWar === undefined ? {} : { fogOfWar },
  } as unknown as IGameSession;
}

const tonnage = { [GameSide.Player]: 80, [GameSide.Opponent]: 20 } as Record<
  GameSide,
  number
>;

function source(
  mode: Mode,
  profiles: Profiles,
  seat: GameSide,
): MapBattleSource | undefined {
  if (mode === 'local') return undefined;
  const sides =
    profiles === 'both'
      ? [seat, other(seat)]
      : profiles === 'own'
        ? [seat]
        : profiles === 'other'
          ? [other(seat)]
          : [];
  return {
    mode,
    tonnageByUnit: new Map(sides.map((s) => [ids[s], tonnage[s]])),
  };
}

const cases = (['hosted', 'campaign', 'local'] as const).flatMap((mode) =>
  [GameSide.Player, GameSide.Opponent].flatMap((seat) =>
    (['kept', 'swapped', 'missing'] as const).flatMap((current) =>
      (['both', 'own', 'other', 'none'] as const).map(
        (profiles) => [mode, seat, current, profiles] as const,
      ),
    ),
  ),
);

describe('mapEquipment miniature gate', () => {
  it.each(cases)(
    '%s seat %s with current sides %s and %s profiles',
    (mode, seat, current, profiles) => {
      const game = session(current);
      const result = mapEquipment(
        game,
        seat,
        unitWeapons,
        source(mode, profiles, seat),
      );
      // Map targeting always receives the caller's verified rows unchanged.
      expect(result.unitWeapons).toBe(unitWeapons);

      if (mode === 'hosted') {
        expect(result.miniatureRoster).toBeNull();
        return;
      }
      const roster = result.miniatureRoster;
      expect(roster).toMatchObject({
        units: game.units,
        playerSide: seat,
        fogOfWar: false,
      });
      if (mode === 'local') {
        expect(roster?.solo).toBeUndefined();
        expect(roster?.weapons).toBe(unitWeapons);
        return;
      }

      // Campaign: a model needs the seat now and at deployment plus a profile.
      const own = ids[seat];
      const authorized =
        current === 'kept' && (profiles === 'both' || profiles === 'own')
          ? [own]
          : [];
      expect([...(roster?.solo?.playerIds ?? [])]).toEqual(authorized);
      expect([...(roster?.solo?.tonnageByUnit ?? [])]).toEqual(
        authorized.map((id) => [id, tonnage[seat]]),
      );
      expect(roster?.weapons).toEqual(
        Object.fromEntries(authorized.map((id) => [id, unitWeapons[id]])),
      );
    },
  );

  it.each([
    [undefined, false],
    [false, false],
    [true, true],
  ] as const)('reports fog %s as %s', (fogOfWar, expected) => {
    for (const mode of ['campaign', 'local'] as const) {
      expect(
        mapEquipment(
          session('kept', fogOfWar),
          GameSide.Player,
          unitWeapons,
          source(mode, 'both', GameSide.Player),
        ).miniatureRoster?.fogOfWar,
      ).toBe(expected);
    }
  });
});
