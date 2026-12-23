/**
 * The company's standing with each faction it has met: regard, level, what the
 * level changes about that faction's contract offers, and the last changes.
 */
import Link from 'next/link';
import React from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';

import { Card } from '@/components/ui';
import {
  getContractNegotiationModifier,
  getContractPayMultiplier,
} from '@/lib/campaign/markets/marketStandingIntegration';
import {
  STANDING_LEVEL_NAMES,
  type IFactionStanding,
} from '@/types/campaign/factionStanding/IFactionStanding';

import { CommandEmpty } from './CommandStates';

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

function effectLines(campaign: ICampaign, factionId: string) {
  const pay = Math.round(
    (getContractPayMultiplier(campaign, factionId) - 1) * 100,
  );
  const rolls = getContractNegotiationModifier(campaign, factionId);
  return [
    {
      value: pay,
      text: pay
        ? `Contract base pay ${signed(pay, 0)}%`
        : 'Normal contract pay',
    },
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
    <Card className="p-5" data-testid={`faction-standing-${factionId}`}>
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-text-theme-primary text-lg font-semibold">
          {factionId}
        </h3>
        <span className={`font-semibold ${tone(regard)}`}>
          {STANDING_LEVEL_NAMES[level]} ({signed(regard)})
        </span>
      </div>
      <RegardBar regard={regard} />
      <ul className="mt-3 space-y-1 text-sm">
        {effectLines(campaign, factionId).map(({ text, value }) => (
          <li key={text} className={tone(value)}>
            {text}
          </li>
        ))}
      </ul>
      {recent.length > 0 && (
        <>
          <h4 className="text-text-theme-secondary mt-4 mb-2 text-xs font-semibold tracking-wider uppercase">
            Recent Changes
          </h4>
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
    </Card>
  );
}

export function FactionStandingPanel({
  campaign,
}: {
  campaign: ICampaign;
}): React.ReactElement {
  if (!campaign.options.trackFactionStanding) {
    return (
      <Card className="p-5">
        <p className="text-text-theme-secondary text-sm">
          Faction standing is off for this campaign. Turn it on in{' '}
          <Link
            href={`/gameplay/campaigns/${campaign.id}/options`}
            className="text-accent underline"
          >
            Options
          </Link>
          .
        </p>
      </Card>
    );
  }

  const standings = Object.values(campaign.factionStandings ?? {}).sort(
    (a, b) => b.regard - a.regard || a.factionId.localeCompare(b.factionId),
  );
  if (standings.length === 0) {
    return (
      <CommandEmpty
        title="No Faction Standing Yet"
        message="Standing changes when a contract ends."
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
