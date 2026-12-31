# Hardware checklist for the SRA manager

For the 19-inch cabinet: first Team Encoder with Genesis games only, then the Pegasus kit 1.3. Made 2026-12-25. Nothing below has been tried on a real cabinet yet.

**Order:** Team Encoder comes first because it changes the least. Then comes the kit's setup. After that, the tests most likely to fail come first.
The order is a judgement, based on what was changed last and what a computer could not test.

**How to use it**
- Tick a box only when you saw the expected result. Otherwise write what you saw, and take a photo.
- Test one part at a time: write, test on the cabinet, then add the next part. Then a failure has one likely cause.
- "PC" means Claude can also check it over USB debugging while you test.
- Stop and ask if a test marked **STOP** fails.

---

## T. Team Encoder first: Genesis only

This is the smallest change to the cabinet, so it comes first. It also tests the way back while there is little to undo.
Team Encoder's version number is lower than the kit's, so the kit can be installed over it later.

| | Do this | You should see |
|---|---|---|
| [ ] T.1 | Copy the cabinet backup to a second drive. Leave USB debugging on. | The copy opens on that drive. |
| [ ] T.2 | Put Team Encoder's **19-inch** package on its own FAT32 stick (4 GB or more). Do not use the manager yet. | `SonicUpdate.state` and `SonicCab` are at the top of the stick, not in a folder. |
| [ ] T.3 | Install it on the cabinet. Answer YES, and leave the power on while the screen is dark. **STOP** (PC) | After about 40 seconds the new menu shows more games than the four built-in ones. |
| [ ] T.4 | Start one of its Genesis games, then leave it. **STOP** | It plays, and you are back in the menu. |
| [ ] T.5 | Take the stick out and restart. (PC) | The four built-in games. Claude checks if the changed menu is still installed. |
| [ ] T.6 | Choose the stick in the manager and click **Check this stick**. | Team Encoder's 19-inch menu is recognised, with nothing missing. |
| [ ] T.7 | Add 2 Genesis games of your own, with logos. Write. | Both are in the cabinet's menu with the right logo, and play. The older games still work. |
| [ ] T.8 | Turn on **Homebrew games**, write, and open Pad Tester. Press blue, orange, red, as both players. | B, C, A for both. If Pad Tester is not in the menu, write that down: this menu may not read .bin files. |
| [ ] T.9 | Look at the control picture of a game whose buttons you know. | The picture matches what the buttons do. |
| [ ] T.10 | Drag the games into another order, and write. | The cabinet has the same order. |
| [ ] T.11 | Test the way back: take the stick out, and remove both updates (the menu and the Sega emulator) over USB with Claude. **STOP** (PC) | The factory menu is back, with factory versions 202605072 (menu) and 2026050702 (emulator). |
| [ ] T.12 | Put the Team Encoder stick back in and install it again. | It installs again. Now the cabinet is ready for the kit. |

---

## 0. Pegasus kit: get a known good start

This installs over Team Encoder, which also tests the upgrade path. Use another stick.

| | Do this | You should see |
|---|---|---|
| [ ] 0.2 | Use a spare stick, formatted **FAT32**. Put only kit 1.3 on it, plus one Genesis game of your own. Do not use the manager yet. | Windows shows FAT32 in the stick's Properties. |
| [ ] 0.3 | Install the kit on the cabinet, over Team Encoder. Press nothing until it is done. **STOP** (PC) | "All set!" |
| [ ] 0.4 | Start the Genesis game from the kit's own menu, then leave it (hold 1P + 2P for 3 seconds; with the new buttons it quits at once). **STOP** | It plays, and you are back in the menu. |
| [ ] 0.5 | Put the stick in the computer. In the manager, choose it and click **Check this stick**. | Pegasus is recognised, with no missing files. |

If 0.3 or 0.4 fails, the problem is the kit, the stick or the cabinet, not the manager.

---

## 1. Most likely to fail

### 1A. The manager's menu look on the real Pegasus
*Why: it was only tested with a newer version of the display software (Qt 6) and a stand-in for Pegasus. The cabinet's Pegasus uses Qt 5.15, on a slower machine with little memory.*

