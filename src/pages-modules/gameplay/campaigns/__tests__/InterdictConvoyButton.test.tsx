import { fireEvent, render, screen, waitFor } from '@testing-library/react';

import type { IContract } from '@/types/campaign/Mission';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';

import { InterdictConvoyButton } from '../InterdictConvoyButton';

const mockForces = jest.fn();
const mockOrder = jest.fn();
jest.mock('@/lib/campaign/contracts/convoyInterdiction', () => ({
  interdictionForces: (...args: unknown[]) => mockForces(...args),
}));
jest.mock('@/stores/campaign/contractBattleActions', () => ({
  orderConvoyInterdiction: (...args: unknown[]) => mockOrder(...args),
}));

const contract = { id: 'c1' } as IContract;

function show(forces: readonly string[], coopSession?: object) {
  mockForces.mockReturnValue(forces.map((forceId) => ({ forceId })));
  useCampaignStore().setState({
    campaign: { ...buildPopulatedCampaign(), coopSession } as never,
  });
  return render(<InterdictConvoyButton contract={contract} />);
}

it('says what it takes, and sends the chosen force', async () => {
  mockOrder.mockResolvedValue({ applied: true });
  show(['f1', 'f2']);
  fireEvent.click(screen.getByRole('button', { name: 'Interdict a Convoy' }));
  expect(
    screen.getByText('Destroy 3 of 4 trucks before they escape.'),
  ).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText('Force'), { target: { value: 'f2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Order Interdiction' }));
  await waitFor(() => expect(mockOrder).toHaveBeenCalledWith('c1', 'f2'));
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
});

it('keeps the dialog open with the reason of a refusal', async () => {
  mockOrder.mockResolvedValue({ applied: false, reason: 'Not now.' });
  show(['f1']);
  fireEvent.click(screen.getByRole('button', { name: 'Interdict a Convoy' }));
  fireEvent.click(screen.getByRole('button', { name: 'Order Interdiction' }));
  expect(await screen.findByText('Not now.')).toBeInTheDocument();
});

it('is not shown without a force to send, nor to a co-op guest', () => {
  expect(show([]).container).toBeEmptyDOMElement();
  expect(show(['f1'], { mode: 'guest' }).container).toBeEmptyDOMElement();
});
