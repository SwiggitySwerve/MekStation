import React from 'react';

import type { IconSize } from './SvgIcon';

import { AppIcon, type AppIconName } from './AppIcon';

interface IconButtonProps extends Omit<
  React.ComponentPropsWithRef<'button'>,
  'children' | 'aria-label' | 'title'
> {
  icon: AppIconName;
  /** What the button does; read out and shown as a tooltip. */
  label: string;
  iconSize?: IconSize;
  /** For a button that stays on or off. */
  pressed?: boolean;
}

/** A button that is only an icon: 36 px with a mouse, 44 px for touch. */
export function IconButton({
  icon,
  label,
  iconSize = 'control',
  pressed,
  className = '',
  type = 'button',
  ...props
}: IconButtonProps): React.ReactElement {
  // `!p-0`: the global button rule is outside the layers and would win.
  return (
    <button
      {...props}
      type={type}
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={`focus-visible:ring-accent inline-flex h-9 w-9 shrink-0 items-center justify-center rounded !p-0 transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed pointer-coarse:h-11 pointer-coarse:w-11 ${
        pressed
          ? 'bg-accent/20 text-accent'
          : 'text-text-theme-secondary hover:bg-surface-raised hover:text-text-theme-primary'
      } ${className}`}
    >
      <AppIcon name={icon} size={iconSize} />
    </button>
  );
}
