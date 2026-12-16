/**
 * A deployment review is idempotent only under one command id. Keep that id
 * while the campaign, saved head and proposal stay the same, so a retry after
 * a lost reply replays the saved review instead of conflicting with it.
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { useRef } from 'react';

import type { SoloOperation } from '@/types/campaign/SoloOperations';

interface IHeldPrepare {
  readonly key: string;
  readonly commandId: string;
}

export interface IPrepareCommandIds {
  /** The id to send for this exact proposal, reused until it settles. */
  idFor(campaignId: string, input: Omit<SoloOperation, 'commandId'>): string;
  /** Forget the id once its review was saved or cancelled. */
  settle(commandId?: string): void;
  /**
   * True when this screen sent the id but never received its saved review,
   * so a saved review under it came from an earlier, unanswered request.
   */
  isUnanswered(commandId: string): boolean;
}

export function usePrepareCommandId(): IPrepareCommandIds {
  const held = useRef<IHeldPrepare | undefined>(undefined);
  const unanswered = useRef(new Set<string>());
  return {
    idFor(campaignId, input) {
      const key = JSON.stringify([campaignId, input]);
      if (held.current?.key !== key)
        held.current = { key, commandId: crypto.randomUUID() };
      unanswered.current.add(held.current.commandId);
      return held.current.commandId;
    },
    settle(commandId) {
      if (commandId) unanswered.current.delete(commandId);
      else unanswered.current.clear();
      if (!commandId || held.current?.commandId === commandId)
        held.current = undefined;
    },
    isUnanswered(commandId) {
      return unanswered.current.has(commandId);
    },
  };
}
