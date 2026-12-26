# SonicRetroARCH

**A game manager for RetroArch on the Arcade1Up Sonic cabinets.** Choose your USB stick, pick games you own, and it copies them with their logos, control pictures and menu lists.

**No games, ROMs or BIOS files are included or provided. This is only a manager for files you already have.** Free for non-commercial use.

![Step 3: the list of games that fit the cabinet, best rated first](docs/images/pick-games.jpg)

## Credit where it is due

- **[Team Encoder](https://team-encoder.com/)** made the original Sonic cabinet mod, [Mystery Meets Sonic](https://team-encoder.com/sonic), and the menu app that everything here starts from. The look of this project, such as the control screens, follows their design.
- **[craftedbycindydo](https://github.com/craftedbycindydo/sonic-cabinet-kit)** made the Sonic cabinet kit that brings RetroArch and the Pegasus menu to the cabinet.
- **Jstro2019** inspired **Menu look**: the preview, theme packs, music, animations and intro video.
  
Please support their work. This project is unofficial: it is not affiliated with or endorsed by Team Encoder, craftedbycindydo, Arcade1Up, SEGA, RetroArch or Pegasus. Please don't send them bug reports about it. [All credits](LICENSE.md#credits-and-sources)

## Quick Start

You need a Windows, Mac or Linux computer with Chrome or Edge, a FAT32 USB stick (more than 4 GB; under 32 GB is preferred), and your own game files.

**1. Start the manager.** Download `SonicRetroARCH-….zip` from the newest [release](https://github.com/gmg77/SRA-game-manager/releases) and unzip it.

- **Windows:** start `Start SonicRetroARCH.bat`. Nothing has to be installed.
- **Mac and Linux:** install [Python 3](https://www.python.org/downloads/), then start `Start Arcade Manager.command` (Mac) or `start.sh` (Linux) in the `manager` folder.

It opens at `http://localhost:8795`. The first start needs internet for the lists of arcade games.

**2. Choose the USB stick.** The page tells you what is on it. If the stick has no cabinet software yet, choose a SoftMod and it shows the steps: Team Encoder's menu for the Supreme (19-inch), RetroArch with Pegasus (craftedbycindydo's kit), or Team Encoder's menu for the Deluxe (17-inch). The manager doesn't install cabinet software for you.

![Step 1: a blank stick, with the three SoftMods to choose from](docs/images/choose-usb.jpg)

**3. Add your game folders.** Subfolders are searched too. Your own files are only read. Years, makers, descriptions and players' ratings come with the manager, in a list made from the [LaunchBox Games Database](https://gamesdb.launchbox-app.com/), which is also a third place to look for logos. A game's score combines these ratings with ours. With few votes it stays near the average of its system.

![Step 2: a folder with arcade and console games](docs/images/add-folders.jpg)

**4. Pick games.** Only games that fit the cabinet are shown: up to 3 buttons and 2 players. **Top 25** is a good start, because fewer games are easier to choose from. Some arcade games, such as Neo Geo ones, also need a BIOS file (`neogeo.zip`). One that is already on the stick is used; if it is missing, the list says so and you can add your own copy.

**5. Arrange the menu.** Drag systems and games into the order you want, and use **Find missing logos** or **Auto logos**. Click the star on a game to add it to **Favorites**, one menu for games of any system (RetroArch with Pegasus only). **+ New menu** makes a menu of your own, such as Shooters or Williams: type a name, find games by title, maker, system or year, and tick them (Pegasus only). All arcade games are in one **Arcade** menu, whichever emulator plays them. Open **Emulators** below the Arcade or Genesis games to choose another emulator for a game on the stick. **Remove from USB** marks a game to delete with the next Write (Pegasus only): the game, its pictures and its menu entry go, saves stay.

![Step 4: the menu pages with game logos](docs/images/arrange-menu.jpg)

**6. Choose the menu look.** This is optional, and for Pegasus only. It changes the menu's colors and background: choose a theme pack or your own picture, or click **Random look** for new colors and another background, and see your games in the preview. **Music and sounds** gives the menu your own songs or built-in tunes, on repeat, in order, shuffled or one for each system, and other button sounds. **Side panel** adds a panel about the highlighted game, with its players and rating, and with pictures and descriptions from [Skraper](https://www.skraper.net) if you have run it, or descriptions from LaunchBox. **Animations** make the menu move, with floating rings, embers, stars, snowflakes, fireworks, lightning, speed streaks or light Gem sparkles if you like, and give the chosen game's frame glitter, laser, fire, rainbow, pulse, electric, neon, ice or light bulbs, and **Intro video** plays a short MP4 of yours when the menu starts. **Attract mode** shows your games one by one when nobody plays, **Looks by system** gives a menu its own theme pack, **Recently played** adds a menu with the last 9 games, and **Star games on the cabinet** lets the orange button put a game in Favorites. **Put the default look back** undoes it all.

![Menu look: the Favorites menu with the Logarithmic theme pack and the side panel](docs/images/menu-look.jpg)

**7. Write to USB.** Then click **Check this stick** in step 1, eject the stick and plug it into the cabinet.

![Step 6: what will be written](docs/images/write-usb.jpg)

**Buttons in a game** (step 6, needs RetroArch kit 1.3): 1P + red opens the game menu, and holding 1P + 2P for 3 seconds quits. In arcade games 2P is the coin and 1P starts. "The kit's own" in step 6 puts the kit's buttons back: hold 1P for the menu. The hints on the control pictures and in the menu follow your choice. With both, arcade games start fresh each time, and console games go on where you left them.

Each arcade game gets a control picture, and so does each NES and Genesis game, and each SNES and GBA game with known buttons. Choose your cabinet's size in step 6, because blue and red are swapped between the 19-inch and the 17-inch:

![A control picture that shows what each button does](docs/images/control-picture.jpg)

*Except for Menu look, the screenshots use a simulated USB stick and empty stand-in files, not games. Game names, logos and cabinet artwork belong to their owners.*

## Disclaimer

- **No ROMs.** This project doesn't contain, host or sell games, ROMs or BIOS files. Use only games you have the right to use, and follow the law where you live.
- **Add online** in step 2 connects to outside collections that this project doesn't run or control. You are responsible for what you choose there.
- **At your own risk.** Changing a cabinet's software can make it stop working and may affect your warranty. There is no warranty of any kind.
- **Not yet tried on a real cabinet:** the manager's output has only been tested on a computer.
- Sonic the Hedgehog and Genesis are trademarks of SEGA. Other names, logos and artwork belong to their owners.

## License

The additions and changes made for SonicRetroARCH are free for **non-commercial use only**, under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). Don't sell them, or sticks or cabinets made with them.

That license **does not cover other people's work**: craftedbycindydo's kit, Team Encoder's app and design, the bundled libraries, the data lists, and game names and artwork keep their own terms. [LICENSE.md](LICENSE.md) has the list.


