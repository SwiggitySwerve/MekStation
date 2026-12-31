/** Set to `on` in the browser's local storage to keep timing records. */
export const TIMING_SWITCH = 'mekstation-timings';

/** Loads the recorder only where somebody switched it on. */
export function startTimingsIfOn(): void {
  try {
    if (window.localStorage.getItem(TIMING_SWITCH) !== 'on') return;
  } catch {
    // Without readable storage nobody can have switched it on.
    return;
  }
  void import('./actionRecorder').then(({ startRecorder }) => startRecorder());
}
