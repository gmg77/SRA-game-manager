# SonicRetroARCH

**A game manager for RetroArch on the Arcade1Up Sonic cabinets.** Choose your USB stick, pick games you own, and it copies them with logos, control pictures and menu lists.

**No games, ROMs or BIOS files are included**, apart from three small homebrew games. Free for non-commercial use.

![Menu look: the Favorites menu with the Logarithmic theme pack and the side panel](docs/images/menu-look.jpg)

## Quick start

You need a Windows, Mac or Linux computer with Chrome or Edge, a FAT32 USB stick (more than 4 GB; under 32 GB is best), and your own game files.

1. Download `SonicRetroARCH-….zip` from the newest [release](https://github.com/gmg77/SRA-game-manager/releases) and unzip it.
2. **Windows:** start `Start SonicRetroARCH.bat`. Nothing has to be installed.
   **Mac and Linux:** install [Python 3](https://www.python.org/downloads/), then start `Start Arcade Manager.command` (Mac) or `start.sh` (Linux) in the `manager` folder.
3. The page opens at `http://localhost:8795`. Follow its six steps. The first start needs internet for the lists of arcade games.

## The six steps

### 1. Choose the USB stick

The page shows what is on it. For a blank stick, choose a SoftMod to see how to install it. The manager doesn't install cabinet software for you.

![Step 1: a blank stick, with the three SoftMods to choose from](docs/images/choose-usb.jpg)

### 2. Add your games

Add folders, or drag folders and single games onto the button. Your own files are only read. **Homebrew games** adds the three that come with the manager.

![Step 2: a folder with arcade and console games](docs/images/add-folders.jpg)

### 3. Pick games

Only games that fit the cabinet are shown: up to 3 buttons and 2 players. **Top 25** is a good start. Some arcade games, such as Neo Geo ones, also need a BIOS file; the list tells you.

**NAOMI games** run in Flycast and get their own NAOMI menu. Keep a game's disk file (`.chd`) in a folder named after the game, beside its zip, and add `naomi.zip`. The list warns about games that use more than 3 buttons or may be slow. NAOMI games are heavy for the cabinet, and only a few have been tried.

![Step 3: the list of games that fit the cabinet, best rated first](docs/images/pick-games.jpg)

### 4. Arrange the menu

Drag systems and games into order, and add missing logos. With RetroArch and Pegasus you can also star **Favorites**, make menus of your own, and remove games from the stick.

![Step 4: the menu pages with game logos](docs/images/arrange-menu.jpg)

### 5. Choose the menu look

Optional, for RetroArch with Pegasus. Pick a theme pack, your own picture or **Random look**, and see it in the preview. You can also add a side panel, animations, music and sounds, an intro video, and more. **Put the default look back** undoes it all.

With the side panel on, **Make pictures** looks up a screenshot, the box and the logo of each game online and puts them together in one picture. Games that have a picture keep it.

### 6. Write to USB

Choose your cabinet's size and click **Write to USB**. Then click **Check this stick** in step 1, eject the stick and plug it into the cabinet.

![Step 6: what will be written](docs/images/write-usb.jpg)

## Buttons in a game

| Press | To |
|---|---|
| **2P** | Add a coin (arcade games); it also lets player 2 join |
| **Coin** on the control picture | Add a coin only, in arcade games that leave a button free |
| **1P** | Start |
| **1P + red** | Open RetroArch menu |
| **Hold 1P + 2P** for 3 seconds | Quit |

Step 6 can keep the kit's own buttons instead. Arcade games start fresh each time; console games go on where you left them.

Arcade, NES and Genesis games get a control picture, and so do SNES and GBA games whose buttons are known. It shows when you choose a game:

![A control picture that shows what each button does](docs/images/control-picture.jpg)

*The screenshots use a simulated USB stick and empty stand-in files, not games.*

## Credits

- **[Team Encoder](https://team-encoder.com/)** made the original Sonic cabinet mod, [Mystery Meets Sonic](https://team-encoder.com/sonic), and the menu app that everything here starts from. The control screens follow their design.
- **[craftedbycindydo](https://github.com/craftedbycindydo/sonic-cabinet-kit)** made the kit that brings RetroArch and Pegasus to the cabinet.
- **Jstro2019** inspired **Menu look**.
- Game info comes from the [LaunchBox Games Database](https://gamesdb.launchbox-app.com/).

Please support their work. This project is unofficial and not affiliated with or endorsed by them, Arcade1Up, SEGA, RetroArch or Pegasus, so please don't send them bug reports about it. [All credits](LICENSE.md#credits-and-sources)

## Disclaimer

- **No ROMs.** This project doesn't contain, host or sell commercial games or BIOS files. Use only games you have the right to use.
- **Add online** in step 2 connects to outside collections that this project doesn't run or control. You are responsible for what you choose there.
- **At your own risk.** Changing a cabinet's software can make it stop working and may affect your warranty. There is no warranty of any kind.
- Sonic the Hedgehog and Genesis are trademarks of SEGA. Other names, logos and artwork belong to their owners.

## License

Free for **non-commercial use only**, under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). Don't sell it, or sticks or cabinets made with it. Other people's work keeps its own terms: see [LICENSE.md](LICENSE.md).
