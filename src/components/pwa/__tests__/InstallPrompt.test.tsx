import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { InstallPrompt } from '../InstallPrompt';

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => store[key] || null,
    setItem: (key: string, value: string) => {
      store[key] = value.toString();
    },
    removeItem: (key: string) => {
      delete store[key];
    },
    clear: () => {
      store = {};
    },
  };
})();

// Mock matchMedia
Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
  writable: true,
});

Object.defineProperty(window, 'matchMedia', {
  value: jest.fn(() => ({
    matches: false,
    media: '',
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
  writable: true,
});

describe('InstallPrompt', () => {
  beforeEach(() => {
    // Clear localStorage before each test
    localStorage.clear();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('Component Rendering', () => {
    it('should not display prompt when not triggered', () => {
      const { container } = render(<InstallPrompt />);
      // Prompt should not be visible without beforeinstallprompt event
      expect(container.querySelector('.fixed')).not.toBeInTheDocument();
    });

    it('shows the offered prompt until it is dismissed, then stays hidden', () => {
      jest.useFakeTimers();
      const offer = () =>
        act(() => {
          window.dispatchEvent(new Event('beforeinstallprompt'));
          // The prompt waits three seconds before it appears.
          jest.advanceTimersByTime(3000);
        });
      const first = render(<InstallPrompt className="custom-class" />);
      offer();
      expect(first.container.querySelector('.fixed')).toHaveClass(
        'custom-class',
      );

      fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
      expect(first.container.querySelector('.fixed')).toBeNull();
      first.unmount();

      const second = render(<InstallPrompt />);
      offer();
      expect(second.container.querySelector('.fixed')).toBeNull();

      jest.advanceTimersByTime(7 * 24 * 60 * 60 * 1000);
      const later = render(<InstallPrompt />);
      offer();
      expect(later.container.querySelector('.fixed')).not.toBeNull();
    });
  });
});
