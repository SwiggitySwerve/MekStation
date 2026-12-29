# UI score

How to judge a screen of MekStation. Using the [shared parts](UI.RULES.md) is not enough: a page of correct parts can still have no order. Score every screen you change, at 1440 px with a mouse and at 390 px with touch, in every state it has (empty, loading, error, long, each role).

## First, say what the screen is for

One sentence before any change: who opens it, what they want, and the one next step. Every element serves that sentence, is a rare action in a menu, or goes.

## Battle screens

- The map comes first. At least 70% stays clear on phones, counting open controls and their full touch areas. The only exception is the tabbed unit record opened for reading. It may cover units and move costs until closed. Exclude just that window and its contents while it holds no order. Count everything else, including team lists, contact inspectors, Game Master tools, C3 orders, the firing wheel, shot review and results. Check that Close stays put across tabs and restores the selection, planned move and camera.
- Use icons without words on buttons, including menu buttons. Give each a tooltip and an accessible name. For an unclear icon, name the other meaning a player could mistake it for. A missing visible word alone is no deduction.
- Keep hints and prompts off the map until needed. Open small, translucent, condensed windows on request. Show the result in the round bar without a large title.
- Keep the weapons wheel on the right, with every visible row whole. Game Master corrections use one button on a row to open a small bubble with minus and plus.
- Mark down unclear meanings, clipping, misalignment, wordiness, incorrect colours and inconsistent controls.

## The rules a screen must keep

**Buttons.** The meaning decides the look, never the place:

| Role      | Look                        | For                                                                   |
| --------- | --------------------------- | --------------------------------------------------------------------- |
| Primary   | filled yellow               | the next step; one per screen or dialog                               |
| Secondary | outline, normal text colour | other useful actions                                                  |
| Quiet     | text only                   | Back, Cancel, Leave                                                   |
| Danger    | red text or outline         | loses something; filled red only on the confirming button of a dialog |

- 32 px high with a mouse, 44 px for touch and on a phone-sized screen; one radius, one text size, 8 px apart, the primary last on the right.
- An enabled button never looks like a disabled one. A disabled button stands beside its reason, and the reason names what is missing.
- Three buttons side by side at most; rare actions go into a menu.
- A label never looks like a button. A control that switches shows its own state, without a second label beside it.

**Order.** Every page starts the same way: Back link, title, one line about it, then the next step. The title is a name, never an id. What people need most is largest. What belongs together stands together under one label, and nothing stands loose between two boxes. A full-screen map is the exception: the map comes first, its title is for screen readers or is the round and phase in the map's own controls, and the way back is in the controls. The customizer with a unit open is the other: the unit's name in the header tab is the title.

**Same thing, same look.** Two of a kind (two seats, two forces) have the same shape, height and order of actions, also when one is empty.

**Who acts next.** A screen that waits says for whom or for what: "Waiting for Dana to launch."

**Words.** Nothing is said twice; the same state on two seats or rows is not a double. No id, no internal word (`initiative_order_set`). An empty place says what goes there.

**Colour.** Each colour means one thing. The strong colour coding of slots, armor, sides and results stays; muting it is a fault. Red is for loss and danger, so it is never the loudest thing on a calm page.

## Half one: measured

```sh
npm run qc:ui-score -- http://127.0.0.1:3796 <out folder> /multiplayer /gameplay/encounters
```

It writes a picture and a list of faults for each page and width. For a page that needs steps first, call `scorePage(page, out, name)` from `scripts/qc/ui-score/score-pages.ts` in your own script. Every fault is fixed, or explained in one line by a rule of the game or of this page. An unexplained fault holds its aspect at 6 at most.

## Half two: judged

Three reviewers who did not build the screen, each with another eye: **a new player** (what is this, what do I do next), **a designer** (order, grouping, type, colour) and **an experienced player on a phone** (speed, reach, density). They get the pictures and this page, not the code, not each other's scores and not the target. They score each screen on each aspect from 1 to 10, name the element behind every deduction and say what would fix it. In a second round each starts from their own scores and moves one only for a change they can name.

| Aspect                          | 3                                                             | 6                                              | 9                                                  |
| ------------------------------- | ------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------- |
| **Purpose and next step**       | the loudest thing is not what you came for                    | you find it after reading                      | clear in two seconds                               |
| **Grouping and order**          | loose texts, boxes in boxes, pairs of different shape         | groups exist, some things sit in the wrong one | every group has a name and answers one question    |
| **Buttons and states**          | roles mixed, enabled looks disabled, labels look like buttons | roles right, some odd ones                     | the look alone tells role and state                |
| **Words**                       | ids, doubles, internal words                                  | right but wordy                                | short, exact, once; an error says what to do       |
| **Type and alignment**          | many sizes, ragged edges                                      | one scale, some edges off                      | edges and numbers line up everywhere               |
| **Colour**                      | colour without meaning, or meaning without colour             | mostly one meaning each                        | a glance at the colour is enough; words confirm it |
| **Same as the rest of the app** | looks like another product                                    | same parts, other habits                       | you know it from the other pages                   |
| **Phone and access**            | cut off, too small, sideways scroll                           | works, much scrolling                          | as quick as on the desk                            |

Example of a 3 for purpose, buttons and words: the multiplayer lobby of 23 December 2026 (#3866). "Leave" and "Forfeit" were filled red and the loudest things on the page, "Set AI" looked disabled, "Preview" stood there twice, "Host controls" was a label that looked like a button, the title was a match id, and the room code to send was among the smallest texts.

**A screen passes** when the median of the three is 9 or more in every aspect and no measured fault is open. Show the table of scores with the change since the last round. A change that hides a fact, a state or a colour to raise a score is a loss, not a gain.
