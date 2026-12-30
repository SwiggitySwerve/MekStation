/**
 * Save Replay writes the battle on screen as the file the replay page opens:
 * opening the saved file gives the same events and the same final state.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';

import type { IGameEvent } from '@/types/gameplay';

import GameReplayPage from '@/pages/gameplay/games/[id]/replay';
import { deriveState } from '@/utils/gameplay/gameState';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: async (id: string) => {
      const data = [
        require('../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json'),
        require('../../../../../public/data/units/battlemechs/2-star-league/standard/Hunchback HBK-4G.json'),
      ].find((unit) => unit.id === id);
      return data ? { ...data, variant: data.model } : null;
    },
  }),
}));

/** The events the page was given, exactly as recorded. */
const mockShown: IGameEvent[] = [];
jest.mock('@/engine/demoBattle', () => {
  const actual = jest.requireActual<typeof import('@/engine/demoBattle')>(
    '@/engine/demoBattle',
  );
  return {
    createDemoRecording: async () => {
      const events = await actual.createDemoRecording();
      mockShown.push(...events);
      return events;
    },
  };
});
jest.mock('@/components/gameplay/HexMapDisplay/HexMapDisplay', () => ({
  HexMapDisplay: ({
    overlayChildren,
  }: {
    overlayChildren?: React.ReactNode;
  }) => <div>{overlayChildren}</div>,
}));
jest.mock('next/router', () => ({
  useRouter: () => ({
    push: jest.fn(),
    query: { id: 'demo' },
    pathname: '/gameplay/games/[id]/replay',
    isReady: true,
  }),
}));

afterEach(cleanup);

/** jsdom's Blob has no `text()`. */
function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.readAsText(blob);
  });
}

it('saves the replay as a file the page opens with the same events', async () => {
  const saved: Blob[] = [];
  const names: string[] = [];
  URL.createObjectURL = jest.fn((blob: Blob) => {
    saved.push(blob);
    return 'blob:replay';
  });
  URL.revokeObjectURL = jest.fn();
  jest
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(function (this: HTMLAnchorElement) {
      names.push(this.download);
    });

  render(<GameReplayPage />);
  fireEvent.click(
    await screen.findByRole(
      'button',
      { name: 'Replay Details' },
      { timeout: 20000 },
    ),
  );
  const saveReplay = (index: number) =>
    act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Save Replay' }));
      return readBlob(saved[index]);
    });
  const text = await saveReplay(0);
  expect(names).toEqual(['demo.jsonl']);

  fireEvent.click(screen.getByTestId('jsonl-loader-clear'));
  await act(async () => {
    fireEvent.change(screen.getByTestId('jsonl-loader-file-input'), {
      target: { files: [new File([text], 'saved.jsonl')] },
    });
  });
  await waitFor(() => expect(screen.getByText('saved.jsonl')).toBeVisible());

  // Saving the opened file again writes the events the opener produced.
  const savedAgain = await saveReplay(1);
  const parse = (contents: string): IGameEvent[] =>
    contents.split('\n').map((line) => JSON.parse(line) as IGameEvent);
  const original = parse(
    mockShown.map((event) => JSON.stringify(event)).join('\n'),
  );
  const reopened = parse(savedAgain);

  expect(parse(text)).toEqual(original);
  expect(reopened).toEqual(original);
  expect(deriveState('demo', reopened)).toEqual(deriveState('demo', original));
}, 60000);
