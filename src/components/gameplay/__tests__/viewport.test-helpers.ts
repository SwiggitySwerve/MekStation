import { act } from '@testing-library/react';

/** Set the window's dimensions without announcing a resize. */
export function size(width: number, height: number): void {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    writable: true,
    value: width,
  });
  Object.defineProperty(window, 'innerHeight', {
    configurable: true,
    writable: true,
    value: height,
  });
}

/** Resize the window and wait out the viewport hook's debounce. */
export async function resizeTo(width: number, height: number): Promise<void> {
  await act(async () => {
    size(width, height);
    window.dispatchEvent(new Event('resize'));
    await new Promise((resolve) => setTimeout(resolve, 200));
  });
}
