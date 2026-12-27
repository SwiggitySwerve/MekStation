import { render } from '@testing-library/react';
import React from 'react';

/** Wrap a token in an <svg> element so jsdom renders it correctly. */
export function renderInSvg(ui: React.ReactElement) {
  return render(<svg>{ui}</svg>);
}
