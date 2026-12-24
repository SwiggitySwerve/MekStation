import React from 'react';

import { LogSign } from '@/components/ui/Log';

import { openingSign } from './battleLog/BattleLogWords';

const heat = openingSign('Heat');

/** The battle log's icon for heat, in place of the word. */
export function HeatSign(): React.ReactElement {
  return (
    <span title="Heat">
      {heat && (
        <LogSign icon={heat.icon} word={heat.word} className={heat.className} />
      )}
    </span>
  );
}
