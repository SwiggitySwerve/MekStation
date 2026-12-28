import {
  playToTheEnd,
  setUpPlayedMatches,
} from './oldHostedMatchPlayed.test-helpers';

setUpPlayedMatches();

it.each([[390, 844]])(
  'plays the team match from event 98 to the end at %ix%i',
  (width, height) => playToTheEnd('team', 98, width, height),
  180_000,
);
