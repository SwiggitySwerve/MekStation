import { IECMSuite } from './types';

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
      (eccm) =>
        !usedECCMs.has(eccm.entityId) &&
        (enemy.type !== 'angel' || eccm.type === 'angel'),
    );
    if (!counter) continue;
    if (counter.type !== 'angel' || enemy.type === 'angel') {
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
