import { useState, useEffect } from 'react';

import { BREAKPOINTS as LAYOUT_BREAKPOINTS } from '@/constants/layout';

/**
 * Screen size breakpoints (in pixels)
 * @see packages/engine/src/constants/layout.ts
 */
const BREAKPOINTS = {
  /** Mobile: < 768px */
  mobile: LAYOUT_BREAKPOINTS.MD,
} as const;

/**
 * Debounce delay for resize listener (in milliseconds)
 */
const RESIZE_DEBOUNCE_MS = 150;

/**
 * Device type detection result
 */
export interface DeviceType {
  /** Device is mobile-sized (< 768px) */
  isMobile: boolean;
  /** Current viewport width */
  viewportWidth: number;
}

/** Device type of the current window. */
function computeDeviceType(): DeviceType {
  const width = window.innerWidth;

  return {
    isMobile: width < BREAKPOINTS.mobile,
    viewportWidth: width,
  };
}

/**
 * Hook to detect device type for adaptive UI rendering.
 *
 * Detects:
 * - Screen size breakpoints (mobile) with resize listener
 *
 * Includes debounced resize listener to update on viewport changes.
 * Returns safe defaults during SSR (all false, width 0).
 */
export function useDeviceType(): DeviceType {
  const [deviceType, setDeviceType] = useState<DeviceType>({
    isMobile: false,
    viewportWidth: 0,
  });

  useEffect(() => {
    // Initial computation
    setDeviceType(computeDeviceType());

    // Debounced resize handler
    let timeoutId: ReturnType<typeof setTimeout>;
    const handleResize = () => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(() => {
        setDeviceType(computeDeviceType());
      }, RESIZE_DEBOUNCE_MS);
    };

    window.addEventListener('resize', handleResize);

    return () => {
      window.removeEventListener('resize', handleResize);
      clearTimeout(timeoutId);
    };
  }, []);

  return deviceType;
}
