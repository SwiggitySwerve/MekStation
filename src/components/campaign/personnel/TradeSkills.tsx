/** What a person can do in each of their trades, and the training for the later ones. */
import React, { useState } from 'react';

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { Button, Notice } from '@/components/ui';
import { laterTrades, recordTrade } from '@/lib/campaign/personnel/tradeSkills';
import { trainTradeSkill } from '@/stores/campaign/campaignPersonnelActions';
import { useSpendableXp } from '@/stores/campaign/campaignPilotRecords';

import { combatSkillsLine } from './combatSkills';

const SKILL_LABELS = { gunnery: 'Gunnery', piloting: 'Piloting' };

export function TradeSkills({
  entry,
  pilot,
  options,
  mayTrain,
}: {
  readonly entry: ICampaignRosterEntry;
  readonly pilot: IPilot;
  readonly options: ICampaign['options'];
  readonly mayTrain: boolean;
}): React.ReactElement | null {
  const xp = useSpendableXp(entry);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const later = laterTrades(entry, pilot.skills, {
    ...options,
    traits: entry.traits,
  });
  if (later.length === 0) return null;

  const train = async (skill: string) => {
    setBusy(true);
    setError((await trainTradeSkill(entry.pilotId, skill)).reason);
    setBusy(false);
  };
  const steps = mayTrain ? later.flatMap((one) => one.steps) : [];
  const missing = Math.min(
    ...steps.flatMap(({ cost }) => (cost === undefined ? [] : [cost - xp])),
  );

  return (
    <div className="space-y-3" data-testid="trade-skills">
      <Notice>{error}</Notice>
      <ul className="space-y-3">
        <TradeLine trade={recordTrade(entry)} skills={pilot.skills} />
        {later.map(({ trade, skills, steps: own }) => (
          <TradeLine key={trade} trade={trade} skills={skills}>
            {mayTrain &&
              own.map(({ name, rating, cost }) =>
                cost === undefined ? null : (
                  <Button
                    key={name}
                    disabled={busy || xp < cost}
                    aria-describedby={
                      xp < cost ? 'trade-skills-missing-xp' : undefined
                    }
                    onClick={() => void train(name)}
                  >
                    Train {SKILL_LABELS[rating]} as {trade} ({cost} XP)
                  </Button>
                ),
              )}
          </TradeLine>
        ))}
      </ul>
      {mayTrain && (
        <p
          id="trade-skills-missing-xp"
          className="text-text-theme-secondary text-sm"
        >
          {xp} XP available.
          {missing > 0 && missing < Infinity && ` Need ${missing} more.`}{' '}
          {recordTrade(entry)} is trained on the Progression tab.
        </p>
      )}
    </div>
  );
}

function TradeLine({
  trade,
  skills,
  children,
}: {
  readonly trade: string;
  readonly skills: IPilot['skills'];
  readonly children?: React.ReactNode;
}): React.ReactElement {
  return (
    <li className="space-y-2">
      <p className="flex flex-wrap justify-between gap-x-4">
        <span className="text-text-theme-secondary">{trade}</span>
        <span className="text-text-theme-primary tabular-nums">
          {combatSkillsLine(skills)}
        </span>
      </p>
      {children && <div className="flex flex-wrap gap-2">{children}</div>}
    </li>
  );
}
