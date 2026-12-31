/** What a player reads when a battle could not be started. */
import { EncounterSessionRefused } from '@/services/encounter/EncounterLifecycle';
import { NoAnswerError } from '@/utils/loadJson';

import {
  battleFailureMessage,
  battleFailureToast,
} from '../openCampaignConflict';

const NO_ANSWER =
  'MekStation did not answer. Check the connection and try again.';

it.each([
  ['Chromium', 'Failed to fetch'],
  ['Firefox', 'NetworkError when attempting to fetch resource.'],
  ['Safari', 'Load failed'],
])('says what a lost connection in %s means', (_browser, message) => {
  expect(battleFailureMessage(new TypeError(message), 'fallback')).toBe(
    NO_ANSWER,
  );
  expect(
    battleFailureToast(new TypeError(message), 'fallback', { push: jest.fn() }),
  ).toEqual({ message: NO_ANSWER, variant: 'error', unanswered: true });
});

it('keeps every other reason, and blames no connection for a fault', () => {
  expect(
    battleFailureMessage(new Error('Encounter not found'), 'fallback'),
  ).toBe('Encounter not found');
  expect(
    battleFailureMessage(new TypeError('x is not a function'), 'fallback'),
  ).toBe('x is not a function');
  expect(battleFailureMessage('no error', 'fallback')).toBe('fallback');
});

it.each([
  ['an answer nobody can read', new NoAnswerError('Lost'), 'unanswered'],
  ['a missing encounter', new EncounterSessionRefused('Gone', true), 'gone'],
])('tells %s apart from a refusal', (_what, error, mark) => {
  const router = { push: jest.fn() };
  expect(battleFailureToast(error, 'fallback', router)).toEqual({
    message: error.message,
    variant: 'error',
    [mark]: true,
  });
  expect(
    battleFailureToast(new EncounterSessionRefused('No'), 'fallback', router),
  ).toEqual({ message: 'No', variant: 'error' });
});
