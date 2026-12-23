/**
 * The on-screen messages for awards just granted (useAwardNoticeStore).
 */
import React from 'react';

import {
  dismissAwardNotice,
  useAwardNoticeStore,
} from '@/stores/campaign/useAwardNoticeStore';
import { getAwardById } from '@/types/award/AwardCatalog';

import { AwardToastContainer } from './AwardEarnedToast';

export function AwardNotices(): React.ReactElement {
  const notices = useAwardNoticeStore((state) => state.notices);
  const toasts = notices.flatMap(({ id, awardId, personName }) => {
    const award = getAwardById(awardId);
    return award ? [{ id, award, pilotName: personName }] : [];
  });
  return <AwardToastContainer toasts={toasts} onDismiss={dismissAwardNotice} />;
}
