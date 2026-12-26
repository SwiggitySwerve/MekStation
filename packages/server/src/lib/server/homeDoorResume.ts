/**
 * The last open battle on this computer. Nothing listens on startup. Only
 * the signed-in host pressing Resume Battle can use this choice, and only on
 * the same interface, address and subnet. Never guess from a list of guests:
 * the host may have deliberately turned the listener off.
 *
 * Keep this local preference beside the match database, outside saved games,
 * their signed records and data exports. No code, cookie or key belongs here.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { z } from 'zod';

import {
  defaultDbPath,
  shouldUseDurableStore,
} from '@/lib/multiplayer/server/matchDatabaseFile';
import { logger } from '@/utils/logger';

import type { IHomeAddress } from './homeAddresses';

const choice = z.object({
  matchId: z.string().min(1),
  name: z.string().min(1),
  address: z.string().min(1),
  netmask: z.string().min(1),
});

export function homeBattleFile(): string | undefined {
  return shouldUseDurableStore() && defaultDbPath() !== ':memory:'
    ? `${defaultDbPath()}.home.json`
    : undefined;
}

export function lastHomeBattle(
  file: string | undefined,
): z.infer<typeof choice> | undefined {
  if (!file) return undefined;
  try {
    return choice.parse(JSON.parse(readFileSync(file, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      logger.warn('[home-door] could not read the previous network', error);
    return undefined;
  }
}

export function rememberHomeBattle(
  file: string | undefined,
  battle?: IHomeAddress & { matchId: string },
): void {
  if (!file) return;
  try {
    if (battle)
      writeFileSync(file, JSON.stringify(choice.parse(battle)), {
        mode: 0o600,
      });
    else rmSync(file, { force: true });
  } catch (error) {
    logger.warn('[home-door] could not save the network choice', error);
  }
}

export function previousNetwork(
  file: string | undefined,
  matchId: string,
  addresses: readonly IHomeAddress[],
): IHomeAddress | undefined {
  const last = lastHomeBattle(file);
  if (last?.matchId !== matchId) return undefined;
  return addresses.find(
    ({ name, address, netmask }) =>
      name === last.name &&
      address === last.address &&
      netmask === last.netmask,
  );
}
