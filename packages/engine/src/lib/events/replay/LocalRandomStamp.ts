/**
 * Shape of a local draw batch. Only recovery can check it against the seed.
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 */
export const LOCAL_RANDOM_STAMP_KEYS = [
  'aiDraws',
  'diceDraws',
  'localBatchSize',
  'rolls',
] as const;

export class LocalBattleRandomError extends Error {
  override readonly name = 'LocalBattleRandomError';
}

export interface ILocalRandomStamp {
  readonly aiDraws: number;
  readonly diceDraws: number;
  readonly localBatchSize: number;
  readonly rolls?: readonly number[];
}

/** The local stamp a payload carries, if any. A malformed one throws. */
export function readLocalRandomStamp(
  payload: unknown,
): ILocalRandomStamp | undefined {
  if (
    payload === null ||
    typeof payload !== 'object' ||
    !('aiDraws' in payload)
  )
    return undefined;
  const { aiDraws, diceDraws, localBatchSize, rolls } = payload as Record<
    string,
    unknown
  >;
  if (
    typeof aiDraws !== 'number' ||
    !Number.isSafeInteger(aiDraws) ||
    aiDraws < 0
  )
    throw new LocalBattleRandomError('Malformed local AI draw count');
  if (
    typeof diceDraws !== 'number' ||
    !Number.isSafeInteger(diceDraws) ||
    diceDraws < 0
  )
    throw new LocalBattleRandomError('Malformed local dice draw count');
  if (
    typeof localBatchSize !== 'number' ||
    !Number.isSafeInteger(localBatchSize) ||
    localBatchSize < 1
  )
    throw new LocalBattleRandomError('Malformed local batch size');
  const position = { aiDraws, diceDraws, localBatchSize };
  if (rolls === undefined) return position;
  if (
    !Array.isArray(rolls) ||
    rolls.length === 0 ||
    rolls.some((roll) => !Number.isInteger(roll) || roll < 1 || roll > 6)
  )
    throw new LocalBattleRandomError('Malformed local dice batch');
  return { ...position, rolls };
}
