/**
 * Stands in for `../gallery/tableSized` in a suite which mocks it with this
 * module: the real sizing, with every call kept.
 */
import type * as TableSized from '../gallery/tableSized';

const real = jest.requireActual<typeof TableSized>('../gallery/tableSized');

/** Every artist piece that was scaled to the table, in its printed size. */
export const mockPrinted: Parameters<typeof TableSized.tableSized>[] = [];

export const tableSized: typeof TableSized.tableSized = (...args) => {
  mockPrinted.push(args);
  return real.tableSized(...args);
};
