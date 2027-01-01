import React, { useRef, useState } from 'react';

import type { IPageStatusAction } from '@/components/common/PageStatusLink';

import { whileOpen } from '@/stores/campaign/campaignVisit';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';

import type { SaveNowButton } from './CampaignSaveBar';

/**
 * Save Now as one button in two places: the save bar, and for a host the app
 * header while it covers the bar. Both send the same save.
 */
export function useSaveNow({
  hostNeedsSave,
  inHostHeader,
  savingLabel,
}: {
  hostNeedsSave: boolean;
  inHostHeader: boolean;
  savingLabel: string | undefined;
}): {
  button: Pick<
    React.ComponentProps<typeof SaveNowButton>,
    'ref' | 'saving' | 'inHeader' | 'onSave'
  >;
  headerAction?: IPageStatusAction;
} {
  const saving = savingLabel !== undefined;
  const saveCampaign = useCampaignPersistenceStore((s) => s.saveCampaign);
  // A save can wait for a load or a trade before the state reads Saving. Until
  // it ends, a press in the same visit without a new edit would only repeat it.
  const pressed = useRef<{ editSeq: number; isOpen: () => boolean }>(undefined);
  const onSave = () => {
    const { editSeq } = useCampaignPersistenceStore.getState();
    if (pressed.current?.editSeq === editSeq && pressed.current.isOpen())
      return;
    const press = { editSeq, isOpen: whileOpen() };
    pressed.current = press;
    void saveCampaign().finally(() => {
      if (pressed.current === press) pressed.current = undefined;
    });
  };
  const ref = useRef<HTMLButtonElement>(null);
  const [covered, setCovered] = useState(false);
  // Only while the button is the host's next step: a conflict or a failed save
  // needs its reason read first, so the header keeps the link to it.
  const headerAction: IPageStatusAction | undefined = inHostHeader
    ? {
        due: hostNeedsSave || saving,
        busy: saving,
        label: savingLabel ?? 'Save Now',
        onPress: onSave,
        inPage: ref,
        onCovered: setCovered,
      }
    : undefined;
  const inHeader = covered && !!headerAction?.due;
  return { button: { ref, saving, inHeader, onSave }, headerAction };
}
