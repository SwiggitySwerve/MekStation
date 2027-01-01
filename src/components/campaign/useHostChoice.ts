/** Runs what a host chooses with a button, and keeps why it was refused. */
import { useRef, useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { MaybePromise } from '@/stores/campaign/useCampaignStore.types';

import { whileOpen } from '@/stores/campaign/campaignVisit';
import { isPromiseLike } from '@/stores/campaign/maybePromise';

interface IHostChoice {
  readonly busy: boolean;
  readonly refusal: string | undefined;
  run<T extends ICommandActionResult>(
    choose: () => MaybePromise<T>,
    answered?: (result: T) => void,
  ): void;
  clearRefusal(): void;
}

/**
 * Solo answers `run` at once. A co-op choice is `busy` until its save is
 * answered, and another press does nothing meanwhile. `answered` gets the
 * result, also after the button is gone, but not once the campaign was left.
 */
export function useHostChoice(): IHostChoice {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<string>();

  const run = <T extends ICommandActionResult>(
    choose: () => MaybePromise<T>,
    answered?: (result: T) => void,
  ): void => {
    if (running.current) return;
    const isHere = whileOpen();
    const show = (result: T): void => {
      setRefusal(result.applied ? undefined : result.reason);
      answered?.(result);
    };
    const answer = choose();
    if (!isPromiseLike(answer)) {
      show(answer);
      return;
    }
    running.current = true;
    setBusy(true);
    setRefusal(undefined);
    void answer
      .then((result) => {
        if (isHere()) show(result);
      })
      .finally(() => {
        running.current = false;
        setBusy(false);
      });
  };
  return {
    busy,
    refusal,
    run,
    clearRefusal: (): void => setRefusal(undefined),
  };
}