| | Do this | You should see |
|---|---|---|
| [x] 1.1 | Choose one theme pack, with no animations, music or video. Write. Start the cabinet. **STOP** (PC) | The menu appears with your colours. Not black, not an error text. |
| [ ] 1.2 | Move through every page of games and change system. | Nothing is cut off, and the highlight moves without delay. |
| [x] 1.3 | Add the side panel. | Text and picture fit, and change with the game. |
| [x] 1.4 | Add one animation, then a heavy one (Fire frame). (PC) | Still smooth. If it stutters, note which one. |
| [ ] 1.5 | Click **Put the default look back**, and write. | The kit's own look returns. |

If 1.1 fails, do 1.5 first, then go on with 1B. The games do not need the look.

### 1B. Buttons and control pictures
*Why: the order was corrected on 2026-12-25 from a button test and the emulators' source code. It was never checked in a running game.*

Before the first test, turn on **Homebrew games** in step 2 and write. It adds Pad Tester, which shows each Genesis button you press.

| | Do this | You should see |
|---|---|---|
| [x] 1.6 | Pad Tester, player 1: press blue, orange, red. | A, B, C |
| [x] 1.7 | Pad Tester, player 2: press blue, orange, red. Then the stick and 2P Start. | A, B, C, the directions and Start |
| [x] 1.8 | An SNES game with a control picture. | Blue Y, orange B, red A, as the picture says (the user, 2026-12-31: "yes, buttons match the picture") |
| [ ] 1.9 | A GBA and a Game Boy game. | Orange B, red A |
| [x] 1.10 | An NES game. | Blue Select, orange B, red A (the user, 2026-12-31: "yes, all three match") |
| [x] 1.11 | A FinalBurn Neo game with 3 buttons. | Blue button 3, orange button 1, red button 2 (the user, 2026-12-31, asked to try Metal Slug: "yes, all three match") |
| [x] 1.12 | A MAME 2003-Plus game with 2 or 3 buttons. | The same order as 1.11 (the user, 2026-12-31, asked to try Sunset Riders: "yes, both match the picture and 2p add player in game") |
| [ ] 1.13 | A MAME 2010 game. | Orange button 2, red button 1. Button 3 is **known not to work**. |
| [x] 1.14 | A two-player arcade game: add a credit and start with player 2. | Player 2 can join. **Expected problem:** 2P is the coin and also player 2's start, so the first press may only add a credit. Press it again. |

### 1C. Arcade games start in the right emulator
*Why: a zip can pass the manager's check and still fail, because the kit's emulator may be another version than the manager's list.*

| | Do this | You should see |
|---|---|---|
| [ ] 1.15 | Pick 3 games for FinalBurn Neo, 3 for MAME 2003-Plus and 2 for MAME 2010. Start each. | All 8 play. Write down any that go back to the menu. |
| [x] 1.16 | A Neo Geo game, with `neogeo.zip` added. | It plays. |
| [x] 1.17 | A clone that needs its parent zip. | It plays, and the parent is not a separate game in the menu. |
| [ ] 1.18 | In **Emulators** under the Arcade tab, move one game to another emulator, and write. | It is in the menu once, and plays. |
| [x] 1.19 | A game with a CHD disk, if you have one. | It plays. Slow is possible. |

### 1D. Things the cabinet must remember by itself
*Why: nobody knows yet if Pegasus keeps this when the power goes off.*

| | Do this | You should see |
|---|---|---|
| [x] 1.20 | Turn on **Recently played**. Play 3 games. Switch the cabinet off and on. | The same 3 games are listed. |
| [ ] 1.21 | Turn on **Star games on the cabinet**. Press blue, then orange, on a game. | One of them adds a star. Write down which: ________ |
| [ ] 1.22 | With stars on, try "back" and "change system". | Both still work with some button. The star may have taken one over. |
| [x] 1.23 | Switch off and on. | The star is still there. |

---

## 2. May fail

### 2A. Menus and order

