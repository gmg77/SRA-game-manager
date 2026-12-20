# SonicRetroARCH

**A game manager for RetroArch on the Arcade1Up Sonic cabinets.** Choose your USB stick, pick games you own, and it copies them with their logos, control pictures and menu lists.

**No games, ROMs or BIOS files are included or provided. This is only a manager for files you already have.** Free for non-commercial use.

![Step 3: the list of games that fit the cabinet, best rated first](docs/images/pick-games.jpg)

## Credit where it is due

- **[Team Encoder](https://team-encoder.com/)** made the original Sonic cabinet mod, [Mystery Meets Sonic](https://team-encoder.com/sonic), and the menu app that everything here starts from. The look of this project, such as the control screens, follows their design.
- **[craftedbycindydo](https://github.com/craftedbycindydo/sonic-cabinet-kit)** made the Sonic cabinet kit that brings RetroArch and the Pegasus menu to the cabinet.
  
Please support their work. This project is unofficial: it is not affiliated with or endorsed by Team Encoder, craftedbycindydo, Arcade1Up, SEGA, RetroArch or Pegasus. Please don't send them bug reports about it. [All credits](LICENSE.md#credits-and-sources)

## Quick Start

You need a Windows, Mac or Linux computer with [Python 3](https://www.python.org/downloads/) and Chrome or Edge, a FAT32 USB stick (more than 4 GB; under 32 GB is preferred), and your own game files.

**1. Start the manager.** Download this project (green **Code** button, **Download ZIP**) and unzip it. In the `manager` folder start `Start Arcade Manager.bat` (Windows), `Start Arcade Manager.command` (Mac) or `start.sh` (Linux). It opens at `http://localhost:8795`.

**2. Choose the USB stick.** The page tells you what is on it. If the stick has no cabinet software yet, choose a SoftMod and it shows the steps: Team Encoder's menu for the Supreme (19-inch), RetroArch with Pegasus (craftedbycindydo's kit), or Team Encoder's menu for the Deluxe (17-inch). The manager doesn't install cabinet software for you.

![Step 1: a blank stick, with the three SoftMods to choose from](docs/images/choose-usb.jpg)

**3. Add your game folders.** Subfolders are searched too. Your own files are only read.

![Step 2: a folder with arcade and console games](docs/images/add-folders.jpg)

**4. Pick games.** Only games that fit the cabinet are shown: up to 3 buttons and 2 players. **Top 25** is a good start, because fewer games are easier to choose from.

**5. Arrange the menu.** Drag games into the order you want, and use **Find missing logos** or **Auto logos**. Click the star on a game to add it to **Favorites**, one menu for games of any system (RetroArch with Pegasus only).

![Step 4: the menu pages with game logos](docs/images/arrange-menu.jpg)

**6. Write to USB.** Then click **Check this stick** in step 1, eject the stick and plug it into the cabinet.

![Step 5: what will be written](docs/images/write-usb.jpg)

Each arcade game gets a control picture, and so does each console game with known buttons. Choose your cabinet's size in step 5, because blue and orange are swapped between the 19-inch and the 17-inch:

![A control picture that shows what each button does](docs/images/control-picture.jpg)

*The screenshots use a simulated USB stick and empty stand-in files, not games. Game names, logos and cabinet artwork belong to their owners.*

## Disclaimer

- **No ROMs.** This project doesn't contain, host or sell games, ROMs or BIOS files. Use only games you have the right to use, and follow the law where you live.
- **Add online** in step 2 connects to outside collections that this project doesn't run or control. You are responsible for what you choose there.
- **At your own risk.** Changing a cabinet's software can make it stop working and may affect your warranty. There is no warranty of any kind.
- **Not yet tried on a real cabinet:** the manager's output has only been tested on a computer.
- Sonic the Hedgehog and Genesis are trademarks of SEGA. Other names, logos and artwork belong to their owners.

## License

The additions and changes made for SonicRetroARCH are free for **non-commercial use only**, under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). Don't sell them, or sticks or cabinets made with them.

That license **does not cover other people's work**: craftedbycindydo's kit, Team Encoder's app and design, the bundled libraries, the data lists, and game names and artwork keep their own terms. [LICENSE.md](LICENSE.md) has the list.


