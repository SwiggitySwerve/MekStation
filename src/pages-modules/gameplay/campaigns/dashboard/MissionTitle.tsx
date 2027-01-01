import React from 'react';

import { KindSign } from '@/components/ui/LogKind';
import { BATTLE_RESULT_LABEL } from '@/types/gameplay/BattleResult';

import type { CampaignMissionHistoryItem } from './CampaignDashboardPage.types';

/** A mission by its result, its name, and its number where the name lacks it. */
export function MissionTitle({
  mission: { name, missionNumber, result },
}: {
  mission: CampaignMissionHistoryItem;
}): React.ReactElement {
  return (
    <>
      {result === 'pending' ? (
        <KindSign kind="mission" word="" />
      ) : (
        <KindSign kind={result} word={BATTLE_RESULT_LABEL[result]} />
      )}{' '}
      <span>{name}</span>
      {name !== `Mission ${missionNumber}` && (
        <span className="text-text-theme-secondary text-xs font-normal">
          {' '}
          #{missionNumber}
        </span>
      )}
    </>
  );
}
