import { useMemo } from 'react';

import type { IGameCreatedPayload, IGameSession } from '@/types/gameplay';

import { readSandboxSetup } from '@/lib/sandbox/sandboxSetup';
import { GameEventType } from '@/types/gameplay';
import { SANDBOX_BATTLE_ID } from '@/utils/gameplay/unsavedBattles';

import { battleClimate } from './battleClimate';
import { type IClimateSky, skyOf } from './climateSky';

/**
 * The sky of a battle, from its opening event alone. Only the sandbox reads its
 * own map instead: it records no conditions, so an airless one would have air.
 */
export function useBattleSky(
  session: Pick<IGameSession, 'id' | 'events'>,
): IClimateSky {
  const first = session.events[0];
  const opening =
    first?.type === GameEventType.GameCreated
      ? (first.payload as IGameCreatedPayload)
      : undefined;
  const map =
    session.id === SANDBOX_BATTLE_ID ? readSandboxSetup()?.map : undefined;
  const made = map?.kind === 'generated' ? map.recipe.site.climate : undefined;
  return useMemo(
    () =>
      skyOf(
        battleClimate(opening, made),
        opening?.config.environmentalConditions,
      ),
    [opening, made],
  );
}
