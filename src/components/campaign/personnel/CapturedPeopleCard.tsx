/**
 * The company's own people in enemy hands: who holds them, what the enemy asks
 * and how they come home. Renders nothing when there are none.
 */
import React, { useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { ICampaign } from '@/types/campaign/Campaign';

import { Badge, Button, Card } from '@/components/ui';
import {
  captiveValue,
  isContractOver,
} from '@/lib/campaign/prisoners/captives';
import { ransomCaptives } from '@/stores/campaign/prisonerActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';

const cbills = (amount: number): string =>
  `${amount.toLocaleString('en-US')} C-bills`;

export function CapturedPeopleCard({
  campaign,
}: {
  readonly campaign: ICampaign;
}): React.ReactElement | null {
  const pilots = useCampaignRosterStore((state) => state.pilots);
  const [refusal, setRefusal] = useState<string>();
  const captives = campaign.capturedPeople ?? [];
  const offer = campaign.capturedRansomOffer;
  if (!captives.length) return null;

  const run = (result: ICommandActionResult): void =>
    setRefusal(result.applied ? undefined : result.reason);

  return (
    <Card className="mb-4 p-4" data-testid="captured-people-card">
      <h2 className="text-text-theme-primary text-lg font-semibold">
        Captured by the Enemy
      </h2>
      <p className="text-text-theme-secondary mt-1 text-sm">
        Winning the contract brings them home. Until it ends the enemy may ask a
        ransom at the start of a month; afterwards you can buy them back at any
        time.
      </p>
      {offer && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-text-theme-secondary text-sm">
            The enemy asks {cbills(offer.amount)} for {offer.pilotIds.length} of{' '}
            {captives.length}. The offer lapses at the start of next month.
          </p>
          <Button
            variant="primary"
            size="sm"
            onClick={() => run(ransomCaptives())}
          >
            Pay Ransom
          </Button>
        </div>
      )}
      {refusal && (
        <p className="mt-2 text-sm text-red-400" role="alert">
          {refusal}
        </p>
      )}
      <ul className="divide-border-theme-subtle mt-2 divide-y">
        {captives.map((captive) => {
          const { pilotId, faction, capturedOn } = captive;
          const name =
            pilots.find((one) => one.pilotId === pilotId)?.pilotName ??
            'Unknown';
          return (
            <li
              key={pilotId}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <div className="min-w-0">
                <p className="text-text-theme-primary flex flex-wrap items-center gap-2 font-medium">
                  {name}
                  {offer?.pilotIds.includes(pilotId) && (
                    <Badge variant="amber">Ransom Asked</Badge>
                  )}
                </p>
                <p className="text-text-theme-secondary text-xs">
                  Held by {faction} · Captured {capturedOn}
                </p>
              </div>
              {isContractOver(campaign, captive) && (
                <Button
                  size="sm"
                  aria-label={`Buy Back ${name}`}
                  onClick={() => run(ransomCaptives(pilotId))}
                >
                  Buy Back for {cbills(captiveValue([pilotId], pilots))}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
