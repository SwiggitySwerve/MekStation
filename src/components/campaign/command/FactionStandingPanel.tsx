/**
 * The company's standing with each faction it has met: regard, level, what the
 * level changes about that faction's contract offers, and the last changes.
 */
import Link from 'next/link';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { CampaignPanel } from '@/components/campaign/CampaignPanel';
import { factionName } from '@/components/campaign/factionName';
import { buttonClasses, EmptyState } from '@/components/ui';
import { standingChangesHousingCost } from '@/lib/campaign/factionStanding/housingStanding';
import { getBarracksCostMultiplier } from '@/lib/campaign/factionStanding/standingEffects';
import {
  getContractNegotiationModifier,
  getContractPayMultiplier,
  getUnitMarketStandingModifier,
} from '@/lib/campaign/markets/marketStandingIntegration';
import {
  STANDING_LEVEL_NAMES,
  type IFactionStanding,
} from '@/types/campaign/factionStanding/IFactionStanding';

/** How many of a faction's latest changes are listed. */
const SHOWN_CHANGES = 5;

const signed = (value: number, digits = 1) =>
  `${value > 0 ? '+' : ''}${value.toFixed(digits)}`;

/** Green above zero, red below, plain at zero. */
function tone(value: number): string {
  if (value === 0) return 'text-text-theme-secondary';
  return value > 0 ? 'text-emerald-400' : 'text-red-400';
}

/** A bar from the middle (no regard either way) toward -60 or +60. */
function RegardBar({ regard }: { regard: number }): React.ReactElement {
  const width = `${(Math.min(60, Math.abs(regard)) / 60) * 50}%`;
  return (
    <div
      className="bg-surface-deep relative h-2 w-full overflow-hidden rounded"
      aria-hidden="true"
    >
      <span className="bg-border-theme absolute inset-y-0 left-1/2 w-px" />
      <span
        className={`absolute inset-y-0 ${
          regard < 0 ? 'right-1/2 bg-red-500' : 'left-1/2 bg-emerald-500'
        }`}
        style={{ width }}
      />
    </div>
  );
}

function effectLines(
  campaign: ICampaign,
  { factionId, level }: IFactionStanding,
) {
  const pay = Math.round(
    (getContractPayMultiplier(campaign, factionId) - 1) * 100,
  );
  const rolls = getContractNegotiationModifier(campaign, factionId);
  // No pay line when standing does not change contract pay.
  const payLine =
    campaign.options.standingChangesContractPay === false
      ? []
      : [
          {
            value: pay,
            text: pay
              ? `Contract base pay ${signed(pay, 0)}%`
              : 'Normal contract pay',
          },
        ];
  const offers = getUnitMarketStandingModifier(campaign, factionId);
  // MekHQ never raises the bill, whatever the regard.
  const housing = standingChangesHousingCost(campaign)
    ? Math.round((1 - getBarracksCostMultiplier(level)) * 100)
    : 0;
  return [
    ...payLine,
    ...(offers
      ? [
          {
            value: offers,
            text: `Units on offer ${signed(offers, 0)} on its rolls`,
          },
        ]
      : []),
    ...(housing > 0
      ? [
          {
            value: housing,
            text: `Food and housing ${housing}% cheaper on its planets`,
          },
        ]
      : []),
    {
      value: rolls,
      text: rolls
        ? `Negotiation ${signed(rolls, 0)} on its contract clause rolls`
        : 'Normal negotiation',
    },
  ];
}

function FactionCard({
  campaign,
  standing,
}: {
  campaign: ICampaign;
  standing: IFactionStanding;
}): React.ReactElement {
  const { factionId, regard, level, history } = standing;
  const recent = history.slice(-SHOWN_CHANGES).reverse();
  return (
    <CampaignPanel
      title={factionName(factionId)}
      data-testid={`faction-standing-${factionId}`}
      actions={
        <span className={`font-semibold ${tone(regard)}`}>
          {STANDING_LEVEL_NAMES[level]} ({signed(regard)})
        </span>
      }
    >
      <RegardBar regard={regard} />
      <ul className="mt-3 space-y-1 text-sm">
        {effectLines(campaign, standing).map(({ text, value }) => (
          <li key={text} className={tone(value)}>
            {text}
          </li>
        ))}
      </ul>
      {recent.length > 0 && (
        <>
          <h3 className="text-text-theme-secondary mt-4 mb-2 text-xs font-semibold tracking-wider uppercase">
            Recent Changes
          </h3>
          <ul className="space-y-1 text-sm">
            {recent.map((change, index) => (
              <li
                key={index}
                className="text-text-theme-secondary flex flex-wrap gap-x-2"
              >
                {/* A saved date comes back as text. */}
                <span>{new Date(change.date).toISOString().slice(0, 10)}</span>
                <span className={tone(change.delta)}>
                  {signed(change.delta)}
                </span>
                <span className="break-words">{change.reason}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </CampaignPanel>
  );
}

export function FactionStandingPanel({
  campaign,
}: {
  campaign: ICampaign;
}): React.ReactElement {
  if (!campaign.options.trackFactionStanding) {
    return (
      <EmptyState
        title="Faction Standing Is Off"
        message="Turn it on to see how each faction regards your company."
        action={
          <Link
            prefetch={false}
            href={`/gameplay/campaigns/${campaign.id}/options`}
            className={buttonClasses('primary')}
          >
            Options
          </Link>
        }
        data-testid="command-empty"
      />
    );
  }

  const standings = Object.values(campaign.factionStandings ?? {}).sort(
    (a, b) => b.regard - a.regard || a.factionId.localeCompare(b.factionId),
  );
  if (standings.length === 0) {
    return (
      <EmptyState
        title="No Faction Standing Yet"
        message="Standing changes when a contract ends."
        action={
          <Link
            prefetch={false}
            href={`/gameplay/campaigns/${campaign.id}/missions`}
            className={buttonClasses('primary')}
          >
            Go to Missions
          </Link>
        }
        data-testid="command-empty"
      />
    );
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {standings.map((standing) => (
        <FactionCard
          key={standing.factionId}
          campaign={campaign}
          standing={standing}
        />
      ))}
    </div>
  );
}
