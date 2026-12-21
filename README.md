# acr122u-tool

Read and write MIFARE Classic cards with an ACS ACR122U (USB, `072f:2200`) over PC/SC.

## Setup (Ubuntu)
- `pcscd`, `libacsccid1` (ACS driver) and `python3-pyscard` installed.
- Kernel `pn533` modules blacklisted (`/etc/modprobe.d/blacklist-pn533.conf`).
- udev rule giving group `pcscd` access to the reader (`/etc/udev/rules.d/93-acr122u.rules`).

## Usage
```bash
python3 -m acr122u uid
python3 -m acr122u dump                    # tries common default keys per sector
python3 -m acr122u read 4 --key FFFFFFFFFFFF
python3 -m acr122u write 4 00112233445566778899AABBCCDDEEFF          # dry run
python3 -m acr122u write 4 00112233445566778899AABBCCDDEEFF --yes    # writes + verifies
python3 -m acr122u buzzer off
```

## Web UI (HeroUI + React)
```bash
cd web && npm install && npm run build   # once
python3 -m acr122u.server                # http://127.0.0.1:8722
```
Tabs (full flow write-up in `docs/UX-FLOWS.md`):
- **Read**: live card panel; read the whole card (optionally whenever a card is placed), then name and save it.
- **Write**: pick a saved card (or the last unsaved read) → pick blocks → place the target → *Check target card*
  shows what would change → confirm → only changed blocks are written and verified. Sector trailers (keys) are
  never written; the UID (block 0) only if you leave *Also copy the UID* on.
- **Verify**: pick a source card, then place cards one by one. Each is read and compared automatically:
  *identical to the source*, *data matches but UID differs*, or *differs (blocks …)*. Running list, CSV export.
- **Saved cards**: open, edit blocks (saved only on confirm), rename, delete, export/import `.mct` and raw `.bin`,
  compare two cards (stored in `data/cards/`, never committed).
- **Key files**: MCT/Proxmark `.keys` editor, user files in `data/keys/`.
- **Tools**: single-block editor (advanced), format card to factory state (typed confirmation), and
  BCC / value-block / access-bit calculators.
- Shortcuts: `1`-`6` switch sections, `R` reads the card, `Ctrl/Cmd K` opens a command palette.

Write can also copy the **UID (block 0)** onto UID-changeable ("magic" Gen2/CUID) cards; normal cards refuse it.
Gen1a backdoor cards are not supported.

Every destructive action (writing blocks, deleting a card, replacing a key file, clearing the verify list)
asks for confirmation first.
Only *known* keys are tried (no cracking, same as MIFARE Classic Tool). Dev mode: `npm run dev` in `web/`.

Server security: binds to 127.0.0.1, rejects foreign `Host` headers, and every POST needs a per-run token embedded
only in the served page, so other websites cannot drive the reader.

## Safety
- `write` is a dry run unless `--yes`.
- Block 0 (UID + manufacturer data) is written only by Write's opt-in *Also copy the UID* switch, last, and only when
  its BCC is valid; the single-block editor and the CLI never write it.
- Sector trailers (keys + access bits) need `--allow-trailer`; a bad value can permanently lock a sector.

## Tests
`python3 -m pytest` — uses an in-memory fake card, no hardware needed.

## Notes
Uses the ACR122U pseudo-APDUs: `FF CA` (UID), `FF 82` (load key), `FF 86` (authenticate),
`FF B0` (read), `FF D6` (write). `libacsccid.so` was inspected with REA (Ghidra): it is a generic
CCID pass-through with no MIFARE logic; those commands are handled by the reader firmware.

## Responsible use
Only use this on cards you own or are authorized to modify. It tries only keys you supply (no key cracking).

## Credits
Feature set modelled on [MIFARE Classic Tool](https://github.com/ikarus23/MifareClassicTool). UI built with HeroUI.