| | Do this | You should see |
|---|---|---|
| [ ] 2.1 | Put games of 3 systems in **Favorites**, and start each from there. | Each starts the right game in the right emulator. |
| [ ] 2.2 | Make an own menu with **+ New menu**. | It is there, and its games start. |
| [ ] 2.3 | Drag games and systems into another order, and write. | The cabinet has the same order and pages. |
| [ ] 2.4 | Look at the logos on 2 pages. | Right game, readable, none missing that the manager showed. |
| [ ] 2.5 | Open **Sonic Arcade** from the menu and start a built-in game. | It plays, and you can come back. |

### 2B. Sound and video

| | Do this | You should see |
|---|---|---|
| [ ] 2.6 | Add one song and button sounds. | Both play, not too loud. The music stops in a game and returns after it. |
| [ ] 2.7 | Add an intro video. | It plays once at the start, with sound. Any button skips it. It does not play after a game. |
| [x] 2.8 | Turn on attract mode and wait. | It shows games, and stops when you press a button. |

### 2C. Saves and removing games

| | Do this | You should see |
|---|---|---|
| [ ] 2.9 | Save inside a game. Leave it, switch off and on, and play again. | The save is there. |
| [ ] 2.10 | In the manager, click **Back up**. | A zip with that game's save. |
| [ ] 2.11 | On the **spare stick**, delete that save, use **Restore from a backup**, and play. | The save is back. |
| [ ] 2.12 | **Remove from USB** for one game that has a save, and write. | The game is gone from the menu, its save is still on the stick, and the other games work. |

---

## 3. Less likely to fail

| | Do this | You should see |
|---|---|---|
| [ ] 3.1 | One game each for 32X, Master System and Atari 2600. | Each plays. |
| [ ] 3.2 | A console game that was in a 7z file. | It plays. |
| [ ] 3.3 | Homebrew: Slop Storm and Star Trawler. | They play, and the buttons match their pictures. |
| [ ] 3.4 | Change one label in the controls editor, and write. | The new label is on the cabinet. |
| [ ] 3.5 | Write again without changing anything. | Nothing is copied twice, and the cabinet still works. |
| [ ] 3.6 | Fill the stick with 100 or more games. | The menu still opens in a reasonable time. Write it down: ____ seconds |

## 4. Mishaps, on the spare stick only

| | Do this | You should see |
|---|---|---|
| [ ] 4.1 | Pull the stick out while the manager is writing. | The page says what was finished. |
| [ ] 4.2 | Put it back, choose it, and write again. | It finishes, and every game starts on the cabinet. |
| [ ] 4.3 | Write more than fits. | The page warns you. The games already there still work. |

## 5. sonic.exposed

Only after parts 0 to 2, on its own stick. It removes Pegasus, so copy your saves to the computer first.

| | Do this | You should see |
|---|---|---|
| [ ] 5.1 | Add 2 Genesis games and one game of another system, change the order, and write. | Right games, order, logos and control pictures. |
| [ ] 5.2 | Compare blue, orange and red with a control picture. | They match. |

Not possible with this cabinet: anything for the 17-inch.

---

## When is it good enough?

| Level | Needs |
|---|---|
| **Safe for Genesis games with Team Encoder** | All of T |
| **Safe to use yourself with Pegasus** | T.1 and T.11, all of 0, plus 1.6 to 1.12, 1.15, 2.9 and 2.12 |
| **Ready to tell others "tried on a 19-inch cabinet"** | All of T, 0, 1 and 2, with the known problems written in the README |
| **Release without "beta"** | Also 3 and 4, and someone else has tried it on another cabinet |

Known problems that do not count as a failure: 1.13 (MAME 2010 button 3) and 1.14 (no coin for player 2).

## Results

Date: ________ Manager version: ________ Team Encoder: ________ Kit: 1.3

| Test | What happened | Photo |
|---|---|---|
| | | |

### Tested over USB on 2026-12-31 (19-inch, menu file version 17, by Claude)

