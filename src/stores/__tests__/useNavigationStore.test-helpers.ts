import { renderHook, act } from '@testing-library/react';

import { useMobileSidebarStore } from '../useNavigationStore';

// =============================================================================
// Mobile Sidebar Store Tests
// =============================================================================

describe('useMobileSidebarStore', () => {
  beforeEach(() => {
    // Reset store before each test
    useMobileSidebarStore.setState({ isOpen: false });
  });

  describe('initial state', () => {
    it('should start with sidebar closed', () => {
      expect(useMobileSidebarStore.getInitialState().isOpen).toBe(false);
    });
  });

  describe('open', () => {
    it('should open the mobile sidebar', () => {
      const { result } = renderHook(() => useMobileSidebarStore());

      act(() => {
        result.current.open();
      });

      expect(result.current.isOpen).toBe(true);
    });
  });

  describe('close', () => {
    it('should close the mobile sidebar', () => {
      const { result } = renderHook(() => useMobileSidebarStore());

      act(() => {
        result.current.open();
      });

      expect(result.current.isOpen).toBe(true);

      act(() => {
        result.current.close();
      });

      expect(result.current.isOpen).toBe(false);
    });
  });

  describe('toggle', () => {
    it('should alternate between open and closed', () => {
      const { result } = renderHook(() => useMobileSidebarStore());

      // Start closed
      expect(result.current.isOpen).toBe(false);

      // Toggle 1: closed -> open
      act(() => {
        result.current.toggle();
      });
      expect(result.current.isOpen).toBe(true);

      // Toggle 2: open -> closed
      act(() => {
        result.current.toggle();
      });
      expect(result.current.isOpen).toBe(false);

      // Toggle 3: closed -> open
      act(() => {
        result.current.toggle();
      });
      expect(result.current.isOpen).toBe(true);
    });
  });
});
