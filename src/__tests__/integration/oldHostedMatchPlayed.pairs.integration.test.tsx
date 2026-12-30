import {
  playToTheEnd,
  setUpPlayedMatches,
} from './oldHostedMatchPlayed.test-helpers';

setUpPlayedMatches();

it.each([
  [1280, 900],
  [390, 844],
])(
  'plays the pairs match from event 98 to the end at %ix%i',
  (width, height) => playToTheEnd('pairs', 98, width, height),
  // The dice are random, and a full 12-turn match needs about 230 s in CI.
  360_000,
);
