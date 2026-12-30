import type { KeyboardEvent } from 'react';

/** Move the selection within one radio group without steering the map. */
export function battleRadioKey(
  event: KeyboardEvent,
  index: number,
  count: number,
  choose: (index: number) => void,
): void {
  if (event.altKey || event.metaKey || event.ctrlKey) return;
  let next: number;
  switch (event.key) {
    case 'ArrowLeft':
    case 'ArrowUp':
      next = (index + count - 1) % count;
      break;
    case 'ArrowRight':
    case 'ArrowDown':
      next = (index + 1) % count;
      break;
    case 'Home':
      next = 0;
      break;
    case 'End':
      next = count - 1;
      break;
    default:
      return;
  }
  event.stopPropagation();
  event.preventDefault();
  choose(next);
}
