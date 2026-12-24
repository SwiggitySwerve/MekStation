import React from 'react';

import { iconGlyphs } from './iconGlyphs';
import { SvgIcon, type SvgIconProps } from './SvgIcon';

export type AppIconName = keyof typeof iconGlyphs;

export interface AppIconProps extends Omit<
  SvgIconProps,
  'children' | 'viewBox' | 'fill' | 'stroke'
> {
  name: AppIconName;
}

/** Use a named symbol for recurring actions so its meaning and drawing stay consistent. */
export function AppIcon({ name, ...props }: AppIconProps): React.ReactElement {
  return (
    <SvgIcon {...props} data-icon-name={name}>
      {iconGlyphs[name]}
    </SvgIcon>
  );
}
