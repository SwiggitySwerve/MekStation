/** The name a device suggests for its player before they choose one. */
import { hostname, userInfo } from 'node:os';

import { DISPLAY_NAME_MAX_LENGTH } from '@/services/vault/identityLimits';

const NEUTRAL_NAME = 'Player';
/** What a container is called when nobody named it. */
const CONTAINER_ID = /^[0-9a-f]{12}$/;

function accountName(): string {
  try {
    return userInfo().username;
  } catch {
    // An account without an entry in the system's list has no name to keep back.
    return '';
  }
}

/**
 * The computer's own name, or a neutral one when that says nothing or holds the
 * account name: others see it, so the account is never told by itself.
 */
export function defaultDeviceName(
  host = hostname(),
  account = accountName(),
): string {
  const name = (host.split('.')[0] ?? '')
    .trim()
    .slice(0, DISPLAY_NAME_MAX_LENGTH);
  const tellsAccount =
    account !== '' && name.toLowerCase().includes(account.toLowerCase());
  return name === '' ||
    name === 'localhost' ||
    CONTAINER_ID.test(name) ||
    tellsAccount
    ? NEUTRAL_NAME
    : name;
}
