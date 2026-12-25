import React, { useState } from 'react';

import type { ICommandActionResult } from '@/stores/campaign/campaignCommandActions';
import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { CampaignFact, CampaignRow } from '@/components/campaign/CampaignRow';
import { HostOnly } from '@/components/campaign/coop/HostOnly';
import { Badge, Button, Notice } from '@/components/ui';
import {
  captiveValue,
  isContractOver,
} from '@/lib/campaign/prisoners/captives';
import { ransomCaptives } from '@/stores/campaign/prisonerActions';
import { useCampaignRosterStore } from '@/stores/campaign/useCampaignRosterStore';
/**
 * The company's own people in enemy hands: who holds them, what the enemy asks
 * and how they come home. Renders nothing when there are none.
 */
import { formatCBills } from '@/types/campaign/Money';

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
    <CampaignPanel
      title="Captured by the Enemy"
      className="mb-4"
      data-testid="captured-people-card"
      note="Winning the contract brings them home. Until it ends the enemy may ask a ransom at the start of a month; afterwards you can buy them back at any time."
    >
      <div className="space-y-2">
        <HostOnly to="pay a ransom" />
        {offer && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-text-theme-secondary text-sm">
              The enemy asks {formatCBills(offer.amount)} for{' '}
              {offer.pilotIds.length} of {captives.length}. The offer lapses at
              the start of next month.
            </p>
            <HostOnly>
              <Button onClick={() => run(ransomCaptives())}>Pay Ransom</Button>
            </HostOnly>
          </div>
        )}
        <Notice>{refusal}</Notice>
        <ul className="space-y-2">
          {captives.map((captive) => {
            const { pilotId, faction, capturedOn } = captive;
            const name =
              pilots.find((one) => one.pilotId === pilotId)?.pilotName ??
              'Unknown';
            return (
              <CampaignRow
                key={pilotId}
                title={name}
                facts={
                  <>
                    <span>Held by: {faction}</span>
                    <CampaignFact icon="calendar" word="Captured">
                      {capturedOn}
                    </CampaignFact>
                  </>
                }
                actions={
                  <>
                    {offer?.pilotIds.includes(pilotId) && (
                      <Badge variant="amber">Ransom Asked</Badge>
                    )}
                    {isContractOver(campaign, captive) && (
                      <HostOnly>
                        <Button
                          aria-label={`Buy Back ${name}`}
                          onClick={() => run(ransomCaptives(pilotId))}
                        >
                          Buy Back for{' '}
                          {formatCBills(captiveValue([pilotId], pilots))}
                        </Button>
                      </HostOnly>
                    )}
                  </>
                }
              />
            );
          })}
        </ul>
      </div>
    </CampaignPanel>
  );
}