| Test | What happened |
|---|---|
| 1.1, 1.3, 1.4 | Good. Menu, side panel and all 16 animations work. ESCHER, Lament, D12 and Matrix are choppy; the user finds the first three acceptable. |
| 1.2 | All 9 systems open, about 0.1 second each. Not every page was looked at. |
| 1.14 | Good: 2P gives credits in Ms. Pac-Man, and two presses start a game for two. The user then joined with player 2 during a game: "P2 adds second player in game". |
| 1.15 | All 25 FinalBurn Neo and 5 MAME 2003-Plus games start. Mushihime-Sama: 60 of 60 pictures a second in the level, but it stutters each minute at the automatic snapshot (143 MB); a two-line settings file turns that off. It is on the stick; not tried in play yet. No MAME 2010 game is on the stick. |
| 1.16, 1.19 | Good: 12 Neo Geo games, and Ikaruga with its disk file. |
| 1.17 | Good. The clones play. Their parents showed up in an extra MAME menu until `Mame.dat` was renamed (see below). |
| 1.20, 1.23 | Good: Recent and the stars go back over 10 times switching on. |
| 2.1 | All 15 favorites point to a file that is there. Not started from that menu. |
| 2.4 | Every game in the lists has a logo and a box picture. No control picture: all 10 games for 32X, 3 for SNES. |
| 2.8 | Good. Starts after 2 minutes, any button ends it, no slowdown. |
| 3.1 | All 10 games for 32X start. No Master System or Atari game is on the stick. |
| 3.3 | Both start. The buttons were not compared. |
| New: NAOMI | Giga Wing 2 and Ikaruga run at full speed from the new folder with the faster settings (tried on the cabinet's own memory, not from the menu). |

**Problems found**

| Problem | State |
|---|---|
| Game stats: "Last played" stood outside of its box, over the game's name. | Fixed in menu file version 18; on the cabinet and checked there |
| After a game that cannot start: no music, no animations, no settings menu, and one play too many. | Fixed in version 18; on the cabinet and checked there |
| An extra MAME menu with 3 entries that cannot start. Cause: Skraper's file `ROMs/mame/Mame.dat`. | Renamed to `Mame.dat.off` on the stick, and the menu is gone. The manager does not prevent it yet, so running Skraper on the stick can bring it back |
| Sunset Riders: "if only 1P wants to add credits it also adds P2". In its I/O check: "P2 blue is coin1 P2 orange is coin2 and shoot and P2 Red is jump". Two causes: 2P is the coin and player 2's start on one button, and MAME 2003-Plus also reads player 2's buttons as a keyboard. | Fixed; on the stick since 2026-12-31, player 1's blue too (the user: "Yes, it works") |
| "alot of arcade games are in test mode after a certain amount of time goto a diagnostic menu". Seen on the cabinet: the snapshot key (F2), pressed each minute, is MAME's service switch (Smash T.V., Sunset Riders). FinalBurn Neo also opens a test menu when Start is held. | Both fixed; on the stick since 2026-12-31 and checked there |
| Sonic The Hedgehog and Sonic The Hedgehog 3, "Sonic Classic Collection" versions: black screen. The files are the problem. | Open: needs other files |

**New tests, for what was added after this list was made**

| | Do this | You should see |
|---|---|---|
| [ ] N.1 | Add a NAOMI game with the manager, write, and start it from the NAOMI menu. | It plays at full speed. |
| [ ] N.2 | Choose an effect and a border on the cabinet. Then change the look in the manager and write. | **Expected problem:** the choices made on the cabinet are replaced by the manager's. |
| [x] N.3 | With menu music on, start a game that cannot start. | After about 8 seconds the music is back. (The user, 2026-12-31: "yes music plays") |

**Still open:** 1.2 (every page), 1.5, 1.9 (no game on the stick), 1.13 (no game on the stick), 1.15 (only MAME 2010 is left), 1.18, 1.21, 1.22, 2.1 to 2.7, 2.9 to 2.12, 3.1 (Master System and Atari), 3.2, 3.3 (buttons), 3.4 to 3.6, all of 4, 5 and T, N.1, N.2. Part 0 was never ticked, but the kit is installed and runs.
