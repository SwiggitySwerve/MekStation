/** Another window of this browser changes the solo campaign open here. */
import { act, renderHook, waitFor } from '@testing-library/react';

import {
  announceCampaignSave,
  onCampaignSavedElsewhere,
} from '@/stores/campaign/campaignSaveAnnouncements';

import { getSoloScreen, sendSoloCommand } from '../soloClient';
import { useSoloOperations } from '../useSoloOperations';

jest.mock('../soloClient', () => ({
  ...jest.requireActual<object>('../soloClient'),
  getSoloScreen: jest.fn(),
  sendSoloCommand: jest.fn(),
}));
jest.mock('@/stores/campaign/campaignSaveAnnouncements', () => ({
  announceCampaignSave: jest.fn(),
  onCampaignSavedElsewhere: jest.fn(),
}));

const desk = (head: number) => ({ desk: { campaignId: 'c1', head } }) as never;
let hear: Parameters<typeof onCampaignSavedElsewhere>[0];

beforeEach(() => {
  jest.mocked(onCampaignSavedElsewhere).mockImplementation((listener) => {
    hear = listener;
    return () => undefined;
  });
  jest.mocked(getSoloScreen).mockReset().mockResolvedValueOnce(desk(1));
});

async function openDesk() {
  const view = renderHook(() =>
    useSoloOperations({ campaignId: 'c1', onOpen: jest.fn() }),
  );
  await waitFor(() => expect(view.result.current.screen).toEqual(desk(1)));
  return view.result;
}

it('shows the changed campaign and never an empty screen', async () => {
  const result = await openDesk();
  jest.mocked(getSoloScreen).mockResolvedValueOnce(desk(2));
  act(() => hear({ campaignId: 'c1' }));
  expect(result.current.screen).toEqual(desk(1));
  await waitFor(() => expect(result.current.screen).toEqual(desk(2)));
});

it('ignores another campaign', async () => {
  await openDesk();
  act(() => hear({ campaignId: 'c2' }));
  expect(getSoloScreen).toHaveBeenCalledTimes(1);
});

it('announces its own accepted command only', async () => {
  const result = await openDesk();
  jest.mocked(sendSoloCommand).mockRejectedValueOnce(new Error('offline'));
  await act(() => result.current.submit({ kind: 'AdvanceDay' } as never));
  expect(announceCampaignSave).not.toHaveBeenCalled();
  jest.mocked(sendSoloCommand).mockResolvedValueOnce(desk(2));
  await act(() => result.current.submit({ kind: 'AdvanceDay' } as never));
  expect(announceCampaignSave).toHaveBeenCalledWith({ campaignId: 'c1' });
});
