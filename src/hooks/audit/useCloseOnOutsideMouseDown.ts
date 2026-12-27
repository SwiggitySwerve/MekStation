import { useEffect, type RefObject } from 'react';

/**
 * While `isOpen`, close on a mouse press outside both the menu and its button.
 */
export function useCloseOnOutsideMouseDown(
  isOpen: boolean,
  setIsOpen: (isOpen: boolean) => void,
  dropdownRef: RefObject<HTMLElement | null>,
  buttonRef: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node) &&
        buttonRef.current &&
        !buttonRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen, setIsOpen, dropdownRef, buttonRef]);
}
