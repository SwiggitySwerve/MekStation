import React, { useState } from 'react';

import type { IMapPin, IMapPins } from '../HexMapDisplay/MapPins';
import type { IMapMenuRequest } from '../HexMapDisplay/useMapMenuTrigger';
import type { IMapMenuItem } from './MapMenu';

import { MAP_PIN_NAME_LENGTH } from '../HexMapDisplay/MapPins';
import { BattleAction } from './BattleWindow';
import styles from './MapMenu.module.css';

/** What the menu offers for the player's own pin on its hex. */
export function pinItems(
  pins: IMapPins,
  pin: IMapPin | undefined,
  request: IMapMenuRequest,
  name: () => void,
): readonly IMapMenuItem[] {
  const naming = { id: 'pin', keepOpen: true, run: name };
  if (!pin) return [{ ...naming, label: 'Pin This Hex' }];
  return [
    { ...naming, label: pin.name ? 'Rename Pin' : 'Name Pin' },
    {
      id: 'remove-pin',
      label: 'Remove Pin',
      detail: pin.name,
      run: () => pins.remove(request.hex),
    },
  ];
}

/** Asks for the pin's name in the menu's place; an empty one is fine. */
export function PinForm({
  pin,
  onPlace,
  close,
}: {
  readonly pin: IMapPin | undefined;
  readonly onPlace: (name: string) => void;
  readonly close: () => void;
}): React.ReactElement {
  const [name, setName] = useState(pin?.name ?? '');
  return (
    <form
      className={styles.naming}
      onSubmit={(event) => {
        event.preventDefault();
        onPlace(name);
        close();
      }}
    >
      <label>
        Pin Name (Optional)
        <input
          autoFocus
          type="text"
          autoComplete="off"
          enterKeyHint="done"
          maxLength={MAP_PIN_NAME_LENGTH}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <BattleAction icon="close" label="Cancel" onClick={close} />
      <BattleAction
        type="submit"
        icon="check"
        label={pin ? 'Save Pin' : 'Place Pin'}
        tone="primary"
      />
    </form>
  );
}
