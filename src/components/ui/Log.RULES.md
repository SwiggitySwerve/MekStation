# Logs

Every log in the app is built from `LogRow` and `LogHeading` in [`Log.tsx`](Log.tsx): battle, replay, campaign, audit, money, repairs. One row is one action, with its outcome at the right edge.

**Use an icon instead of an English word wherever an icon says the same thing** (owner decision, 23 December 2026).

- Do not write a standard word such as walked, ran, jumped, heat, missed, hit cover, passed, failed, destroyed, rolled, needed, indirect fire or spotted by. Show its icon. Names, numbers, places and short units (`LRM 15`, `9 CT`, `3 MP`) stay text.
- Before adding a sentence to a log, look for an icon in the [icon rules](AppIcon.RULES.md) and in the shot symbols. If a term comes back often and has none, add one named drawing there. One term has one icon everywhere: map, orders, results and logs.
- Without its tooltips a row must still tell what happened. Where the icon alone does not (tired or exhausted, retired or on leave, a bonus or a payment), a short word stands beside it: `shown` in [`campaignLogLine.ts`](../campaign/campaignLogLine.ts). The names on both sides of an icon keep a gap, and commas, full stops and opening brackets between icons go.
- Keep a word only when no icon is clear without it, for example a rare event or a reason. Then use as few words as possible.
- Why a battle ended keeps its words beside the icon. Headings, table columns and the label over a figure stay words: they are not log rows.
- ECM, C3, TAG and Narc are names of equipment: they stay beside their icon.
- The name of a unit, a person or an item never loses a word to an icon. Match a standard word at its fixed place in the message, and test the pattern with a name that contains the word.
- An icon always has its word as a tooltip (`title`) and for screen readers. `KindSign` gives both.
- Draw the icon with `LogSign`. It keeps the word for screen readers and for search, and the row's tooltip gives the full sentence.
- What a record is about (money in or out, repair, hired, killed, contract, victory...) has one icon, colour and word, in the `LOG_KINDS` table of [`LogKind.tsx`](LogKind.tsx). `KindLogRow` draws a row of that kind. An amount of money goes through `LogMoney`, which puts the C-bills sign in place of the word. Which words of a campaign message an icon replaces stands in [`campaignLogLine.ts`](../campaign/campaignLogLine.ts).
- How a unit ended a battle (intact, crippled, ejected, retreated...) in a result list goes through `UnitEndSign`, in the same file.
- The words the battle log replaces are listed once, in [`BattleLogWords.tsx`](../gameplay/battleLog/BattleLogWords.tsx). Dice and target numbers are in [`RollText.tsx`](../gameplay/RollText.tsx).
