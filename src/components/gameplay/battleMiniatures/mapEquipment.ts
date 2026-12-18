/**
 * Map targeting and model selection have different permissions. A hosted
 * player's verified loadout can inform an order but cannot select a model.
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import type { GameSide, IGameSession } from '@/types/gameplay';

import type {
  GameplayLayoutProps,
  IServerBattleControls,
} from '../GameplayLayout.types';

export type MapBattleSource = Pick<
  IServerBattleControls,
  'mode' | 'tonnageByUnit'
>;

type UnitWeapons = NonNullable<GameplayLayoutProps['unitWeapons']>;

export interface IBattleMapEquipment {
  readonly unitWeapons: UnitWeapons;
  readonly miniatureRoster: {
    readonly units: IGameSession['units'];
    readonly playerSide: GameSide;
    readonly fogOfWar: boolean;
    readonly weapons: UnitWeapons;
    readonly solo?: ReturnType<typeof campaignRoster>;
  } | null;
}

export function mapEquipment(
  session: IGameSession,
  playerSide: GameSide,
  unitWeapons: UnitWeapons,
  source: MapBattleSource | undefined,
): IBattleMapEquipment {
  if (source?.mode === 'hosted') {
    return { unitWeapons, miniatureRoster: null };
  }

  // Recheck the seat against the session independently of the incoming
  // weapon rows. Empty loadouts are valid and missing profiles stay missing.
  const solo = source && campaignRoster(session, playerSide, source);
  return {
    unitWeapons,
    miniatureRoster: {
      units: session.units,
      playerSide,
      fogOfWar: session.config.fogOfWar === true,
      weapons: solo
        ? Object.fromEntries(
            Object.entries(unitWeapons).filter(([id]) =>
              solo.playerIds.has(id),
            ),
          )
        : unitWeapons,
      solo,
    },
  };
}

function campaignRoster(
  session: IGameSession,
  playerSide: GameSide,
  source: MapBattleSource,
) {
  const tonnageByUnit = new Map<string, number>();
  for (const { id, side } of session.units) {
    if (
      side !== playerSide ||
      session.currentState.units[id]?.side !== playerSide
    )
      continue;
    const tonnage = source.tonnageByUnit.get(id);
    if (tonnage !== undefined) tonnageByUnit.set(id, tonnage);
  }
  return { playerIds: new Set(tonnageByUnit.keys()), tonnageByUnit };
}
