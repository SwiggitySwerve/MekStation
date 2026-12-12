'use strict';

// Probe the same writer and fingerprint used for measured rows. A tonnage
// change can legitimately fail on a frame with read-only installations.
function checkLawControl(item, reopenedState, reopenLaws) {
  const control = reopenLaws(item, {
    ...reopenedState,
    year: reopenedState.year + 1,
  });
  for (const law of ['saveDrift', 'viewDrift']) {
    if (
      !control[law].some((d) => d.path === 'year' && d.change === 'changed')
    ) {
      throw new Error(
        `Law positive control: ${law} missed the changed introduction year`,
      );
    }
  }
}

module.exports = { checkLawControl };
