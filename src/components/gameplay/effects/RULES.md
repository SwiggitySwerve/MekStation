# Tactical replay effects

The full and quick replay screens pass the event prefix through the current
sequence, including the event at the cursor. A gap in sequence numbers does
not change which events qualify. The map never consults future movement to
infer an earlier position.

[Visibility](../fogVisibility.ts) records whether the viewer witnessed an
event. Both endpoints must also be visible while an attack is drawn.
Rewinding cannot change an earlier fog decision.

[Effect timing](useEventEffects.ts) tracks the event ID within the map or
unit. Appending events leaves active timers running and completed IDs
remembered. Removing an ID on rewind cancels its pending and active effects.
Stepping forward can then play it again. Changing the map or unit releases
only that component's effects. A hidden token does not by itself move the
cursor. Attack timing, hit-location flashes and debris use this same lifetime.
