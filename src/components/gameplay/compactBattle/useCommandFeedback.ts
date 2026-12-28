import React from 'react';

import {
  receiveBattleFeedback,
  type IBattleFeedback,
} from '@/stores/battleFeedback';

/** Repeat refusals renew their timer in place. Never carry a message from
 * one board to another, including when the app has two boards mounted. */
export function useCommandFeedback(): {
  readonly messages: readonly IBattleFeedback[];
  readonly dismiss: (message: string) => void;
} {
  const [messages, setMessages] = React.useState<readonly IBattleFeedback[]>(
    [],
  );
  const timers = React.useRef(new Map<string, number>());
  const dismiss = React.useCallback((message: string) => {
    window.clearTimeout(timers.current.get(message));
    timers.current.delete(message);
    setMessages((current) =>
      current.filter((entry) => entry.message !== message),
    );
  }, []);
  React.useLayoutEffect(() => {
    const pending = timers.current;
    const stop = receiveBattleFeedback((notice) => {
      const { message, duration } = notice;
      window.clearTimeout(pending.get(message));
      pending.set(
        message,
        window.setTimeout(() => dismiss(message), duration),
      );
      // A replacement refusal must not uncover the previous one when it
      // expires. The connection status has a separate lifetime.
      setMessages((current) => [
        ...current.filter((entry) => entry.recovery !== notice.recovery),
        notice,
      ]);
    });
    return () => {
      stop();
      pending.forEach((timer) => window.clearTimeout(timer));
      pending.clear();
    };
  }, [dismiss]);
  return { messages, dismiss };
}
