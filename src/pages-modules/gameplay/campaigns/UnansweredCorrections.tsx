import React, { useMemo, useState, useSyncExternalStore } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { toast } from '@/components/shared/Toast';
import { Button, Notice } from '@/components/ui';
import {
  coopCorrectionProblem,
  correctionPlace,
  isCorrectionUnderWay,
  repeatCoopGmIntervention,
  type CorrectionPlace,
} from '@/lib/campaign/coop/coopGmIntervention';
import {
  forgetCorrection,
  subscribeUnansweredCorrections,
  unansweredCorrections,
  type IUnansweredCorrection,
} from '@/lib/campaign/coop/unansweredCorrections';

/** What the game master can do about a correction. */
const ADVICE: Readonly<Record<CorrectionPlace, string>> = {
  here: 'It may already be applied. Send Again gives the co-op host the same correction: if it arrived before, nothing is paid again, and if it never arrived, it is applied now.',
  'another-session':
    'It was sent in another co-op session, so it cannot be asked about here. Check the balance and the ledger before you correct it again.',
  'another-player':
    'It was sent by another player, so it cannot be asked about here. Check the balance and the ledger before you correct it again.',
  damaged:
    'What this browser kept about it is damaged, so it cannot be asked about. Check the balance and the ledger before you make another correction.',
};

const idsUnderWay = (campaignId: string): string[] =>
  unansweredCorrections(campaignId)
    .map(({ intentId }) => intentId)
    .filter(isCorrectionUnderWay);

/**
 * The funds corrections whose answer never came. One of this session can be
 * sent again, which gets the server's receipt for it. One of
 * another session, or whose copy is damaged, cannot be asked about, so the
 * game master checks the balance instead.
 * One still on its way is the approval card's to show, unless it was sent
 * before this page opened: then it holds the next one back for no visible
 * reason, so it is named here.
 */
export function UnansweredCorrections({
  campaign,
  onApplied,
}: {
  readonly campaign: ICampaign;
  /** The server has applied one: its record is ahead of the page. */
  readonly onApplied: () => Promise<unknown>;
}): React.ReactElement {
  const [sentBefore] = useState(() => idsUnderWay(campaign.id));
  // As text, so that an unchanged list is the same snapshot.
  const waiting = useSyncExternalStore(
    subscribeUnansweredCorrections,
    () =>
      JSON.stringify(
        unansweredCorrections(campaign.id)
          .map((kept) => ({
            ...kept,
            isUnderWay: isCorrectionUnderWay(kept.intentId),
          }))
          .filter(
            ({ intentId, isUnderWay }) =>
              !isUnderWay || sentBefore.includes(intentId),
          ),
      ),
    () => '[]',
  );
  const corrections = useMemo(
    () =>
      JSON.parse(waiting) as (IUnansweredCorrection & {
        readonly isUnderWay: boolean;
      })[],
    [waiting],
  );
  const [asking, setAsking] = useState<string | null>(null);

  const sendAgain = async (
    correction: IUnansweredCorrection,
  ): Promise<void> => {
    if (asking) return;
    setAsking(correction.intentId);
    try {
      const answer = await repeatCoopGmIntervention(campaign, correction);
      if (answer.kind === 'accepted') await onApplied();
      toast(
        answer.kind === 'accepted'
          ? {
              message: `The co-op host has applied this correction once: ${correction.sent?.intent.payload.summary}`,
              variant: 'success',
            }
          : {
              message:
                answer.kind === 'unconfirmed'
                  ? 'This correction is still not confirmed. Try again later, while you are connected as the host.'
                  : coopCorrectionProblem(answer),
              variant: answer.kind === 'refused' ? 'error' : 'warning',
              duration: 7000,
            },
      );
    } finally {
      setAsking(null);
    }
  };

  return (
    <>
      {corrections.map((correction) => {
        const { intentId, isUnderWay, sent } = correction;
        if (isUnderWay)
          return (
            <Notice
              key={intentId}
              tone="info"
              title="A Correction Is Waiting for Its Answer"
              className="mb-3"
              data-testid="unanswered-correction"
            >
              {sent?.intent.payload.summary} The co-op host has not answered
              yet. You can make the next correction once it has.
            </Notice>
          );
        const place = correctionPlace(campaign, correction);
        return (
          <Notice
            key={intentId}
            tone="warning"
            title="A Correction Has No Answer"
            className="mb-3"
            data-testid="unanswered-correction"
            action={
              place === 'here' ? (
                <Button
                  variant="secondary"
                  disabled={asking !== null}
                  onClick={() => void sendAgain(correction)}
                >
                  Send Again
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => forgetCorrection(correction)}
                >
                  I Have Checked It
                </Button>
              )
            }
          >
            {sent?.intent.payload.summary} {ADVICE[place]}
          </Notice>
        );
      })}
    </>
  );
}
