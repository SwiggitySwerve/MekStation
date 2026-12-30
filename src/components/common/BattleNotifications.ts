import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
} from 'react';

export interface INotification {
  id: string;
  message: string;
  variant: 'success' | 'error' | 'warning' | 'info';
  /** Milliseconds. Zero keeps the notice until dismissed or withdrawn. */
  duration?: number;
  action?: { label: string; onClick: () => void };
}

interface IBattleNotifications {
  readonly claim: (id: string) => () => void;
  readonly current: string | undefined;
  readonly pending: readonly INotification[];
  readonly dismiss: (id: string) => void;
}

export const BattleNotificationsContext =
  createContext<IBattleNotifications | null>(null);

/** A notification belongs to one visible surface. Keep its id and action
 * when a board opens or closes while the message is still pending. */
export function useBattleNotifications(): IBattleNotifications | null {
  const id = useId();
  const notices = useContext(BattleNotificationsContext);
  const claim = notices?.claim;
  useLayoutEffect(() => claim?.(id), [claim, id]);
  return notices?.current === id ? notices : null;
}

export function useNotificationTimeout(
  config: INotification,
  dismiss: () => void,
): void {
  useEffect(() => {
    if (!config.duration || config.duration <= 0) return;
    const timer = setTimeout(dismiss, config.duration);
    return () => clearTimeout(timer);
  }, [config, dismiss]);
}
