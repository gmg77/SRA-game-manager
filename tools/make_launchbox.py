"""Makes manager/data/launchbox.json.xz, the ready-made list of game info, logos, covers and box spines: python tools/make_launchbox.py [Metadata.zip]

The LaunchBox Games Database cannot be asked for one game: it is one file of about 112 MB with everything in it. Only the person who makes a
release needs that file, for this script. The list of about 6 MB comes with the manager. Without a file name the script downloads the newest
one to a temporary folder and deletes it afterwards. Run it before a release and commit the list.
"""
import json
import lzma
import os
import sys
import tempfile
import urllib.request
import xml.etree.ElementTree as ET
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "manager"))
from server import LAUNCHBOX_FILE, LAUNCHBOX_VERSION, title_key  # noqa: E402  (the list and the lookup must agree on these)

SITE = "https://gamesdb.launchbox-app.com/Metadata.zip"
SYSTEMS = {"arcade": "Arcade", "megadrive": "Sega Genesis", "sega32x": "Sega 32X", "mastersystem": "Sega Master System",
           "gamegear": "Sega Game Gear", "snes": "Super Nintendo Entertainment System", "gba": "Nintendo Game Boy Advance",
           "nes": "Nintendo Entertainment System", "gb": "Nintendo Game Boy", "gbc": "Nintendo Game Boy Color",
           "atari2600": "Atari 2600", "pce": "NEC TurboGrafx-16", "psx": "Sony Playstation", "dreamcast": "Sega Dreamcast"}
# Pictures that can be a game's cover, for the systems that can have one in the cover flow. An arcade game's flyers go first, a box elsewhere.
COVERS = {"Box - Front": "b", "Box - Front - Reconstructed": "r", "Fanart - Box - Front": "f", "Advertisement Flyer - Front": "a"}
NO_COVERS = {"pce", "psx", "dreamcast"}


def short_text(text, limit=600):
    """The start of a description, ending with a whole sentence when there is one."""
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    cut = text[:limit]
    end = max(cut.rfind(". "), cut.rfind("! "), cut.rfind("? "))
    return cut[:end + 1] if end > limit // 3 else cut.rsplit(" ", 1)[0].rstrip(" ,.;:") + "\u2026"


def number(text, kind):
    try:
        return kind(text)
    except ValueError:
        return 0


def zip_records(z, name):
    """(tag, element) for each record in one of LaunchBox's files. A record is emptied after use, as the file is half a gigabyte."""
    with z.open(name) as f:
        depth = 0
        for event, el in ET.iterparse(f, events=("start", "end")):
            if event == "start":
                depth += 1
                if depth == 1:
                    top = el
                continue
            depth -= 1
            if depth == 1:
                yield el.tag, el
                top.clear()


