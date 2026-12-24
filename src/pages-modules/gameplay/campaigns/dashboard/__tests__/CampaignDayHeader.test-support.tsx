import React from 'react';

import { useDayAdvanceInFlight } from '@/lib/campaign/hooks/useDayAdvanceInFlight';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import { useCampaignDayReports } from '../CampaignDashboardPage.hooks';
import { CampaignHeaderContent } from '../CampaignDashboardPage.sections';

/** The page header with the store and the warning question wired as on the page. */
export function DayHeader(): React.ReactElement {
  const store = useCampaignStore();
  const isAdvancing = useDayAdvanceInFlight();
  const days = useCampaignDayReports({
    dayReportNotificationsEnabled: false,
    onAdvanceDay: () => store.getState().advanceDay(),
    onAdvanceDays: (count) => store.getState().advanceDays(count),
  });
  return (
    <>
      <CampaignHeaderContent
        currentDate={
          store.getState().campaign?.currentDate ?? new Date('3025-01-01')
        }
        onAdvanceDay={days.handleAdvanceDay}
        onAdvanceWeek={days.handleAdvanceWeek}
        onAdvanceMonth={days.handleAdvanceMonth}
        isAdvancing={isAdvancing}
      />
      {days.dayWarningDialog}
    </>
  );
}
