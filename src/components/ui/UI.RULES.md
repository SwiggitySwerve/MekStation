# Shared parts of the UI

One part per job, in this folder. A screen composes parts; it does not draw its own dialog, field, table, spinner, empty state, notice or icon. Import from `@/components/ui`. Correct parts do not make a good screen yet: [UI score](UI-SCORE.md) has the button roles, the order of a page and how a screen is judged.

| Job                                                  | Part                                                            | Example                                                                                                                                 |
| ---------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Icon                                                 | `AppIcon` ([rules](AppIcon.RULES.md))                           | `<AppIcon name="trash" />`                                                                                                              |
| Button with words                                    | `Button`                                                        | `<Button variant="primary" isLoading={saving}>Save</Button>`                                                                            |
| Link that stands among buttons                       | `buttonClasses`                                                 | `<Link href="/units" className={buttonClasses('primary')}>`                                                                             |
| Button that is only an icon                          | `IconButton`                                                    | `<IconButton icon="edit" label="Edit Name" onClick={edit} />`                                                                           |
| Rare actions of a row or card                        | `ActionMenu`                                                    | `<ActionMenu label="More Actions for Atlas" items={actions} />`                                                                         |
| Dialog                                               | `Dialog`                                                        | `<Dialog isOpen={open} onClose={close} title="Save Unit" footer={buttons}>`                                                             |
| Question before a loss                               | `ConfirmDialog`                                                 | `<ConfirmDialog isOpen={asking} title="Delete Pilot?" confirmLabel="Delete Pilot" ...>`                                                 |
| Text, number                                         | `Input`, `Textarea`                                             | `<Input label="Name" error={problem} />`                                                                                                |
| Number with a unit                                   | `Input` with `suffix`                                           | `<Input label="Tonnage" type="number" suffix="t" />`                                                                                    |
| Number changed in steps                              | `Stepper`                                                       | `<Stepper label="Walk MP" value={4} min={1} max={8} onChange={setWalk} />`                                                              |
| One of a list                                        | `Select`                                                        | `<Select label="Era" options={eras} />`                                                                                                 |
| Search box                                           | `SearchField`                                                   | `<SearchField label="Search units" value={text} onChange={setText} />`                                                                  |
| Yes or no in a form or list                          | `Checkbox`                                                      | `<Checkbox label="Fog of War" checked={fog} onChange={setFog} />`                                                                       |
| Setting that works at once                           | `Switch`                                                        | `<Switch label="Compact Mode" checked={on} onChange={setOn} />`                                                                         |
| Views of one thing                                   | `Tabs`, `TabPanel`                                              | `<Tabs idBase="pilot" label="Pilot" tabs={tabs} active={tab} onChange={setTab} />`                                                      |
| Pages or sections that a phone folds into one button | `SectionPicker`                                                 | `<SectionPicker label="Forces" position={3} total={18}>{(list) => <div {...list.props} className={list.className}>...}</SectionPicker>` |
| List, table or grid                                  | `ViewModeToggle`                                                | `<ViewModeToggle mode={mode} onChange={setMode} />`                                                                                     |
| Rows and columns                                     | `DataTable`, with `blocks` for figures a phone has no width for | `<DataTable label="Units" columns={columns} rows={units} rowKey={(u) => u.id} />`                                                       |
| Nothing here yet                                     | `EmptyState`                                                    | `<EmptyState title="No Pilots" action={<Button>Add Pilot</Button>} />`                                                                  |
| Still loading                                        | `LoadingState`, `LoadingCards`                                  | `<LoadingState message="Loading units..." />`                                                                                           |
| Error, warning, information, success in the page     | `Notice`                                                        | `<Notice tone="warning" title="Over Weight">Remove 2 tons.</Notice>`                                                                    |
| Page that cannot be shown                            | `PageError`                                                     | `<PageError message="Unit not found" backLink="/units" />`                                                                              |
| State, category or tech base of a thing              | `Badge`, `TechBaseBadge`, `WeightClassBadge`                    | `<Badge variant="red" size="sm">Destroyed</Badge>`                                                                                      |
| One number with its name                             | `StatCard`                                                      | `<StatCard label="Units" value={12} />`                                                                                                 |
| Several named values                                 | `StatList`, `StatRow`                                           | `<StatRow label="Walk" value={4} />`                                                                                                    |
| Titled box                                           | `CardSection` in a `Card`                                       | `<CardSection asCard title="Movement">`                                                                                                 |
| Steps of a wizard                                    | `StepIndicator`                                                 | `<StepIndicator steps={['Type', 'Review']} current={0} />`                                                                              |
| Line that opens                                      | `Disclosure`                                                    | `<Disclosure title="Raw Data">`                                                                                                         |

`ModalOverlay` is the frame under `Dialog`: focus trap, Escape, focus return. Use it directly only for a dialog with its own layout, such as a full-screen editor.

`Link` gets `prefetch={false}`: a page loads when someone points at or touches its link. Without it Next.js loads every page whose link is in view, which doubled the memory of a small page.

## Buttons

The meaning decides the look, not the wish to be seen.

| Role      | `variant`        | Use                                                                | Look                 |
| --------- | ---------------- | ------------------------------------------------------------------ | -------------------- |
| Primary   | `primary`        | The next step. One on a screen (a dialog counts as its own screen) | Filled accent        |
| Secondary | `secondary`      | Everything else that does something                                | Outline, normal text |
| Quiet     | `ghost`          | Back, Cancel, Leave                                                | Text only            |
| Danger    | `danger`         | Loses something: delete, remove, forfeit. Opens a question         | Red text and outline |
| Confirm   | `danger-confirm` | The answer to that question, inside the question only              | Filled red           |

- One size: 32 px high with a mouse, 44 px for touch and on a phone-sized screen; one radius, one text size. `size` has no effect. `IconButton` and compact fields follow the same rule (`controlSize.ts`).
- 8 px between buttons (`gap-2`).
- Off: a filled button keeps its fill, dimmed; the others get a faint outline and dimmed text. The reason stands beside the button, not only in a tooltip.
- A label never looks like a button. A state is a `Badge` or plain text, a button is what it does.

## Rules

- Same meaning, same icon, same word, same colour everywhere. A state that several screens show has one component that maps it to a `Badge` (`PilotStatusBadge`).
- An error is a `Notice`, never an `EmptyState`: "nothing found" and "could not load" are different. A field's own error goes into its `error`.
- `ActionMenu` opens below, above or beside its button. Mark what it must never cover, such as a bar with the next step, with `data-menu-avoid`.
- `ConfirmDialog` only for what cannot be undone. The button says what it does, never "OK".
- Compact: 13 px rows of about 28 px with a mouse, at least 36 px for touch (`pointer-coarse:`).
- Labels in Title Case, sentences in sentence case. Strong colours stay; colour is never the only sign.
- Every control has a name and a visible focus ring, and works with the keyboard.
- A part that needs more than two or three options to serve everyone is two parts.
- A button without classes of its own gets its look from `button` in `globals.css`, in the base layer. Any utility wins over it, so `!` is not needed.
