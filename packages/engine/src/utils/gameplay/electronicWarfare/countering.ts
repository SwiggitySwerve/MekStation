import type { IECMSuite } from './types';

import { reaches } from './ecmSources';

/** Only an Angel ECCM meets an Angel ECM. */
function counters(eccm: IECMSuite, ecm: IECMSuite): boolean {
  return ecm.type !== 'angel' || eccm.type === 'angel';
}

/** An Angel ECCM is not used up on a lesser suite. */
function usedUpBy(eccm: IECMSuite, ecm: IECMSuite): boolean {
  return eccm.type !== 'angel' || ecm.type === 'angel';
}

/**
 * The suites left once ECCM over an enemy carrier's own hex has removed that
 * carrier's whole field, and with it the ECCM unless `usedUpBy` spares it
 * (ComputeECM.java:402-455, MegaMek 48fcb2f64a1b). Angel fields go first and
 * later units before earlier ones (ComputeECM.java:399-400); the ECCM are
 * tried in unit order.
 */
export function negateECMAtSource(
  suites: readonly IECMSuite[],
): readonly IECMSuite[] {
  const gone = new Set<IECMSuite>();
  const fields = suites
    .filter((suite) => suite.mode === 'ecm')
    .reverse()
    .sort((a, b) => Number(b.type === 'angel') - Number(a.type === 'angel'));

  for (const ecm of fields) {
    const eccm = suites.find(
      (suite) =>
        suite.mode === 'eccm' &&
        !gone.has(suite) &&
        suite.teamId !== ecm.teamId &&
        reaches(suite, ecm.position) &&
        counters(suite, ecm),
    );
    if (!eccm) continue;
    gone.add(ecm);
    if (usedUpBy(eccm, ecm)) gone.add(eccm);
  }

  return suites.filter((suite) => !gone.has(suite));
}

/**
 * One ECCM suite cancels one ECM suite. Only Angel ECCM cancels an Angel; a
 * Clan suite is otherwise as a Guardian, and an Angel ECCM is not used up on
 * either (ComputeECM.java:402-455, MegaMek 48fcb2f64a1b).
 */
export function calculateECCMCountering(
  enemyECMs: readonly IECMSuite[],
  friendlyECCMs: readonly IECMSuite[],
): {
  readonly uncounteredEnemyECMs: readonly IECMSuite[];
  readonly counteredEnemyECMs: readonly IECMSuite[];
} {
  const angelLast = (suite: IECMSuite): number =>
    suite.type === 'angel' ? 1 : 0;
  // Angel ECM first, while every Angel ECCM is still free to meet it.
  const sortedEnemies = [...enemyECMs].sort(
    (a, b) => angelLast(b) - angelLast(a),
  );
  const availableECCMs = [...friendlyECCMs].sort(
    (a, b) => angelLast(a) - angelLast(b),
  );

  const counteredEnemyECMs: IECMSuite[] = [];
  const usedECCMs = new Set<string>();

  for (const enemy of sortedEnemies) {
    const counter = availableECCMs.find(
      (eccm) => !usedECCMs.has(eccm.entityId) && counters(eccm, enemy),
    );
    if (!counter) continue;
    if (usedUpBy(counter, enemy)) {
      usedECCMs.add(counter.entityId);
    }
    counteredEnemyECMs.push(enemy);
  }

  const counteredIds = new Set(counteredEnemyECMs.map((ecm) => ecm.entityId));
  const uncounteredEnemyECMs = sortedEnemies.filter(
    (ecm) => !counteredIds.has(ecm.entityId),
  );

  return { uncounteredEnemyECMs, counteredEnemyECMs };
}
