/**
 * Audit Replay Components
 * Components for replaying game events with VCR-style controls.
 */

// Playback controls (VCR-style buttons)
export { ReplayControls, type ReplayControlsProps } from './ReplayControls';

// Timeline scrubber with event markers
export { ReplayTimeline } from './ReplayTimeline';

// Speed selector dropdown
export { ReplaySpeedSelector } from './ReplaySpeedSelector';

// Keyboard shortcuts handler
export {
  useReplayKeyboardShortcuts,
  KeyboardShortcutsHelp,
} from './ReplayKeyboardHandler';

// Per `add-replay-viewer-from-ndjson` (quick-session delta): drag-and-drop
// loader for swarm-produced `<gameId>.jsonl` event-log files.
export { JsonlFileLoader } from './JsonlFileLoader';
