/** A campaign's options saved to a file and loaded into another campaign. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import { CampaignPresetFileControls } from '@/components/campaign/command/CampaignPresetFileControls';
import { applyPreset } from '@/lib/campaign/presetService';
import { changeCampaignOption } from '@/stores/campaign/campaignOptionActions';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore as campaignStore,
} from '@/stores/campaign/useCampaignStore';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { downloadTextFile } from '@/utils/downloadTextFile';

jest.mock('@/utils/downloadTextFile', () => ({ downloadTextFile: jest.fn() }));

const options = () => campaignStore().getState().campaign!.options;

function load(content: string): void {
  fireEvent.change(screen.getByTestId('preset-file-input'), {
    target: { files: [new File([content], 'preset.json')] },
  });
}

beforeEach(() => {
  window.localStorage.clear();
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
  campaignStore().getState().createCampaign('Preset', CampaignType.MERCENARY);
});

afterEach(() => {
  useCampaignPersistenceStore.getState().reset();
  resetCampaignStore();
});

it('loads back what it saved', async () => {
  changeCampaignOption('healingRateMultiplier', 2);
  changeCampaignOption('useLoanSystem', false);
  render(<CampaignPresetFileControls />);
  fireEvent.click(screen.getByRole('button', { name: 'Save Preset To File' }));
  const [[saved]] = jest.mocked(downloadTextFile).mock.calls;
  changeCampaignOption('healingRateMultiplier', 1);
  changeCampaignOption('useLoanSystem', true);

  load(saved.content);

  expect(await screen.findByRole('status')).toHaveTextContent('Preset loaded.');
  expect(options().healingRateMultiplier).toBe(2);
  expect(options().useLoanSystem).toBe(false);
});

it.each(Object.values(CampaignPreset))(
  'accepts a saved %s preset',
  async (preset) => {
    render(<CampaignPresetFileControls />);

    load(JSON.stringify(applyPreset(preset, CampaignType.MERCENARY)));

    expect(await screen.findByRole('status')).toHaveTextContent(
      'Preset loaded.',
    );
  },
);

it.each([
  ['is not JSON', 'not json'],
  ['is a list', '[1]'],
  ['has no campaign options', '{"name":"Atlas"}'],
  ['has one bad value', '{"useLoanSystem":false,"healingRateMultiplier":-4}'],
])('changes nothing when the file %s', async (_why, content) => {
  render(<CampaignPresetFileControls />);
  const before = options();

  load(content);

  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent(/\.$/),
  );
  expect(options()).toBe(before);
});

it('takes no part limits from a file saved before they counted', async () => {
  const saved = applyPreset(CampaignPreset.FULL, CampaignType.MERCENARY);
  const limits = { techLevel: 1, limitByYear: true, allowClanEquipment: false };
  render(<CampaignPresetFileControls />);

  load(JSON.stringify({ ...saved, ...limits, partLimitsCount: undefined }));
  expect(await screen.findByRole('status')).toHaveTextContent('Preset loaded.');
  expect(options()).toMatchObject({
    techLevel: 3,
    limitByYear: false,
    allowClanEquipment: true,
  });

  load(JSON.stringify({ ...saved, ...limits }));
  await waitFor(() => expect(options()).toMatchObject(limits));
});
