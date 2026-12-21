# UX audit and flows

## Problems found in the previous UI

| # | Problem | Why it confuses |
|---|---------|-----------------|
| 1 | Tabs "Reader" and "Read" side by side | Two near-identical words for different things. |
| 2 | Saving is a small inline name field among 4 other buttons | Reading a card does not lead to keeping it; easy to lose the read. |
| 3 | No duplicate check | Reading the same card twice silently creates two entries (or a name clash error). |
| 4 | "Open dump file" lives in Read *and* Write | Files are not cards on the reader; two entry points for one job. |
| 5 | "View" on a saved card jumps to the Read tab | Looks like the card on the reader was read; user loses their place. |
| 6 | Write always writes every data block | No way to choose sectors/blocks. |
| 7 | Write does not show what will change on the target | User cannot tell what they are about to overwrite. |
| 8 | Confirmation by a switch + button | Unusual pattern; standard is a confirm dialog naming the target. |
| 9 | Card can be swapped between review and write | Could overwrite the wrong card. |
| 10 | Single-block hex editor inside the Write tab | Expert tool mixed into the main flow. |
| 11 | Raw PC/SC errors ("Card was reset (0x80100068)") | Not actionable. |
| 12 | Compare dumps hidden in the Read sidebar | Comparing is about saved cards, not the reader. |

## New structure (5 tabs)

**Read** · **Write** · **Saved cards** · **Key files** · **Tools**

The live reader (type, UID, BCC, ATR, recent activity) sits at the top of Read, and a compact
version sits in Write as "Target card". The header status pill is always visible.

## Flow: Read → Save

| State | What the user sees |
|-------|--------------------|
| Server down | "Can't reach the local server" + how to start it; reconnects by itself |
| No reader | "Plug in the ACR122U" |
| No card | "Place a card on the reader"; detects it by itself |
| Card present | Type, UID, ATR; primary **Read card**; key files shown as a one-line summary |
| Reading | Inline progress "Finding keys · sector 5/16"; button disabled |
| Card lifted mid-read | "The card was removed while reading. Put it back and read again." |
| Read done | **Save dialog opens**: summary (sectors read, keys found), name field prefilled |
| Same UID already saved | Dialog offers **Update "<name>"** or **Save as new** |
| Some sectors locked | Dialog warns: locked sectors are saved as unknown; add keys to read them |
| User picks "Not now" | Result stays on screen with an "Unsaved" chip and a **Save…** button |
| Saved | Success note with **Write to another card** and **Open in Saved cards** |
| Auto-read on | Reading starts when a new card is placed; the save dialog follows |

## Flow: Write

1. **Source**: pick a saved card (or "Last read, not saved"). Importing files happens in Saved cards.
2. **What to write**: sector/block picker. Default: every data block present in the source.
   Block 0 and sector trailers are shown locked with the reason. Blocks missing from the
   source (locked when read) are shown disabled.
3. **Target card**: live status. Notes if it is the same card the data came from.
4. **Check target**: reads the selected blocks from the target and shows
   *will change / already identical / can't access*. Only changed blocks are written.
5. **Confirm dialog** names the card UID and the block count. The server refuses if the UID on
   the reader no longer matches the one that was checked.
6. **Result**: verified count, list of failures with reasons, **Read this card** shortcut.

## Flow: Saved cards

List (name, type, UID, date, completeness) → **Open** shows the card inside this tab with Back.
Actions: Write to a card, Export .mct, Rename, Delete (confirm dialog). Toolbar: **Import .mct**
(asks for a name), **Compare** (pick two cards, see differing blocks).

## Tools

Block editor (advanced single-block read/write), BCC, value blocks, access conditions.
