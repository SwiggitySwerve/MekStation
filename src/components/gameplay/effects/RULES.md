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

Opening a battle plays nothing that was already in its log. The map keeps
[the record of drawn events](pastEvents.ts), and tokens, wrecks and effects
that mount later read it instead of trusting their own first render. An empty
log is still loading: the first log with events is the past. In a replay the
event at the cursor stays new, so opening in the middle plays that event.
What arrives later plays. A dropped connection takes the board of an online
match away; `NetworkedGameSurface` keeps the record meanwhile, so the new
board plays the events missed and nothing older. A reloaded page plays nothing.

A match with hidden information ends with its full record, which gives every
event another id and holds what a side was not told. `retold` in
[pastEvents.ts](pastEvents.ts) finds the drawn events in it by time, type and
content. They keep the id they were drawn under, so a shot in the air flies on
and ends once. Everything before the last of them is past, hidden or not; what
follows plays. Moving tokens and the screen reader's announcements read the
same answer.

Lasting marks come from the whole log and show at once.

An attack is drawn only while it plays. When one of its ends drops out of sight
it is over, also if the end comes back before its time is up.