def make_index(z):
    """What this manager uses of LaunchBox's file, by system: names (title_key -> number of the game), games, and for arcade the
    set names. A game is {n name, y year, d developer, g genres, p players, o description, r rating 0-5, v votes, l logos [region, file],
    c covers [kind, region, file], kind as in COVERS, s box spines [region, file]}."""
    wanted = {v: k for k, v in SYSTEMS.items()}
    games, logos, covers, spines, main, other = {}, {}, {}, {}, {}, {}
    for tag, el in zip_records(z, "Metadata.xml"):
        def text(key):
            return (el.findtext(key) or "").strip()
        i = text("DatabaseID")
        if tag == "Game" and text("Platform") in wanted and text("Name"):
            system = wanted[text("Platform")]
            game = {"n": text("Name"), "y": (text("ReleaseYear") or text("ReleaseDate"))[:4], "d": text("Developer") or text("Publisher"),
                    "g": text("Genres").replace(";", ","), "p": number(text("MaxPlayers"), int), "o": short_text(text("Overview")),
                    "r": round(number(text("CommunityRating"), float), 4), "v": number(text("CommunityRatingCount"), int)}
            games[i] = (system, {k: v for k, v in game.items() if v})
            main.setdefault((system, title_key(game["n"])), []).append(i)
        elif tag == "GameAlternateName" and i in games:
            other.setdefault((games[i][0], title_key(text("AlternateName"))), []).append(i)
        elif tag == "GameImage" and i in games and text("Type") == "Clear Logo":
            logos.setdefault(i, []).append([text("Region"), text("FileName")])
        elif tag == "GameImage" and i in games and text("Type") in COVERS and games[i][0] not in NO_COVERS:
            covers.setdefault(i, []).append([COVERS[text("Type")], text("Region"), text("FileName")])
        elif tag == "GameImage" and i in games and text("Type") == "Box - Spine" and games[i][0] not in NO_COVERS:
            spines.setdefault(i, []).append([text("Region"), text("FileName")])
    systems = {k: {"names": {}, "games": []} for k in SYSTEMS}
    place = {}
    for i, (system, game) in games.items():
        if i in logos:
            game["l"] = logos[i][:12]
        if i in covers:
            game["c"] = sorted(covers[i], key=lambda c: ("abrf" if system == "arcade" else "brfa").index(c[0]))[:12]
        if i in spines:
            game["s"] = spines[i][:12]
        place[i] = len(systems[system]["games"])
        systems[system]["games"].append(game)
    # Some games are listed twice: the one most people rated is used. A game's own name goes before another game's second name.
    for found in (main, other):
        for (system, key), ids in found.items():
            if key and key not in systems[system]["names"]:
                best = max(ids, key=lambda i: (games[i][1].get("v", 0), "l" in games[i][1], "o" in games[i][1]))
                systems[system]["names"][key] = place[best]
                for pictures in "lcs":
                    twin = next((games[i][1][pictures] for i in ids if pictures in games[i][1]), None)
                    if found is main and twin and pictures not in games[best][1]:
                        games[best][1][pictures] = twin
    arcade, sets = systems["arcade"], {}
    for file, name_key in (("Files.xml", "GameName"), ("Mame.xml", "Name")):
        if file not in z.namelist():
            continue
        for tag, el in zip_records(z, file):
            if file == "Files.xml" and el.findtext("Platform") != "Arcade":
                continue
            name, at = (el.findtext("FileName") or "").lower(), arcade["names"].get(title_key(el.findtext(name_key) or ""))
            if name and at is not None:
                sets.setdefault(name, at)
    arcade["sets"] = sets
    year, month, day = z.getinfo("Metadata.xml").date_time[:3]
    return {"version": LAUNCHBOX_VERSION, "date": f"{year}-{month:02}-{day:02}", "systems": systems}


def write(index, path):
    with open(path + ".part", "wb") as f:
        f.write(lzma.compress(json.dumps(index, ensure_ascii=False, separators=(",", ":")).encode(), preset=9 | lzma.PRESET_EXTREME))
    os.replace(path + ".part", path)


def main():
    if len(sys.argv) > 2:
        sys.exit(__doc__)
    with tempfile.TemporaryDirectory() as folder:
        source = sys.argv[1] if len(sys.argv) == 2 else os.path.join(folder, "Metadata.zip")
        if len(sys.argv) == 1:
            print("Downloading about 112 MB...")
            request = urllib.request.Request(SITE, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(request, timeout=60) as site, open(source, "wb") as f:
                while chunk := site.read(1 << 18):
                    f.write(chunk)
        print("Reading it takes up to a minute...")
        with zipfile.ZipFile(source) as z:
            index = make_index(z)
    empty = [name for name, s in index["systems"].items() if not s["games"]]
    if empty:
        sys.exit(f"Nothing was written: LaunchBox's file has no games for {', '.join(empty)}.")
    write(index, LAUNCHBOX_FILE)
    print(LAUNCHBOX_FILE, f"{os.path.getsize(LAUNCHBOX_FILE) / 1e6:.1f} MB", sum(len(s["games"]) for s in index["systems"].values()), "games of", index["date"])


if __name__ == "__main__":
    main()
