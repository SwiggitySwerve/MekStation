/** The lobby page's rewind calls: a preview, then a commit of exactly it. */

import { useCallback, useRef, useState } from 'react';

import type { GmRewindPreviewOutcome } from '@/components/multiplayer/gmRewindPreviewPhrasing';
import type { IPreviewGmCombatRewindInput } from '@/lib/multiplayer/client/previewGmCombatRewind';
import type {
  GmCombatRewindCommitResult,
  GmCombatRewindPreviewResult,
  IGmRewindPoint,
} from '@/lib/multiplayer/server/history/GmCombatRewindResult';

import {
  commitGmCombatRewind,
  GmCombatRewindNotSentError,
} from '@/lib/multiplayer/client/commitGmCombatRewind';
import { previewGmCombatRewind } from '@/lib/multiplayer/client/previewGmCombatRewind';
import { readGmRewindHead } from '@/lib/multiplayer/client/readGmRewindHead';

export interface IUseGmRewindProducersInput {
  readonly matchId: string | null;
  readonly wireToken: string | null;
}

export interface IUseGmRewindProducers {
  /** Where the battle can go back to, as of the last preview. */
  readonly rewindPoints: readonly IGmRewindPoint[];
  readonly onPreviewRewind: (
    targetRevision?: number,
  ) => Promise<GmRewindPreviewOutcome>;
  readonly onConfirmRewind: (
    reason?: string,
  ) => Promise<GmCombatRewindCommitResult>;
}

type GmRewindRequest =
  | {
      readonly kind: 'request';
      readonly request: IPreviewGmCombatRewindInput;
      readonly rewindPoints: readonly IGmRewindPoint[];
    }
  | Extract<GmCombatRewindPreviewResult, { kind: 'refused' }>
  | { readonly kind: 'unavailable' };

const UNAVAILABLE = Object.freeze({ kind: 'unavailable' });

const NOTHING_TO_TAKE_BACK = Object.freeze({
  kind: 'refused',
  reason: 'rewind-target-above-head',
  detail: 'no whole order lies before the head',
});

/**
 * Names the server's own head and digest unchanged. Without a target it
 * takes back the newest order.
 */
async function buildGmRewindRequest(
  input: IUseGmRewindProducersInput,
  targetRevision?: number,
): Promise<GmRewindRequest> {
  if (!input.matchId || !input.wireToken) return UNAVAILABLE;
  const outcome = await readGmRewindHead({
    matchId: input.matchId,
    wireToken: input.wireToken,
  });
  // The commit is refused without the digest of the head it replaces.
  if (outcome.kind !== 'head' || !outcome.head.digest) return UNAVAILABLE;
  const { head, rewindPoints } = outcome;
  const target = targetRevision ?? rewindPoints.at(-1)?.revision;
  if (target === undefined) return NOTHING_TO_TAKE_BACK;
  return {
    kind: 'request',
    rewindPoints,
    request: {
      matchId: input.matchId,
      wireToken: input.wireToken,
      targetRevision: target,
      expectedBranchId: head.branchId,
      expectedRevision: head.revision,
      expectedDigest: head.digest,
      expectedGeneration: head.generation,
    },
  };
}

export function useGmRewindProducers({
  matchId,
  wireToken,
}: IUseGmRewindProducersInput): IUseGmRewindProducers {
  const [rewindPoints, setRewindPoints] = useState<readonly IGmRewindPoint[]>(
    [],
  );
  const lastRewindRequestRef = useRef<IPreviewGmCombatRewindInput | null>(null);
  const latestAskRef = useRef(0);

  const onPreviewRewind = useCallback(
    async (targetRevision?: number): Promise<GmRewindPreviewOutcome> => {
      const ask = ++latestAskRef.current;
      lastRewindRequestRef.current = null;
      const built = await buildGmRewindRequest(
        { matchId, wireToken },
        targetRevision,
      );
      // An older question must not decide what the GM confirms.
      if (ask !== latestAskRef.current) return UNAVAILABLE;
      setRewindPoints(built.kind === 'request' ? built.rewindPoints : []);
      if (built.kind !== 'request') return built;
      const { request } = built;
      const answer = await previewGmCombatRewind(request);
      if (ask !== latestAskRef.current) return UNAVAILABLE;
      if (answer.kind !== 'preview') return answer;
      // Confirm exactly the point and head that produced the warning. Only
      // the original request holds the digest for this revision.
      if (
        answer.matchId !== request.matchId ||
        answer.targetRevision !== request.targetRevision ||
        answer.priorHead?.branchId !== request.expectedBranchId ||
        answer.priorHead.revision !== request.expectedRevision ||
        answer.priorHead.effectiveGeneration !== request.expectedGeneration
      )
        return UNAVAILABLE;
      lastRewindRequestRef.current = request;
      return answer;
    },
    [matchId, wireToken],
  );

  const onConfirmRewind = useCallback(
    async (reason?: string): Promise<GmCombatRewindCommitResult> => {
      // Exactly the body that was previewed, never one built again.
      const request = lastRewindRequestRef.current;
      if (request === null) throw new GmCombatRewindNotSentError();
      // Sent to the server alone, which keeps it in the GM's private record.
      return commitGmCombatRewind({ ...request, reason });
    },
    [],
  );

  return { rewindPoints, onPreviewRewind, onConfirmRewind };
}
