/** What a player reads when a battle could not be started. */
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
  ).toEqual({ message: NO_ANSWER, variant: 'error' });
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
