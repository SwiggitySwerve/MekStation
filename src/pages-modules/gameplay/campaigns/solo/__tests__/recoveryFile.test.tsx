import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { downloadTextFile } from '@/utils/downloadTextFile';

import { parseRecoveryFile, saveRecoveryFile } from '../recoveryFile';
import { SoloOperationsScreen } from '../SoloOperationsScreen';

jest.mock('@/utils/downloadTextFile', () => ({ downloadTextFile: jest.fn() }));
jest.mock('@/components/gameplay/soloBattle/SoloBattleBoard', () => ({
  SoloBattleBoard: () => null,
}));

const download = downloadTextFile as jest.MockedFunction<
  typeof downloadTextFile
>;
const signIn = 'c'.repeat(64);
const refusal = { error: 'Not the owner.', code: 'OWNER_REQUIRED' };
const respond = (data: unknown, status = 200) => ({
  ok: status === 200,
  json: async () => data,
  status,
});
const request = jest.fn();
const initialFetch = globalThis.fetch;
beforeEach(() => {
  globalThis.fetch = request.mockReset();
  download.mockReset();
});
afterEach(() => {
  globalThis.fetch = initialFetch;
});

async function savedFile(campaignId = 'green', name = 'Green: "Company"/2') {
  request.mockResolvedValueOnce(respond({ campaignId, signIn }));
  await saveRecoveryFile(campaignId, name);
  return download.mock.calls.at(-1)![0];
}

it('saves a file that reads back, with a name every system accepts and a warning in it', async () => {
  const file = await savedFile();
  expect(file.filename).toBe('Green- -Company-2-recovery.json');
  expect(JSON.parse(file.content).note).toMatch(/keep it private/i);
  expect(parseRecoveryFile(file.content)).toMatchObject({
    campaignId: 'green',
    campaignName: 'Green: "Company"/2',
    signIn,
  });
  expect((await savedFile('green', '???')).filename).toBe(
    'campaign-recovery.json',
  );
});

it.each(['', 'not json', 'null', '{"format":"other","version":1}'])(
  'does not take %j for a recovery file',
  (text) => {
    expect(parseRecoveryFile(text)).toBeUndefined();
  },
);

async function refusedScreen() {
  request.mockResolvedValueOnce(respond(refusal, 403));
  render(<SoloOperationsScreen campaignId="green" onOpen={jest.fn()} />);
  await screen.findByRole('button', { name: 'Open Recovery File' });
  request.mockClear();
}
const choose = (content: string) =>
  userEvent.upload(
    screen.getByTestId('recovery-file-input'),
    new File([content], 'recovery.json', { type: 'application/json' }),
  );

it('signs in with the file on the refused screen, then loads the campaign again', async () => {
  const { content } = await savedFile();
  await refusedScreen();
  request
    .mockResolvedValueOnce(respond({ campaignId: 'green' }))
    .mockResolvedValueOnce(respond({ error: 'The desk was read.' }, 500));
  await choose(content);
  expect(await screen.findByText('The desk was read.')).toBeInTheDocument();
  expect(JSON.parse(request.mock.calls[0][1].body)).toEqual({
    kind: 'SignIn',
    signIn,
  });
  expect(request.mock.calls[1][1].method).toBe('GET');
  // Another failure is no reason to ask for the file.
  expect(
    screen.queryByRole('button', { name: 'Open Recovery File' }),
  ).toBeNull();
});

it('explains a file of another campaign and a wrong kind of file without asking the server', async () => {
  const other = await savedFile('blue', 'Blue Company');
  await refusedScreen();
  await choose(other.content);
  expect(
    await screen.findByText(/for another campaign, "Blue Company"/),
  ).toBeInTheDocument();
  await choose('{}');
  expect(
    await screen.findByText('This is not a recovery file.'),
  ).toBeInTheDocument();
  expect(request).not.toHaveBeenCalled();
});

it('explains a file the server refuses, and stays usable', async () => {
  const { content } = await savedFile();
  await refusedScreen();
  request.mockResolvedValueOnce(respond(refusal, 403));
  await choose(content);
  expect(
    await screen.findByText(/does not open the campaign on this computer/),
  ).toBeInTheDocument();
  await act(async () => undefined);
  expect(
    screen.getByRole('button', { name: 'Open Recovery File' }),
  ).toBeEnabled();
});
