/** Whether this computer and the host's would play a battle the same way. */

import type { IDoorBuild } from '@/lib/multiplayer/homeDoorGame';

/**
 * Null when the rules and catalog fingerprints agree, or one side has none to
 * compare. Otherwise the sentence the player reads.
 */
export function compareBuilds(
  theirs: IDoorBuild,
  mine: IDoorBuild,
): string | null {
  const differ = (['rulesFingerprint', 'catalogFingerprint'] as const).some(
    (key) => theirs[key] && mine[key] && theirs[key] !== mine[key],
  );
  return differ
    ? `The host runs MekStation ${theirs.appVersion} and you run ${mine.appVersion}, with different rules or unit data. You can play, but your copy may replay differently. The same version of MekStation on both computers avoids that.`
    : null;
}
