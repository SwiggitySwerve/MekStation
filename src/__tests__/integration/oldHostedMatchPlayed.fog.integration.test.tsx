import {
  playToTheEnd,
  setUpPlayedMatches,
} from './oldHostedMatchPlayed.test-helpers';

setUpPlayedMatches();

it.each([[1280, 900]])(
  'plays the fog match from event 441 to the end at %ix%i',
  (width, height) => playToTheEnd('fog', 441, width, height),
  180_000,
);
