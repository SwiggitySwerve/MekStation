import { logger } from '@/utils/logger';

export interface IBattleFeedback {
  readonly message: string;
  readonly variant: 'error' | 'info';
  readonly duration: number;
  /** Keep connection failures with network status when an order is refused. */
  readonly recovery?: true;
}

type Receiver = (notice: IBattleFeedback) => void;
const board = new Set<Receiver>();
const outside = new Set<Receiver>();

/** Only the foremost board gets an intent refusal. A reconnect can fail
 * before that board mounts, so retain the app's ordinary fallback. */
export function receiveBattleFeedback(
  receiver: Receiver,
  scope: 'board' | 'outside' = 'board',
): () => void {
  const listeners = scope === 'board' ? board : outside;
  listeners.add(receiver);
  return () => {
    listeners.delete(receiver);
  };
}

export function reportBattleFeedback(notice: IBattleFeedback): void {
  const receiver = Array.from(board.size ? board : outside).at(-1);
  if (receiver) receiver(notice);
  else logger.warn(notice.message);
}
