"""Local server for the SonicRetroARCH arcade manager. Python standard library only.

Most of this comes from SonicEncoder's server.py (github.com/gmg77/SonicEncoder): the host check, shutdown, the artwork relay,
and the arcade list download. Team Encoder's Sega packages are not handled here.
"""
import contextlib
import hashlib
import http.client
import json
import os
import re
import shlex
import signal
import shutil
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import xml.etree.ElementTree as ET
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

# The browser ties its storage to this address. SonicEncoder uses 8791, so both can run at once.
PORT = 8795
# The usual port first. The others only when another program has it, or Windows keeps it for itself.
PORTS = range(PORT, PORT + 5)
# How a copy that is already running tells another copy that it is this manager (GET /about).
NAME = "SonicRetroARCH manager"
# Only this computer can connect.
BIND = os.environ.get("SONICRETROARCH_BIND", "127.0.0.1")
HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, "app")
DATA = os.path.join(HERE, "data")
DOWNLOADS = os.path.join(HERE, "downloads")
# The data files the page reads (manager/data). Only these names are served.
DATA_FILES = ("arcade-controls-extra.json", "arcade-button-overrides.json", "arcade-button-labels.json",
              # SNES / GBA buttons per game (StrategyWiki, CC BY-SA 4.0, matched to No-Intro). Only read, never written.
              "console-button-usage.json",
              # What A, B and C do per Genesis game, for the control pictures. Only read, never written.
              "genesis-controls.json",
              # Game ratings for the default sort (made by a separate tool). Optional: 404 when it is not there yet.
              "ratings.json")
ARTWORK_SITE = "https://api.regvault.org"
# Only the two kinds of request the page makes, so this cannot be used as a general proxy.
ARTWORK_PATH = re.compile(
    r"/artwork(/api/v1/browse\?[\w=&%.!~*'()-]+"
    r"|/assets/images/\w+/[0-9a-fA-F]{24,64}/(?:clearlogo|wheel)\.png)"
)
# Second logo source when REG-Vault has none: libretro-thumbnails' Named_Logos, by the game's exact name (MAME description or
# No-Intro name, with &*/:`<>?\| as _). Only these repositories and only .png names the page encoded, so this is no general proxy.
THUMBS_SITE = "https://raw.githubusercontent.com/libretro-thumbnails"
THUMBS_REPOS = {"MAME", "Sega_-_Mega_Drive_-_Genesis", "Sega_-_32X", "Sega_-_Master_System_-_Mark_III", "Sega_-_Game_Gear", "Atari_-_2600",
                "Nintendo_-_Super_Nintendo_Entertainment_System", "Nintendo_-_Game_Boy_Advance",
                "Nintendo_-_Nintendo_Entertainment_System", "Nintendo_-_Game_Boy", "Nintendo_-_Game_Boy_Color"}
THUMBS_PATH = re.compile(r"/thumbs/([\w-]+)/([\w%.!~*'()-]{1,600}\.png)")
# The names of a repository's logos, so a game whose region or version differs still finds one. Kept in the downloads folder for a month.
THUMBS_NAMES = re.compile(r"/logo-names/([\w-]+)")
THUMBS_TREE = "https://api.github.com/repos/libretro-thumbnails"
# Screenshots and box fronts from the same repositories, which the page makes the side panel's pictures of.
PICTURE_KINDS = {"snaps": "Named_Snaps", "boxes": "Named_Boxarts"}
PICTURE_REPOS = THUMBS_REPOS | {"FBNeo_-_Arcade_Games"}
PICTURES_PATH = re.compile(r"/pictures/(snaps|boxes)/([\w-]+)/([\w%.!~*'()-]{1,600}\.png)")
PICTURES_NAMES = re.compile(r"/picture-names/(snaps|boxes)/([\w-]+)")
THUMBS_NAMES_AGE = 30 * 24 * 3600
# Third logo source, second source of covers, box spines, and game info: a list made from the LaunchBox Games Database by tools/make_launchbox.py. It comes with the manager;
# only the pictures themselves are fetched, one at a time.
LAUNCHBOX_IMAGES = "https://images.launchbox-app.com"
LAUNCHBOX_LOGO = re.compile(r"/launchbox/logo/([\w-]{8,100}\.(?:png|jpe?g))")
LAUNCHBOX_FILE = os.path.join(DATA, "launchbox.json.xz")
LAUNCHBOX_VERSION = 3
# Ratings by fewer people do not count (LB_VOTES in the page).
LAUNCHBOX_VOTES = 5
# Arcade game lists, downloaded once and kept in the downloads folder.
ARCADE_LISTS = {
    "fbneo": ("fbneo-arcade.dat", "https://raw.githubusercontent.com/libretro/FBNeo/master/dats/"
              "FinalBurn%20Neo%20(ClrMame%20Pro%20XML,%20Arcade%20only).dat"),
    # Fixed to the 2026-12-13 commit: the last list that is whole (later ones are cut short), and it matches the core in the kit.
    # Choose a newer commit when the kit's core is updated, and change the date in the file name so saved copies are replaced.
    "mame2003plus": ("mame2003-plus-2026-12-13.xml", "https://raw.githubusercontent.com/libretro/mame2003-plus-libretro/"
                     "70b5c0e784dd5e7d89ddfd570b4039b8dc295dc5/metadata/mame2003-plus.xml"),
    # Made by the MAME 2010 core itself (MAME 0.139), so it names the sets that core runs.
    "mame2010": ("mame2010.xml", "https://raw.githubusercontent.com/libretro/mame2010-libretro/"
                 "master/metadata/mame2010.xml"),
    # The game table in Flycast's own source: the games with their checksums, then their buttons. Kept as one file.
    "flycast": ("flycast-naomi.txt", "https://raw.githubusercontent.com/flyinghead/flycast/master/core/hw/naomi/naomi_roms.cpp",
                "https://raw.githubusercontent.com/flyinghead/flycast/master/core/hw/naomi/naomi_roms_input.h"),
}
ARCADE_NAMES = {"fbneo": "FinalBurn Neo", "mame2003plus": "MAME 2003-Plus", "mame2010": "MAME 2010", "flycast": "Flycast"}
# A download must say it is for the right MAME version, so a list for other sets is never used.
ARCADE_VERSIONS = {"mame2010": (re.compile(r'<mame build="0\.139\b'), "MAME 0.139")}
with open(os.path.abspath(__file__), "rb") as _f:
    # Read at the start: a running copy keeps the code it was started with.
    CODE = _f.read()
# The largest picture or answer passed on from an artwork site.
ARTWORK_LIMIT = 8 << 20
# How a picture starts, whatever the site calls it.
PICTURES = ((b"\x89PNG\r\n\x1a\n", "image/png"), (b"\xff\xd8\xff", "image/jpeg"), (b"GIF8", "image/gif"))
# The largest request body the server reads (JSON from the page).
BODY_LIMIT = 1 << 20
# Tests only: a list of folders (os.pathsep between them) searched instead of the computer's drives.
TEST_ROOTS_ENV = "SONICRETROARCH_TEST_DRIVE_ROOTS"
# Tests only: the command that stands in for adb, as a JSON list.
TEST_ADB_ENV = "SONICRETROARCH_TEST_ADB"
# The stick in the cabinet, over a USB cable with adb ("USB ADB Transfer"). Reading: any file of a stick that has the Pegasus menu.
# Writing: only what the menu look, covers and spines are made of, and the lists of the user's own menus, which name those pictures.
ADB_STICK = re.compile(r"/storage/[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}")
ADB_LOOKS = re.compile(r"pegasus-frontend/themes/oneup/(?:assets/)?[^/]+"
                       r"|ROMs/[^/]+/sra-[^/]+\.metadata\.pegasus\.txt|ROMs/[^/]+/(?:[^/]+/)?sra-favorites/[^/]+\.fav")
# Games, their pictures and menu lists, and the manager's own notes. Not the cabinet's software, and no hidden files.
ADB_WRITES = re.compile(ADB_LOOKS.pattern + r"|ROMs/[^/.][^/]*(?:/(?!\._)[^/]+){1,3}"
                        r"|SonicRetroARCH-manager/(?:button-order\.txt|button-hints\.txt|controls\.json|console-marks\.json)")
# Games are never removed over the cable: only the look's own files, lists and pictures.
ADB_REMOVES = re.compile(ADB_LOOKS.pattern + r"|ROMs/[^/]+/media/[^/]+/[^/]+\.(?:png|jpg)|ROMs/[^/]+/(?:[^/]+/)?sra-favorites")
ADB_READ_LIMIT = 64 << 20
# The largest file a FAT stick can hold.
ADB_WRITE_LIMIT = (4 << 30) - 1
# A folder on the stick: what is sent waits in it until all of it was checked.
ADB_PART = ".sra-part"
ADB_FILES = 100
ADB_HEAD_LIMIT = 256 << 10
# From this size on a group waits until the stick has really saved it.
ADB_LARGE = 8 << 20
ADB_CLUSTER = 32 << 10
PEGASUS = "org.pegasus_frontend.android"


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        # Windows registry entries can give .js the wrong type, which breaks modules.
        ".js": "text/javascript",
        ".wasm": "application/wasm",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=APP, **kwargs)

    def do_GET(self):
        self.route(super().do_GET)

    def do_HEAD(self):
        self.route(super().do_HEAD)

    def hosts(self):
        return (f"localhost:{PORT}", f"127.0.0.1:{PORT}")

    def own_page(self):
        """True when a request that changes something comes from this page and not from another site."""
        origins = (None, *(f"http://{host}" for host in self.hosts()))
        return self.headers.get("Host") in self.hosts() and self.headers.get("Origin") in origins

    def drain_body(self):
        """Read and drop a request body we will not use, so Windows does not reset the connection on reply."""
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = 0
        if 0 < length <= 1 << 20:
            self.rfile.read(length)
        elif length:
            self.close_connection = True

    def do_PUT(self):
        self.drain_body()
        self.send_error(405)

    do_DELETE = do_PATCH = do_PUT

    def do_POST(self):
        if self.path == "/usb/match":
            data = self.read_json()
            if data is None:
                return
            entries = data.get("entries")
            if not isinstance(entries, list) or len(entries) > 2000 or not all(isinstance(e, dict) for e in entries):
                return self.send_error(400)
            found = match_usb(entries)
            return self.send_json({"ok": True, **found} if found else {"ok": False})
        if self.path == "/usb/buttons":
            data = self.read_json()
            if data is None:
                return
            entries, way, kiosk = data.get("entries"), data.get("way"), data.get("kiosk", False)
            if not isinstance(entries, list) or len(entries) > 2000 or not all(isinstance(e, dict) for e in entries) \
                    or way not in ("ours19", "ours17", "kit") or not isinstance(kiosk, bool):
                return self.send_error(400)
            # The same search as /usb/match: only a stick that looks exactly like the page's, and only one with kit 1.3 or newer.
            found = match_usb(entries)
            if not found or found["buttons"] is None:
                return self.send_json({"ok": False, "error": "This stick could not be found again. Choose it once more in step 1."})
            try:
                write_buttons(found["root"], way, kiosk)
            except OSError as e:
                return self.send_json({"ok": False, "error": str(e.strerror or e)})
            return self.send_json({"ok": True})
        if self.path == "/usb/coins":
            data = self.read_json()
            if data is None:
                return
            entries, games = data.get("entries"), data.get("games")
            if not isinstance(entries, list) or len(entries) > 2000 or not all(isinstance(e, dict) for e in entries) \
                    or not coin_games(games):
                return self.send_error(400)
            found = match_usb(entries)
            if not found or found["buttons"] is None:
                return self.send_json({"ok": False, "error": "This stick could not be found again. Choose it once more in step 1."})
            try:
                return self.send_json({"ok": True, "changed": write_coins(found["root"], games), "smooth": write_no_snapshots(found["root"], games)})
            except OSError as e:
                return self.send_json({"ok": False, "error": str(e.strerror or e)})
        if self.path == "/usb/naomi":
            data = self.read_json()
            if data is None:
                return
            entries = data.get("entries")
            if not isinstance(entries, list) or len(entries) > 2000 or not all(isinstance(e, dict) for e in entries):
                return self.send_error(400)
            found = match_usb(entries)
            if not found:
                return self.send_json({"ok": False, "error": "This stick could not be found again. Choose it once more in step 1."})
            try:
                return self.send_json({"ok": True, "written": write_naomi(found["root"])})
            except OSError as e:
                return self.send_json({"ok": False, "error": str(e.strerror or e)})
        if self.path.partition("?")[0] == "/adb/write":
            return self.adb_write()
        if self.path.startswith("/adb/"):
            return self.adb_post(self.path[5:])
        if self.path == "/launchbox/find":
            data = self.read_json()
            if data is None:
                return
            games = data.get("games")
            if not isinstance(games, list) or len(games) > 2000 or not all(
                    isinstance(g, dict) and isinstance(g.get("titles"), list) and len(g["titles"]) <= 12
                    and all(isinstance(t, str) for t in g["titles"]) for g in games):
                return self.send_error(400)
            return self.send_json(launchbox_find(games))
        self.drain_body()
        if not self.own_page():
            return self.send_error(403)
        if self.path == "/arcade/refresh":
            return self.send_json(arcade_lists(refresh=True))
        if self.path != "/shutdown":
            return self.send_error(404)
        self.close_connection = True
        self.send_response(200)
        self.send_header("Content-Length", "0")
        self.end_headers()
        print("Stopped from the page.")
        # shutdown() waits for the server loop, so it needs its own thread.
        threading.Thread(target=self.server.shutdown).start()

    def read_json(self):
        """The request body as a JSON object, or None after an error reply. Bodies over BODY_LIMIT are not read."""
        try:
            length = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            length = -1
        if length < 0 or length > BODY_LIMIT or self.headers.get("Transfer-Encoding"):
            self.close_connection = True
            self.send_error(413)
            return None
        body = self.rfile.read(length) if length else b""
        if not self.own_page():
            self.send_error(403)
            return None
        # A form from another site cannot send this type without asking first, and this server never says yes.
        if (self.headers.get("Content-Type") or "").split(";")[0].strip().lower() != "application/json":
            self.send_error(415)
            return None
        try:
            data = json.loads(body)
        except ValueError:
            data = None
        if not isinstance(data, dict):
            self.send_error(400)
            return None
        return data

    def adb_post(self, what):
        """Everything over the cable but writing a file. Only the status looks for a cabinet; the rest name the stick it found."""
        data = self.read_json()
        if data is None:
            return
        stick, path, paths = data.get("stick"), data.get("path"), data.get("paths")
        if what == "coins" and not coin_games(data.get("games")):
            return self.send_error(400)
        many = what == "read" and isinstance(paths, list) and 0 < len(paths) <= ADB_FILES and all(map(adb_path, paths))
        try:
            if what == "status":
                return self.send_json({"ok": True, **adb_status()})
            if what not in ("tree", "read", "remove", "restart", "buttons", "kiosk", "coins", "naomi", "progress") or not isinstance(stick, str) \
                    or what in ("read", "remove") and not many and not adb_path(path):
                return self.send_error(400)
            if what == "tree":
                return self.send_json({"ok": True, "files": adb_tree(stick)})
            if what in ("buttons", "kiosk"):
                if what == "kiosk" and not isinstance(data.get("on"), bool):
                    return self.send_error(400)
                return self.send_json({"ok": True, **adb_kiosk(stick, data["on"] if what == "kiosk" else None)})
            if what == "coins":
                with adb_settings(stick) as here:
                    found = {"changed": write_coins(here, data["games"]), "smooth": write_no_snapshots(here, data["games"])}
                return self.send_json({"ok": True, **found})
            if what == "naomi":
                with adb_settings(stick) as here:
                    written = write_naomi(here)
                return self.send_json({"ok": True, "written": written})
            if what == "progress":
                return self.send_json({"ok": True, "bytes": adb_progress(stick)})
            if what == "restart":
                return self.send_json({"ok": True, "restarted": adb_restart(stick)})
            if what == "remove":
                if not ADB_REMOVES.fullmatch(path):
                    return self.send_error(403)
                adb_remove(stick, path)
                return self.send_json({"ok": True})
            body = adb_read_many(stick, paths) if many else adb_read(stick, path)
        except AdbError as e:
            return self.send_json({"ok": False, "error": str(e)})
        except OSError as e:
            return self.send_json({"ok": False, "error": str(e.strerror or e)})
        self.send_response(200)
        self.send_header("Content-Type", "application/octet-stream")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def adb_write(self):
        """Files for the stick in the cabinet (?stick=). The body: one line of JSON, [[path, size], ...], then the files themselves one after the other."""
        stick = urllib.parse.parse_qs(self.path.partition("?")[2]).get("stick", [""])[0]
        try:
            length = int(self.headers.get("Content-Length") or -1)
        except ValueError:
            length = -1
        # Checked before the body is read. The type cannot be sent by a form of another site.
        bad = 413 if length < 0 or length > ADB_WRITE_LIMIT + BODY_LIMIT or self.headers.get("Transfer-Encoding") else 403 if not self.own_page() \
            else 415 if self.headers.get("Content-Type") != "application/octet-stream" else 0
        if bad:
            self.drain_body()
            self.close_connection = True
            return self.send_error(bad)
        head = self.rfile.readline(min(length, ADB_HEAD_LIMIT))
        left, files = length - len(head), []
        try:
            files = [(path, size) for path, size in json.loads(head)]
            bad = 400 if not all(adb_path(path) and type(size) is int and size >= 0 for path, size in files) or not 0 < len(files) <= ADB_FILES \
                or sum(size for _, size in files) != left or len({path.lower() for path, _ in files}) != len(files) \
                else 0 if all(ADB_WRITES.fullmatch(path) for path, _ in files) else 403
        except (ValueError, TypeError, RecursionError):
            bad = 400
        if bad:
            # What is left of a small body is read, so the page gets the answer and no broken connection.
            self.rfile.read(min(left, BODY_LIMIT))
            self.close_connection = True
            return self.send_error(bad)
        # Through files of this computer, as a game can be larger than its memory.
        try:
            with tempfile.TemporaryDirectory(prefix="sra-adb-") as here:
                sent = []
                for n, (path, size) in enumerate(files):
                    digest, rest = hashlib.sha256(), size
                    with open(os.path.join(here, str(n)), "wb") as f:
                        while rest:
                            part = self.rfile.read(min(rest, 1 << 20))
                            if not part:
                                self.close_connection = True
                                return
                            f.write(part)
                            digest.update(part)
                            rest -= len(part)
                            left -= len(part)
                    sent.append((path, size, digest.hexdigest()))
                return self.send_json({"ok": True, **adb_send(stick, here, sent)})
        except AdbFull as e:
            return self.send_json({"ok": False, "full": True, "error": str(e)})
        except AdbError as e:
            return self.send_json({"ok": False, "error": str(e)})
        except OSError as e:
            self.close_connection = bool(left)
            return self.send_json({"ok": False, "error": f"This computer could not keep a copy for the cable: {e.strerror or e}"})

    def route(self, static):
        path = self.path.partition("?")[0]
        folder, _, name = path.rpartition("/")
        if self.headers.get("Host") not in self.hosts():
            self.send_error(403)
        elif m := ARTWORK_PATH.fullmatch(self.path):
            self.artwork(ARTWORK_SITE + m[1])
        elif (m := THUMBS_PATH.fullmatch(self.path)) and m[1] in THUMBS_REPOS and "%2F" not in m[2].upper() and "%5C" not in m[2].upper():
            self.artwork(f"{THUMBS_SITE}/{m[1]}/master/Named_Logos/{m[2]}")
        elif (m := THUMBS_NAMES.fullmatch(self.path)) and m[1] in THUMBS_REPOS:
            names = logo_names(m[1])
            self.send_json(names) if names else self.send_error(502, "The list of logos could not be read")
        elif (m := PICTURES_PATH.fullmatch(self.path)) and m[2] in PICTURE_REPOS and "%2F" not in m[3].upper() and "%5C" not in m[3].upper():
            self.artwork(f"{THUMBS_SITE}/{m[2]}/master/{PICTURE_KINDS[m[1]]}/{m[3]}")
        elif (m := PICTURES_NAMES.fullmatch(self.path)) and m[2] in PICTURE_REPOS:
            names = logo_names(m[2], m[1])
            self.send_json(names) if names else self.send_error(502, "The list of pictures could not be read")
        elif m := LAUNCHBOX_LOGO.fullmatch(self.path):
            self.artwork(f"{LAUNCHBOX_IMAGES}/{m[1]}")
        elif path == "/about":
            self.send_json({"app": NAME, "version": version()})
        elif path == "/launchbox":
            self.send_json(launchbox_status())
        elif path == "/arcade/lists":
            self.send_json(arcade_lists())
        elif folder == "/data":
            path = os.path.join(DATA, name)
            if name not in DATA_FILES or not os.path.isfile(path):
                return self.send_error(404)
            with open(path, "rb") as f:
                self.send_json(f.read())
        elif path == "/drives":
            # Free space only: the page cannot ask the browser how full a USB is. Nothing is written.
            self.send_json(drives())
        else:
            static()

    def end_headers(self):
        # Always check for a newer copy, so edits to the page show up on a normal refresh.
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def send_json(self, data):
        body = data if isinstance(data, bytes) else json.dumps(data, separators=(",", ":")).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def artwork(self, url):
        request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        try:
            with urllib.request.urlopen(request, timeout=12) as upstream:
                body = upstream.read(ARTWORK_LIMIT + 1)
                # Asked for a number of bytes, http.client says nothing about an answer that ends too early.
                size = upstream.headers.get("Content-Length") or ""
                if size.isdigit() and len(body) < min(int(size), ARTWORK_LIMIT + 1):
                    raise http.client.IncompleteRead(body, int(size) - len(body))
        except urllib.error.HTTPError as e:
            return self.send_error(e.code)
        # IncompleteRead, an answer that is cut short, is an HTTPException and no OSError.
        except (OSError, http.client.HTTPException) as e:
            return self.send_error(502, "Cannot reach the artwork service", repr(e))
        content_type = artwork_type(body)
        if not content_type or len(body) > ARTWORK_LIMIT:
            return self.send_error(502, "The artwork service sent something else than a picture")
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command == "GET":
            self.wfile.write(body)

    def handle(self):
        try:
            super().handle()
        except ConnectionError:
            pass  # browser closed or cancelled the request


def artwork_type(body):
    """The type of what an artwork site sent: a picture, a JSON answer, or the short text libretro has in the place of a logo that is the
    same as another one (that logo's file name). None for anything else."""
    for start, kind in PICTURES:
        if body.startswith(start):
            return kind
    if body[:4] == b"RIFF" and body[8:12] == b"WEBP":
        return "image/webp"
    if body.lstrip()[:1] in (b"{", b"["):
        try:
            json.loads(body)
            return "application/json"
        except ValueError:
            return None
    if len(body) < 400 and re.fullmatch(rb"[^<>\r\n]+\.png\s*", body):
        return "text/plain; charset=utf-8"
    return None


def arcade_games(text):
    """Games in a ClrMamePro or MAME list. Reads complete <game> blocks only, so a list cut short still works.
    Short keys keep the page's download small: t title, y year, m maker, c parent, o ROMs from (parent or BIOS),
    b BIOS, w works, r ROM checksums (* = in the parent), d disk images, i controls."""
    games = {}
    for m in re.finditer(r"<(game|machine)\b.*?</\1>", text, re.S):
        try:
            g = ET.fromstring(m[0])
        except ET.ParseError:
            continue
        name = g.get("name")
        if not name:
            continue
        roms = []
        for r in g.iter("rom"):
            crc = (r.get("crc") or "").lower()
            # Missing dumps and alternative BIOS versions are not needed to play.
            if not re.fullmatch(r"[0-9a-f]{8}", crc) or r.get("status") == "nodump" or r.get("bios"):
                continue
            roms.append(("*" if r.get("merge") else "") + crc)
        driver = g.find("driver")
        entry = {
            "t": (g.findtext("description") or name).strip(),
            "y": (g.findtext("year") or "").strip(),
            "m": (g.findtext("manufacturer") or "").strip(),
            "c": g.get("cloneof") or "",
            "o": g.get("romof") or "",
            "b": int(g.get("isbios") == "yes" or g.get("runnable") == "no"),
            "w": int(driver is None or driver.get("status") in ("good", "imperfect")),
            "r": roms,
        }
        # CHD disk images: [name, sha1, needed]. Missing dumps and optional disks are listed but not needed.
        disks = []
        for d in g.iter("disk"):
            sha1 = (d.get("sha1") or "").lower()
            needed = d.get("status") != "nodump" and d.get("optional") != "yes" and bool(re.fullmatch(r"[0-9a-f]{40}", sha1))
            if d.get("name"):
                disks.append([d.get("name"), sha1, int(needed)])
        if disks:
            entry["d"] = disks
        i = g.find("input")
        if i is not None:
            entry["i"] = [int(i.get("players") or 0), int(i.get("buttons") or 0), arcade_control(i)]
        games[name] = entry
    # A set that others take ROMs from without being their parent is a BIOS, such as neogeo.
    for g in list(games.values()):
        if g["o"] and g["o"] != g["c"] and g["o"] in games:
            games[g["o"]]["b"] = 1
    return games


def arcade_control(i):
    """Older lists name the control on <input>, newer ones in <control> lines. A special controller wins over a joystick."""
    types = [i.get("control") or ""] + [c.get("type") or "" for c in i.iter("control")]
    # "v" marks a vertical-only stick, such as vjoy2way.
    types = [re.sub(r"^v(?=(?:double)?joy)", "", t) for t in types if t]
    return next((t for t in types if not re.fullmatch(r"(?:double)?joy\w*", t)), types[0] if types else "")


# Flycast's table also has the boards that are not NAOMI: Atomiswave and System SP.
NOT_NAOMI = ("awbios", "segasp")
# Games with a controller of their own that the table does not tell.
NAOMI_SPECIAL = ("mazan", "kick4csh")
CPP_STRING = r'(nullptr|NULL|"[^"]*")'
CPP_GAME = re.compile(r'\{\s*"(\w+)",\s*' + CPP_STRING + r',\s*"([^"]*)",\s*\w+,\s*\w+,\s*' + CPP_STRING + r',\s*(\w+),\s*\w+,\s*'
                      r'\{((?:\s*\{[^{}]*\}\s*,?)*)\s*\}\s*,?([^{}]*)\}')
CPP_BIOS = re.compile(r'\{\s*"([\w-]+)",\s*\{((?:\s*\{[^{}]*\}\s*,?)*)\s*\}\s*,?\s*(?:"([\w-]+)")?')
CPP_BLOB = re.compile(r'\{\s*"[^"]+"\s*,\s*\w+,\s*\w+(?:,\s*(\w+))?(?:,\s*(\w+))?[^{}]*\}')


def naomi_games(text):
    """The NAOMI games in Flycast's source (naomi_roms.cpp, then naomi_roms_input.h), with the same keys as arcade_games. Every checksum of a game
    is in r, also those a parent zip may hold. Also z: its BIOS zip, l: the names of buttons 1 to 3. The table has no year, maker or players, and
    no checksum for the disk images."""
    text = re.sub(r"//[^\n]*", "", re.sub(r"/\*.*?\*/", "", text, flags=re.S))
    none = lambda s: "" if s in ("nullptr", "NULL") else s.strip('"').lower()
    games, zips = {}, {}
    for name, blobs, file in CPP_BIOS.findall(text):
        zips[name] = file or name
        crcs = [f"{int(c, 16):08x}" for c in re.findall(r'\{\s*\d+,\s*"[^"]+",\s*\w+,\s*\w+,\s*(0x[0-9a-fA-F]+)', blobs)]
        entry = games.setdefault(file or name, {"t": f"{file or name} BIOS", "y": "", "m": "Sega", "c": "", "o": "", "b": 1, "w": 1, "r": []})
        entry["r"] += [c for c in crcs if c not in entry["r"]]
    for name, parent, title, bios, kind, blobs, rest in CPP_GAME.findall(text):
        bios, parent = none(bios) or "naomi", none(parent)
        if bios in NOT_NAOMI or kind == "AW":
            continue
        # A missing Eeprom file does not matter: the game makes a new one. No checksum: a missing dump.
        crcs = {f"{int(c, 16):08x}": 1 for c, what in CPP_BLOB.findall(blobs)
                if re.fullmatch(r"0x[0-9a-fA-F]+", c or "") and int(c, 16) and not what.startswith("Eeprom")}
        file = zips.get(bios, bios)
        entry = {"t": title.strip() or name, "y": "", "m": "", "c": parent, "o": parent or file, "b": 0, "w": 1, "r": list(crcs), "z": file}
        if disk := re.search(r'"([^"]+)"', rest):
            entry["d"] = [[disk[1], "", 1]]
        if inputs := re.search(r"&(\w+)", rest):
            if found := naomi_controls(text, inputs[1]):
                buttons, control, labels = found
                entry["i"] = [2, buttons, "other" if name in NAOMI_SPECIAL else control]
                entry["l"] = labels
        games[name.lower()] = entry
    # Only the BIOS files these games use.
    used = {g.get("z") for g in games.values()}
    out = {n: g for n, g in games.items() if not g["b"] or n in used}
    # Without any controls one of the two files is not what it should be.
    return out if any("i" in g for g in out.values()) else {}


def naomi_controls(text, name):
    """(how many buttons, the control as in the other lists, the names of buttons 1 to 3), or None."""
    m = re.search(r"InputDescriptors\s+" + name + r"\s*=\s*(.*?);", text, re.S)
    if not m:
        return None
    if macro := re.match(r"INPUT_(\d)_BUTTONS?\s*\((.*)\)", m[1], re.S):
        names = dict(enumerate(re.findall(r'"([^"]*)"', macro[2])))
        count, control = int(macro[1]), "joy8way"
    else:
        names = {int(n): label for n, label in re.findall(r'\{\s*NAOMI_BTN(\d)_KEY,\s*"([^"]*)"', m[1])}
        axes = " ".join(re.findall(r'\{\s*"([^"]*)",\s*(?:Full|Half)', m[1])).upper()
        count = len(names)
        control = ("lightgun" if "RELOAD" in m[1] else "wheel" if re.search(r"HANDLE|WHEEL|STEER", axes) else "stick" if "STICK" in axes
                   else "other" if axes or not names else "joy8way")
    return count, control, [names.get(i, "").strip().capitalize() for i in range(3)]


_arcade_cache = {}
_arcade_lock = threading.Lock()


def arcade_list(key, refresh=False):
    """One list, from the downloads folder. Downloaded when missing or when asked to refresh."""
    file, *urls = ARCADE_LISTS[key]
    path = os.path.join(DOWNLOADS, file)
    label = ARCADE_NAMES[key]
    error = None
    if refresh or not os.path.isfile(path):
        try:
            body = b""
            for url in urls:
                request = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
                with urllib.request.urlopen(request, timeout=60) as upstream:
                    piece = upstream.read()
                    expected = upstream.headers.get("Content-Length")
                if expected and int(expected) != len(piece):
                    raise ValueError("the download was cut short")
                body += (b"\n" if body else b"") + piece
            text = body.decode("utf-8", "replace")
            version = ARCADE_VERSIONS.get(key)
            if version and not version[0].search(text[:20000]):
                raise ValueError(f"it is not a {version[1]} list")
            games = list_games(path, text)
            if not games:
                raise ValueError("the file has no games in it")
            old = arcade_cached(path)
            # A copy that lost most of its games is a bad download, not an update.
            if old and len(games) < len(old[1]["games"]) * 0.9:
                raise ValueError(f"it has only {len(games)} games, the saved copy has {len(old[1]['games'])}")
            os.makedirs(DOWNLOADS, exist_ok=True)
            with open(path + ".part", "wb") as f:
                f.write(body)
            os.replace(path + ".part", path)
        except (OSError, ValueError, http.client.HTTPException) as e:
            reason = (e.reason if isinstance(e, urllib.error.URLError)
                      else "the download was cut short" if isinstance(e, http.client.IncompleteRead) else e)
            have = os.path.isfile(path)
            error = (f"The {label} list could not be {'updated' if have else 'downloaded'} ({reason}). "
                     + ("The saved copy is used." if have else "Connect to the internet and click Refresh lists."))
        finally:
            if os.path.exists(path + ".part"):
                os.remove(path + ".part")
    cached = arcade_cached(path)
    if not cached:
        return {"name": label, "error": error or f"The {label} list is missing.", "games": {}}
    out = dict(cached[1])
    if error:
        out["error"] = error
    return out


def list_games(path, text):
    """The games in the text of a list. path: its place in the downloads folder."""
    return (naomi_games if os.path.basename(path) == ARCADE_LISTS["flycast"][0] else arcade_games)(text)


def arcade_cached(path):
    """The parsed list, read again only when the file changes."""
    try:
        info = os.stat(path)
    except OSError:
        return None
    stamp = (info.st_size, info.st_mtime_ns)
    hit = _arcade_cache.get(path)
    if hit and hit[0] == stamp:
        return hit
    with open(path, encoding="utf-8", errors="replace") as f:
        text = f.read()
    games = list_games(path, text)
    data = {"name": "", "saved": time.strftime("%Y-%m-%d", time.localtime(info.st_mtime)), "games": games,
            # In a list that ends in the middle, a missing game proves nothing.
            "complete": bool(re.search(r"</(datafile|mame)>\s*$|\bInputDescriptors\s+\w+\s*=", text))}
    _arcade_cache[path] = (stamp, data)
    return _arcade_cache[path]


def arcade_lists(refresh=False):
    with _arcade_lock:
        out = {}
        for key in ARCADE_LISTS:
            data = arcade_list(key, refresh)
            out[key] = {**data, "name": ARCADE_NAMES[key]}
        return out


_names_lock = threading.Lock()
# What each repository has at its top, for an hour: GitHub answers only 60 questions an hour, and three lists start with this one.
_names_top = {}


def logo_names(repo, kind=None):
    """The .png names in a libretro-thumbnails repository's Named_Logos, or in the folder of a kind of pictures, or None. An old saved copy
    is used when a new one cannot be had."""
    path = os.path.join(DOWNLOADS, f"picture-names-{kind}-{repo}.json" if kind else f"logo-names-{repo}.json")
    with _names_lock:
        try:
            with open(path, encoding="utf-8") as f:
                saved = json.load(f)
            if time.time() - os.path.getmtime(path) < THUMBS_NAMES_AGE:
                return saved
        except (OSError, ValueError):
            saved = None
        try:
            asked, top = _names_top.get(repo, (0, None))
            if not top or time.time() - asked > 3600:
                top = github_tree(repo, "master")
                _names_top[repo] = (time.time(), top)
            sha = next(t["sha"] for t in top if t["path"] == PICTURE_KINDS.get(kind, "Named_Logos"))
            names = [t["path"][:-4] for t in github_tree(repo, sha) if t["path"].lower().endswith(".png")]
            if not names:
                raise ValueError("no logos")
            os.makedirs(DOWNLOADS, exist_ok=True)
            save_json(path, names)
            return names
        except (OSError, ValueError, KeyError, StopIteration, TypeError, http.client.HTTPException):
            return saved


def github_tree(repo, sha):
    request = urllib.request.Request(f"{THUMBS_TREE}/{repo}/git/trees/{sha}", headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(request, timeout=20) as r:
        return json.loads(r.read())["tree"]


def save_json(path, data):
    """Written beside the old file first, so a copy cut short never takes its place."""
    try:
        with open(path + ".part", "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(path + ".part", path)
    finally:
        if os.path.exists(path + ".part"):
            os.remove(path + ".part")


def title_key(title):
    """A title without what differs between lists: brackets, accents, punctuation, "and", and the place of "The"."""
    t = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode().lower()
    t = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", t).strip()
    t = re.sub(r"^(.*?), (?:the|a|an)\b", r"\1", t)
    t = re.sub(r"^(?:the|a|an) ", "", t)
    return re.sub(r"[^a-z0-9]+", "", re.sub(r"\band\b", " ", t))


_launchbox = {}
_launchbox_lock = threading.Lock()


def launchbox_list():
    """The ready-made list, read once when it is first needed, or None: the page works without it."""
    with _launchbox_lock:
        if "list" not in _launchbox:
            _launchbox["list"] = None
            try:
                # Some self-built Pythons on Linux come without lzma.
                import lzma
                with lzma.open(LAUNCHBOX_FILE, "rt", encoding="utf-8") as f:
                    data = json.load(f)
                if data["version"] == LAUNCHBOX_VERSION:
                    _launchbox["list"] = data
            except Exception as e:
                print(f"LaunchBox's list could not be read: {e!r}")
        return _launchbox["list"]


def launchbox_status():
    """ratings: system -> [number of rated games, their average of 100], for the combined score."""
    data, ratings = launchbox_list(), {}
    for system, s in (data["systems"] if data else {}).items():
        scores = [g["r"] * 20 for g in s["games"] if g.get("r") and g.get("v", 0) >= LAUNCHBOX_VOTES]
        if scores:
            ratings[system] = [len(scores), round(sum(scores) / len(scores), 2)]
    return {"ready": bool(data), "date": data["date"] if data else "", "ratings": ratings}


# LaunchBox's words for the regions in a game's name.
REGIONS = {"usa": ("North America", "United States"), "world": ("World", ""), "europe": ("Europe", "United Kingdom"), "japan": ("Japan",)}


def launchbox_find(games):
    """Info for the page's games: {id, system, titles, covers}. Titles are tried in order; for arcade a title can be a set name. With covers
    the answer has c: [kind, region, file] for each picture that can be the game's cover, its own region first within a kind. With spines it
    has s: the files of its box spines, its own region first. One of a region the game is not from is left out: it can have another name on it."""
    index = launchbox_list()
    if not index:
        return {"ready": False, "games": {}}
    out = {}
    for g in games:
        for system in {"gb": ("gb", "gbc"), "gbc": ("gbc", "gb")}.get(g.get("system"), (g.get("system"),)):
            data = index["systems"].get(system)
            at = launchbox_place(data, g["titles"]) if data else None
            if at is None:
                continue
            game = dict(data["games"][at])
            regions = [r for t in g["titles"] for r in REGIONS if re.search(rf"\([^)]*\b{r}\b", t, re.I)] + ["usa", "world", "europe"]
            wanted = [name for r in regions for name in REGIONS[r]]
            covers = game.pop("c", [])
            if g.get("covers"):
                kinds = list(dict.fromkeys(c[0] for c in covers))
                covers = sorted(covers, key=lambda c: (kinds.index(c[0]), wanted.index(c[1]) if c[1] in wanted else len(wanted)))
                game["c"] = [c for c in covers if LAUNCHBOX_LOGO.fullmatch(f"/launchbox/logo/{c[2]}")]
            spines = sorted((s for s in game.pop("s", []) if s[0] in wanted), key=lambda s: wanted.index(s[0]))
            spines = [f for _, f in spines if LAUNCHBOX_LOGO.fullmatch(f"/launchbox/logo/{f}")]
            if g.get("spines") and spines:
                game["s"] = spines[:4]
            logos = sorted(game.pop("l", []), key=lambda x: wanted.index(x[0]) if x[0] in wanted else len(wanted))
            files = [f for _, f in logos if LAUNCHBOX_LOGO.fullmatch(f"/launchbox/logo/{f}")]
            if files:
                game["l"] = files[:4]
            out[str(g.get("id"))] = game
            break
    return {"ready": True, "games": out}


def launchbox_place(data, titles):
    for t in titles:
        if (at := data.get("sets", {}).get(t.lower())) is not None:
            return at
    for t in titles:
        # "Buggy Boy/Speed Buggy" is one of the two in most lists. A date, "(2006/10/23 MASTER VER.)", is no list of names, and a
        # number is a name only when it is the whole title ("1942").
        parts = [p for p in re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", t).split("/") if not p.strip().isdigit()]
        for part in (t, *parts):
            if (at := data["names"].get(title_key(part) or " ")) is not None:
                return at
    return None


def volume_fs(root):
    """How the drive is formatted ("FAT32", "exFAT", "NTFS", ...), or "" when that cannot be read."""
    if os.name == "nt":
        import ctypes
        name = ctypes.create_unicode_buffer(261)
        return name.value if ctypes.windll.kernel32.GetVolumeInformationW(root, None, 0, None, None, None, name, 261) else ""
    import subprocess
    try:
        return mounted_fs(subprocess.run(["mount"], capture_output=True, text=True, timeout=5).stdout, os.path.realpath(root))
    except (OSError, ValueError, subprocess.SubprocessError):
        return ""


def mounted_fs(mounts, root):
    """The format of root in the output of "mount": "dev on /path type vfat (rw)" on Linux, "dev on /path (msdos, local)" on macOS.
    Neither tells FAT16 and FAT32 apart: both are called FAT32 here."""
    for line in mounts.splitlines():
        m = re.fullmatch(r".+? on (.+) type (\S+) \(.*\)", line) or re.fullmatch(r".+? on (.+) \(([^,)]+).*\)", line)
        if m and m[1] == root:
            return {"vfat": "FAT32", "msdos": "FAT32", "exfat": "exFAT", "ntfs": "NTFS", "ntfs3": "NTFS"}.get(m[2], m[2])
    return ""


def drives():
    """Drives and mounted volumes with their label and free space, so the page can show how full the chosen USB is.
    The page matches its folder's name (a drive letter such as "E:\\" or the volume label) against these."""
    found = []
    if os.name == "nt":
        import ctypes
        k = ctypes.windll.kernel32
        mask = k.GetLogicalDrives()
        for i in range(26):
            if not mask & (1 << i):
                continue
            root = f"{chr(65 + i)}:\\"
            # 2 removable, 3 fixed, 4 network, 5 CD, 6 RAM disk. CD drives without a disc would ask Windows to wait.
            if k.GetDriveTypeW(root) not in (2, 3):
                continue
            label = ctypes.create_unicode_buffer(261)
            if not k.GetVolumeInformationW(root, label, 261, None, None, None, None, 0):
                continue
            found.append((root, label.value))
    else:
        user = os.environ.get("USER", "")
        for base in ("/Volumes", f"/media/{user}", "/media", f"/run/media/{user}", "/mnt"):
            try:
                names = sorted(os.listdir(base))
            except OSError:
                continue
            found += [(os.path.join(base, n), n) for n in names if os.path.ismount(os.path.join(base, n))]
    out = []
    for root, label in found:
        try:
            usage = shutil.disk_usage(root)
        except OSError:
            continue
        out.append({"root": root, "label": label, "free": usage.free, "total": usage.total, "fs": volume_fs(root)})
    return out


def usb_roots():
    """Folders where a USB can be: drive roots on Windows, mounted volumes elsewhere. Network drives and CD drives are left out."""
    test = os.environ.get(TEST_ROOTS_ENV)
    if test is not None:
        return [r for r in test.split(os.pathsep) if r]
    if os.name == "nt":
        import ctypes
        k = ctypes.windll.kernel32
        mask = k.GetLogicalDrives()
        return [f"{chr(65 + i)}:\\" for i in range(26) if mask & (1 << i) and k.GetDriveTypeW(f"{chr(65 + i)}:\\") in (2, 3)]
    import glob
    return sorted(set(glob.glob("/Volumes/*") + glob.glob("/media/*/*") + glob.glob("/media/*") + glob.glob("/run/media/*/*")))


# Folders Windows and macOS put on a stick that the browser may or may not list.
MATCH_SKIP = {"system volume information", "$recycle.bin", ".trashes", ".spotlight-v100", ".fseventsd"}


def match_usb(entries):
    """Free space of the one drive whose top folder looks exactly like the page's listing (also an empty one), or None. Read only: Chrome names a
    drive root "\\" (no letter, no label), so the page sends what it sees there: names, and the size of each file."""
    want = {}
    for e in entries:
        name, size = e.get("name"), e.get("size")
        if not isinstance(name, str) or not name or (size is not None and (not isinstance(size, int) or size < 0)):
            return None
        if name.lower() not in MATCH_SKIP:
            want[name.lower()] = size
    found = []
    for root in usb_roots():
        try:
            have = {}
            with os.scandir(root) as it:
                for d in it:
                    if d.name.lower() in MATCH_SKIP:
                        continue
                    have[d.name.lower()] = None if d.is_dir(follow_symlinks=False) else d.stat(follow_symlinks=False).st_size
            if have != want:
                continue
            usage = shutil.disk_usage(root)
        except OSError:
            continue
        real = os.path.realpath(root)
        if all(real != f["path"] for f in found):
            found.append({"path": real, "root": root, "free": usage.free, "total": usage.total})
    if len(found) != 1:
        return None
    f = found[0]
    way, kiosk = buttons_and_kiosk(f["root"])
    return {"root": f["root"], "free": f["free"], "total": f["total"], "fs": volume_fs(f["root"]), "kitCfg": kit_cfg_size(f["root"]), "buttons": way, "kiosk": kiosk,
            "arcadeFresh": arcade_fresh(f["root"]), "arcadeKeys": arcade_keys(f["root"])}


class AdbError(Exception):
    """What went wrong with the cable, in words for the page."""


class AdbFull(AdbError):
    """The stick in the cabinet has no space for it."""


ADB = {"serial": "", "stick": ""}
ADB_LOCK = threading.RLock()
ADB_LOST = "The cabinet does not answer any more. Check the cable, then try again."


def adb_command():
    """The adb program on this computer as a list, or None. It is not part of the manager and never downloaded."""
    if test := os.environ.get(TEST_ADB_ENV):
        return json.loads(test)
    if found := shutil.which("adb"):
        return [found]
    places = []
    if local := os.environ.get("LOCALAPPDATA"):
        places += [os.path.join(local, "Android", "Sdk", "platform-tools", "adb.exe"), os.path.join(local, "Microsoft", "WinGet", "Links", "adb.exe")]
        packages = os.path.join(local, "Microsoft", "WinGet", "Packages")
        if os.path.isdir(packages):
            places += [os.path.join(packages, n, "platform-tools", "adb.exe") for n in os.listdir(packages) if n.startswith("Google.PlatformTools")]
    home = os.path.expanduser("~")
    places += [os.path.join(home, "Library", "Android", "sdk", "platform-tools", "adb"), os.path.join(home, "Android", "Sdk", "platform-tools", "adb")]
    return next(([p] for p in places if os.path.isfile(p)), None)


def adb_run(*args, timeout=30, serial=None):
    """Runs adb and gives what it printed, as bytes."""
    command = adb_command()
    if not command:
        raise AdbError("adb was not found on this computer.")
    try:
        done = subprocess.run([*command, *(["-s", serial] if serial else []), *args], stdin=subprocess.DEVNULL, capture_output=True, timeout=timeout,
                              creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired:
        raise AdbError(ADB_LOST) from None
    except OSError as e:
        raise AdbError(f"adb could not be started: {e.strerror or e}") from None
    return done.returncode, done.stdout


def adb_shell(line, **more):
    code, out = adb_run("shell", line, serial=ADB["serial"], **more)
    return code, out.decode("utf-8", "replace").replace("\r\n", "\n")


def adb_path(path):
    """True for a path inside the stick: no way out of it, and nothing a file name on a FAT stick cannot have."""
    return isinstance(path, str) and 0 < len(path) <= 400 and not re.search(r'[\x00-\x1f\\:*?"<>|]', path) \
        and all(p and p.strip(". ") for p in path.split("/"))


def adb_status():
    """Looks for a cabinet. state: none (no adb), nodevice, unauthorized, offline, nostick, or ready with the stick's id and its space."""
    with ADB_LOCK:
        ADB.update(serial="", stick="")
        command = adb_command()
        if not command:
            return {"state": "none"}
        try:
            # On its own: the helper that adb starts stays, and would keep this program's output open.
            subprocess.run([*command, "start-server"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=20,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except (OSError, subprocess.SubprocessError):
            return {"state": "none"}
        devices = [line.split("\t") for line in adb_run("devices")[1].decode("utf-8", "replace").splitlines() if "\t" in line]
        state = "nodevice"
        for serial, how in devices:
            if how.strip() != "device":
                state = "unauthorized" if "unauthorized" in how else "offline" if state == "nodevice" else state
                continue
            ADB["serial"] = serial
            # A phone has no stick with a Pegasus menu, so it is never taken for the cabinet.
            found = [d for d in adb_shell('for d in /storage/*-*; do [ -f "$d/pegasus-frontend/themes/oneup/theme.qml" ] && echo "$d"; done')[1].split("\n") if ADB_STICK.fullmatch(d)]
            if len(found) == 1:
                ADB["stick"] = found[0]
                space = re.findall(r"\d+", adb_shell(f"stat -f -c '%S %b %a' {found[0]}")[1])
                size, total, free = map(int, space) if len(space) == 3 else (0, 0, 0)
                return {"state": "ready", "stick": found[0].rpartition("/")[2], **({"free": size * free, "total": size * total} if total else {})}
            state, ADB["serial"] = "nostick", ""
        return {"state": state}


def adb_root(stick):
    """The stick's folder on the cabinet, when it is the one the status found."""
    if not ADB["stick"] or ADB["stick"].rpartition("/")[2] != stick:
        raise AdbError(ADB_LOST)
    return ADB["stick"]


def adb_tree(stick):
    """Every file and folder of the stick: [path, size, time], size None for a folder."""
    with ADB_LOCK:
        root = adb_root(stick)
        out = adb_shell(f"cd {root} && find . -exec stat -c '%F|%s|%Y|%n' {{}} +", timeout=60)[1]
    files = []
    for line in out.split("\n"):
        kind, _, rest = line.partition("|")
        size, _, rest = rest.partition("|")
        when, _, name = rest.partition("|")
        if size.isdigit() and name.startswith("./") and "\ufffd" not in name:
            files.append([name[2:], None if kind == "directory" else int(size), int(when) if when.isdigit() else 0])
    if not files:
        raise AdbError(ADB_LOST)
    return files


def adb_read(stick, path):
    with ADB_LOCK:
        file, serial = shlex.quote(f"{adb_root(stick)}/{path}"), ADB["serial"]
    # Side by side: the page asks for several pictures at once. The size comes first, so an answer that is cut short is noticed: exec-out tells nothing.
    out = adb_run("exec-out", f"[ -f {file} ] && stat -c %s {file} && [ $(stat -c %s {file}) -le {ADB_READ_LIMIT} ] && cat {file}", serial=serial, timeout=60)[1]
    size, _, body = out.partition(b"\n")
    if not size.strip().isdigit():
        raise AdbError(f"{path} could not be read from the cabinet.")
    if int(size) > ADB_READ_LIMIT:
        raise AdbError(f"{path} is too large to read over the cable.")
    if len(body) != int(size):
        raise AdbError(ADB_LOST)
    return body


def adb_read_many(stick, paths):
    """Many small files with one command: a line of JSON with their sizes, then the files one after the other. All of them or none."""
    with ADB_LOCK:
        root, serial = adb_root(stick), ADB["serial"]
    line = f"cd {root} && set -- {' '.join(shlex.quote('./' + p) for p in paths)} && stat -c %s \"$@\" && cat \"$@\""
    *sizes, body = adb_run("exec-out", line, serial=serial, timeout=60)[1].split(b"\n", len(paths))
    if len(sizes) != len(paths) or not all(s.strip().isdigit() for s in sizes) or sum(map(int, sizes)) != len(body):
        raise AdbError("The files could not be read from the cabinet.")
    return json.dumps(list(map(int, sizes))).encode() + b"\n" + body


def adb_send(stick, here, files):
    """Writes files, [(path, size, sha256), ...]; the files themselves are "0", "1"... in the folder here. Gives their times and the space that is left.
    All of them go to a folder of their own on the stick first and are compared there. Only when every one is whole they go to their places, in this
    order. One at a time, each file would take three commands and a fifth of a second."""
    with ADB_LOCK:
        root = adb_root(stick)
        part, total = f"{root}/{ADB_PART}", sum(size for _, size, _ in files)
        folders = sorted({path.rpartition("/")[0] for path, _, _ in files})
        ours = [shlex.quote(f"../{path}") for path, _, _ in files]
        names = [str(i) for i in range(len(files))]
        # A large game is on the stick for good before a menu names it.
        steps = [*(["sync"] if total > ADB_LARGE else []), f"mkdir -p {' '.join(shlex.quote(f'../{d}') for d in folders)}",
                 *(f"mv -f {n} {file}" for n, file in zip(names, ours)), f"stat -c 'saved %s %Y' {' '.join(ours)}", "stat -f -c 'free %S %a' .."]
        for name, text in (("sums", "".join(digest + "\n" for _, _, digest in files)),
                           ("run", f'[ "$(sha256sum {" ".join(names)} | cut -c1-64)" = "$(cat sums)" ] || {{ echo bad; exit; }}\n' + " &&\n".join(steps) + "\n")):
            with open(os.path.join(here, name), "wb") as f:
                f.write(text.encode())
        with open(os.path.join(here, "run"), "rb") as f:
            run = hashlib.sha256(f.read()).hexdigest()
        # The menu file must still be there: else the stick was changed or taken out, and the folders would be made somewhere else.
        made = adb_shell(f"[ -f {root}/pegasus-frontend/themes/oneup/theme.qml ] && rm -rf {part} && mkdir {part} && echo made && stat -f -c 'free %S %a' {root}")[1]
        if "made" not in made:
            raise AdbError(ADB_LOST)
        if (free := adb_free(made)) is not None and total + len(files) * ADB_CLUSTER > free:
            adb_shell(f"rm -rf {part}")
            raise AdbFull("The stick in the cabinet is full.")
        # At least a megabyte a second: a slow stick takes about six.
        patient = 300 + (total >> 20)
        pushed = adb_run("push", *(os.path.join(here, n) for n in [*names, "sums", "run"]), f"{part}/", serial=ADB["serial"], timeout=patient)[0] == 0
        out = adb_shell(f'cd {part} && if [ "$(sha256sum < run | cut -c1-64)" = {run} ]; then sh ./run; else echo bad; fi; cd {root} && rm -rf {part}',
                        timeout=patient)[1] if pushed else adb_shell(f"rm -rf {part}")[1]
        saved = re.findall(r"^saved (\d+) (\d+)$", out, re.M)
        if [int(size) for size, _ in saved] != [size for _, size, _ in files]:
            what = files[0][0] if len(files) == 1 else f"{len(files)} files"
            raise AdbError(f"{what} did not arrive whole, so the old {'file stays' if len(files) == 1 else 'files stay'}." if re.search("^bad$", out, re.M)
                           else "The stick in the cabinet did not take the files. It may be full." if pushed and out.strip() else ADB_LOST)
        free = adb_free(out)
        return {"times": [int(when) for _, when in saved], **({} if free is None else {"free": free})}


def adb_free(out):
    """The free space a command told with stat -f ("free <block> <blocks>"), or None."""
    found = re.search(r"^free (\d+) (\d+)$", out, re.M)
    return int(found[1]) * int(found[2]) if found else None


def adb_progress(stick):
    """How many bytes of the group that is on its way are on the stick. Without the lock: the write holds it."""
    sizes = adb_shell(f"cd {adb_root(stick)}/{ADB_PART} && stat -c %s *")[1].split()
    return sum(int(n) for n in sizes if n.isdigit())


def adb_write(stick, files):
    """Writes files, [(path, body), ...]: see adb_send."""
    with tempfile.TemporaryDirectory(prefix="sra-adb-") as here:
        for n, (_, body) in enumerate(files):
            with open(os.path.join(here, str(n)), "wb") as f:
                f.write(body)
        return adb_send(stick, here, [(path, len(body), hashlib.sha256(body).hexdigest()) for path, body in files])


def adb_remove(stick, path):
    """Removes one file, or a folder when it is empty."""
    with ADB_LOCK:
        file = shlex.quote(f"{adb_root(stick)}/{path}")
        if "gone" not in adb_shell(f"if [ -d {file} ]; then rmdir {file}; else rm -f {file}; fi; [ -e {file} ] || echo gone")[1]:
            raise AdbError(f"{path} could not be removed.")


@contextlib.contextmanager
def adb_settings(stick):
    """A copy of RetroArch's settings on the cabinet's stick, in the same folders, for the functions that change a stick in this computer. What they
    changed goes to the cabinet at the end; after an error nothing does."""
    with ADB_LOCK, tempfile.TemporaryDirectory(prefix="sra-adb-") as here:
        root = adb_root(stick)
        os.makedirs(os.path.join(here, "cabinet-kit"))
        try:
            kit = adb_read(stick, "cabinet-kit/kit.txt")
        except AdbError:
            kit = None
        if kit is not None:
            with open(os.path.join(here, "cabinet-kit", "kit.txt"), "wb") as f:
                f.write(kit)
        for parts in BUTTON_DIRS:
            up = "/".join(parts[:-1])
            if "yes" in adb_shell(f"[ -d {root}/{up} ] && echo yes")[1]:
                os.makedirs(os.path.join(here, *parts[:-1]), exist_ok=True)
                adb_run("pull", f"{root}/{up}/{parts[-1]}", os.path.join(here, *parts), serial=ADB["serial"], timeout=60)
                # A file that did not come over would look like one without the user's own lines, and be replaced.
                there = re.findall(r"^(\d+) \./(.+)$", adb_shell(f"cd {root}/{up}/{parts[-1]} && find . -type f -exec stat -c '%s %n' {{}} +")[1], re.M)
                if any(not os.path.isfile(p := os.path.join(here, *parts, *name.split("/"))) or os.path.getsize(p) != int(size) for size, name in there):
                    raise AdbError("RetroArch's settings could not be read from the cabinet.")
        before = whole_folder(here)
        yield here
        after = whole_folder(here)
        files = [(path, body) for path, body in after.items() if before.get(path) != body]
        # Together, so the emulators never differ. Only very many, such as the coins of the first time, go in several groups.
        for n in range(0, len(files), ADB_FILES):
            adb_write(stick, files[n:n + ADB_FILES])
        for path in before.keys() - after.keys():
            adb_remove(stick, path)


def whole_folder(folder):
    """{path with slashes: bytes} of every file in it."""
    files = {}
    for up, _, names in os.walk(folder):
        for name in names:
            with open(os.path.join(up, name), "rb") as f:
                files[os.path.relpath(f.name, folder).replace(os.sep, "/")] = f.read()
    return files


def adb_kiosk(stick, on=None):
    """How the buttons in a game are set, for the page. on: switches kiosk mode, in RetroArch's settings of every emulator. Only its own lines change."""
    with adb_settings(stick) as here:
        way, kiosk = buttons_and_kiosk(here)
        if on is not None and way is not None and kiosk != on:
            if way == "none":
                raise AdbError("The buttons in a game are not set by this manager yet. Write to the stick once in this computer, then it works over the cable too.")
            for path in button_files(here):
                set_lines(path, {k: v for k, v in button_lines(way, on).items() if k in ("input_menu_toggle_gamepad_combo", "input_menu_toggle_btn")})
            if buttons_and_kiosk(here) != (way, on):
                raise AdbError("The settings of RetroArch on the stick are not as expected, so nothing was changed in them.")
            kiosk = on
        return {"buttons": way, "kiosk": kiosk, "arcadeFresh": arcade_fresh(here), "arcadeKeys": arcade_keys(here)}


def adb_restart(stick):
    """Starts the menu again so that it shows what was written. Not while something else, such as a game, is in front: then False."""
    with ADB_LOCK:
        adb_root(stick)
        adb_shell("sync", timeout=300)
        if PEGASUS not in adb_shell("dumpsys window | grep mCurrentFocus")[1]:
            return False
        adb_shell(f"am force-stop {PEGASUS}; sleep 1; am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n {PEGASUS}/.MainActivity")
        return True


def kit_cfg_size(root):
    """Size of the kit's retroarch.cfg on the stick, or None. Chrome hides .cfg files from web pages, so the page has to ask."""
    path = os.path.join(root, "cabinet-kit", "retroarch.cfg")
    try:
        return os.path.getsize(path) if os.path.isfile(path) else None
    except OSError:
        return None


# The buttons in a game. RetroArch reads one small settings file per emulator from the stick, on top of the kit's own, so the kit's files stay as they
# are and a cabinet that has the kit already follows the stick. The names are the emulators' own (their library_name).
BUTTON_CORES = ("Genesis Plus GX", "PicoDrive", "Snes9x", "FCEUmm", "Gambatte", "mGBA", "FinalBurn Neo", "MAME 2003-Plus", "MAME 2010",
                "Stella 2014", "PCSX-ReARMed", "Flycast")
KIT_13 = 202612191
BUTTON_DELAY = "input_hotkey_block_delay"
# Arcade games start fresh, with both ways: Galaga's start button is dead once RetroArch has loaded the state it saved at the last exit.
ARCADE_CORES = ("FinalBurn Neo", "MAME 2003-Plus", "MAME 2010")
ARCADE_FRESH = ("savestate_auto_load", "false")
# Our way in arcade games: 2P is the coin and 1P only starts. On one button both come in the same instant, and Galaga then takes neither.
# "num8" is what the helper app sends for 2P; 200 is no button of the cabinet, so 1P is no coin any more.
ARCADE_COIN = {"input_player1_select": "num8", "input_player1_select_btn": "200"}
# MAME 2003-Plus reads a keyboard beside the RetroPad, and the helper app sends player 2 as the keys 1 to 8. There 5 and 6 are coins, so every shot
# of player 2 was a credit too. The app also presses F2 each minute, for RetroArch's snapshot, and F2 is the service switch: the game went to its test menu.
# FinalBurn Neo opens the test menu when Start is held, and Ms. Pac-Man then gives a credit. "None" turns that off.
ARCADE_OPTIONS = {"MAME 2003-Plus": {"mame2003-plus_input_interface": "retropad"}, "FinalBurn Neo": {"fbneo-diagnostic-input": "None"}}
# 2P is the coin and also player 2's start. In games that leave the RetroPad's Y free that button is a coin too, for both players, so one player can
# add credits alone. 96 is player 1's button for Y, "num5" player 2's key. These lines go in a settings file of the game itself.
GAME_COIN = {"input_player1_select_btn": "96", "input_player2_select": "num5"}
COIN_EMUS = {"fbneo": "FinalBurn Neo", "mame2003plus": "MAME 2003-Plus", "mame2010": "MAME 2010"}
# RetroArch's snapshot of Mushihime-sama is 143 MB and the cabinet has 1 GB. Measured on a cabinet on 2026-12-31: the game froze for 1 to 2 seconds at
# each one (every minute) and needed 15 seconds to quit. Without snapshots it runs at 60 and quits in 1. Arcade games start fresh, so none is missed.
NO_SNAPSHOT = {"input_save_state": "nul", "savestate_auto_save": "false"}
NO_SNAPSHOT_GAMES = {"fbneo": {"mushisam", "mushisama", "mushisamb"}}
# cabinet-kit/config is copied to the second place when the kit is set up; files that are there already are not replaced then.
BUTTON_DIRS = (("cabinet-kit", "config"), ("Android", "data", "com.retroarch", "files", "config"))


# Kiosk mode, for kids: nothing opens RetroArch's menu in a game. 201 and 202 are no buttons of the cabinet, and still tell which size it is.
KIOSK_BUTTON = {"ours19": "201", "ours17": "202", "kit": "nul"}


def button_lines(way, kiosk=False):
    """The settings of one way: "kit" (hold 1P for the menu), or "ours19" / "ours17" (1P + red for the menu, no second press to quit).
    1P is button 108. Red is 99 on the 19-inch cabinet and 96 on the 17-inch one. 1P is also the coin and start button: RetroArch turns those off
    while it is held for the menu, and the kit's 5 frames are too short for a coin. After 30 frames a tap still counts (tested with Galaga)."""
    if way == "kit":
        values = ("7", "nul", "nul", "true")
    else:
        values = ("0", "108", {"ours19": "99", "ours17": "96"}[way], "false")
    if kiosk:
        # The button that is held for it stays as it is: leaving a game works as before.
        values = ("0", values[1], KIOSK_BUTTON[way], values[3])
    keys = ("input_menu_toggle_gamepad_combo", "input_enable_hotkey_btn", "input_menu_toggle_btn", "quit_press_twice")
    return {**dict(zip(keys, values)), "notification_show_config_override_load": "false", **({} if way == "kit" else {BUTTON_DELAY: "30"})}


def file_lines(path, way, kiosk=False):
    """The settings of one way for one emulator's file."""
    lines = button_lines(way, kiosk)
    if os.path.basename(path)[:-4] in ARCADE_CORES:
        lines.update([ARCADE_FRESH])
        if way != "kit":
            lines.update(ARCADE_COIN)
    return lines


def config_dirs(root):
    """The places for RetroArch's settings. The second one is only there once the kit was set up with this stick."""
    dirs = [os.path.join(root, *BUTTON_DIRS[0])]
    if os.path.isdir(os.path.join(root, *BUTTON_DIRS[1][:-1])):
        dirs.append(os.path.join(root, *BUTTON_DIRS[1]))
    return dirs


def button_files(root):
    """The settings files, by place."""
    return [os.path.join(d, core, core + ".cfg") for d in config_dirs(root) for core in BUTTON_CORES]


def write_whole(path, data):
    """Written beside the old file first, so the file is complete or not changed."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    tmp = path + ".tmp"
    try:
        with open(tmp, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except OSError:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise


# Flycast's settings for the games in ROMs/naomi, measured on a cabinet on 2026-12-30: 5 to 15 % faster. RetroArch takes the file that is named
# after the games' folder, so the settings for Dreamcast games stay as they are.
NAOMI_OPT = os.path.join(DATA, "naomi.opt")


def write_naomi(root):
    """Put the faster settings on the stick, and return how many files were new. A file that is there stays: it may have the user's own changes."""
    with open(NAOMI_OPT, "rb") as f:
        data = f.read().replace(b"\r\n", b"\n")
    new = 0
    for d in config_dirs(root):
        path = os.path.join(d, "Flycast", "naomi.opt")
        if os.path.isfile(path) and os.path.getsize(path):
            continue
        write_whole(path, data)
        with open(path, "rb") as f:
            if f.read() != data:
                raise OSError("the settings read back differently")
        new += 1
    return new


def read_cfg(path):
    """The lines of a settings file; none when it is not there."""
    try:
        with open(path, encoding="utf-8", errors="surrogateescape") as f:
            return f.read().splitlines()
    except FileNotFoundError:
        return []


def cfg_key(line):
    return line.split("=", 1)[0].strip() if "=" in line else None


def buttons_on(root):
    """The way every emulator on this stick is set to, "none" when they are not set (all the same), or None: no kit 1.3 or newer here."""
    return buttons_and_kiosk(root)[0]


def buttons_and_kiosk(root):
    """The same, and whether kiosk mode is on."""
    try:
        with open(os.path.join(root, "cabinet-kit", "kit.txt"), encoding="utf-8", errors="replace") as f:
            version = re.match(r"\d+", f.read(64).strip())
        if not version or int(version[0]) < KIT_13:
            return None, False
        files = [(p, {cfg_key(x): x.split("=", 1)[1].strip().strip('"') for x in read_cfg(p) if cfg_key(x)}) for p in button_files(root)]
    except OSError:
        return None, False
    for kiosk in (False, True):
        for way in ("ours19", "ours17", "kit"):
            if all(have.get(k) == v for p, have in files for k, v in file_lines(p, way, kiosk).items() if k != ARCADE_FRESH[0]):
                return way, kiosk
    return "none", False


def arcade_fresh(root):
    """Whether every arcade emulator on this stick starts its games fresh."""
    key, value = ARCADE_FRESH
    try:
        return all(f'{key} = "{value}"' in read_cfg(p) for p in button_files(root) if os.path.basename(p)[:-4] in ARCADE_CORES)
    except OSError:
        return False


def option_files(root):
    """(file, settings) of the arcade emulators' own options, by place."""
    return [(os.path.join(d, core, core + ".opt"), want) for d in config_dirs(root) for core, want in ARCADE_OPTIONS.items()]


def has_lines(path, want):
    lines = read_cfg(path)
    return all(f'{k} = "{v}"' in lines for k, v in want.items())


def arcade_keys(root):
    """Whether the arcade emulators' own options are set, so player 2's buttons are no coins."""
    try:
        return all(has_lines(p, want) for p, want in option_files(root))
    except OSError:
        return False


def set_lines(path, want, drop=()):
    """Put these settings in a file. Its other lines stay, but for the ones to drop."""
    text = "\n".join([x for x in read_cfg(path) if cfg_key(x) not in {*want, *drop}] + [f'{k} = "{v}"' for k, v in want.items()]) + "\n"
    write_whole(path, text.encode("utf-8", "surrogateescape"))


def write_buttons(root, way, kiosk=False):
    """Set every emulator to this way. Other lines in a file stay. Each file is complete or not changed."""
    for path in button_files(root):
        set_lines(path, file_lines(path, way, kiosk), (BUTTON_DELAY, *ARCADE_COIN))
    for path, want in option_files(root):
        set_lines(path, want)
    if buttons_and_kiosk(root) != (way, kiosk) or not arcade_fresh(root) or not arcade_keys(root):
        raise OSError("the settings read back differently")


def coin_games(games):
    """True for what write_coins takes."""
    return isinstance(games, dict) and all(
        emu in COIN_EMUS and isinstance(names, dict) and len(names) <= 5000
        and all(re.fullmatch(r"[a-z0-9_]{1,32}", n) and isinstance(on, bool) for n, on in names.items()) for emu, names in games.items())


def write_coins(root, games):
    """games: {emulator: {game: True for a coin on the free button, False for none}}. Returns how many games changed. A game that is not named
    keeps its file, and so do the user's own lines."""
    changed = set()
    for d in config_dirs(root):
        for emu, names in games.items():
            for name, coin in names.items():
                path = os.path.join(d, COIN_EMUS[emu], name + ".cfg")
                if has_lines(path, GAME_COIN) == coin:
                    continue
                if coin:
                    set_lines(path, GAME_COIN)
                    if not has_lines(path, GAME_COIN):
                        raise OSError("the settings read back differently")
                else:
                    rest = [x for x in read_cfg(path) if cfg_key(x) not in GAME_COIN]
                    if any(x.strip() for x in rest):
                        write_whole(path, ("\n".join(rest) + "\n").encode("utf-8", "surrogateescape"))
                    else:
                        os.remove(path)
                changed.add((emu, name))
    return len(changed)


def write_no_snapshots(root, games):
    """games: as for write_coins. Turns RetroArch's snapshots off for the games in NO_SNAPSHOT_GAMES, and returns how many games changed.
    A game that has a settings file keeps it: it may have the user's own changes."""
    changed = set()
    for d in config_dirs(root):
        for emu, names in games.items():
            for name in NO_SNAPSHOT_GAMES.get(emu, set()) & names.keys():
                path = os.path.join(d, COIN_EMUS[emu], name + ".cfg")
                if os.path.isfile(path) and os.path.getsize(path):
                    continue
                set_lines(path, NO_SNAPSHOT)
                if not has_lines(path, NO_SNAPSHOT):
                    raise OSError("the settings read back differently")
                changed.add((emu, name))
    return len(changed)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows, address reuse would let two copies share the port silently.
    # Elsewhere it only allows an immediate restart.
    allow_reuse_address = os.name != "nt"


def url(port):
    return f"http://localhost:{port}/"


def version():
    """The same for two copies with the same server and the same page. The page is read now, as a running copy also serves the page of now."""
    with open(os.path.join(APP, "index.html"), "rb") as f:
        return hashlib.sha256(CODE + f.read()).hexdigest()[:16]


def answers(port):
    """True when a program listens on this port. On Windows a port can be taken twice without an error, when the other program
    listens on all addresses or only on ::1, and then "localhost" in the browser may lead to that one."""
    for host in ("127.0.0.1", "::1"):
        try:
            socket.create_connection((host, port), timeout=0.2).close()
            return True
        except OSError:
            pass
    return False


def running(port):
    """What is on a port that is in use: "same" for a copy like this one, "other" for another version of this manager, None for
    another program."""
    def ask(path):
        c = http.client.HTTPConnection("127.0.0.1", port, timeout=2)
        try:
            c.request("GET", path, headers={"Host": f"localhost:{port}"})
            r = c.getresponse()
            return r.status, r.read(1 << 16)
        finally:
            c.close()
    try:
        status, body = ask("/about")
        if status == 200:
            try:
                about = json.loads(body)
            except ValueError:
                about = None
            if isinstance(about, dict) and about.get("app") == NAME:
                return "same" if about.get("version") == version() else "other"
        # Copies from before /about are known by their page.
        status, body = ask("/")
        return "other" if status == 200 and b"<title>SonicRetroARCH" in body else None
    except (OSError, http.client.HTTPException):
        return None


def find_port():
    """(server, port, None) on the first free port, or (None, port, "same" or "other") when this manager runs already, or
    (None, None, the last error) when no port is free."""
    problem = "in use by another program"
    for port in PORTS:
        if not answers(port):
            try:
                return Server((BIND, port), Handler), port, None
            except OSError as e:
                problem = e
        if found := running(port):
            return None, port, found
    return None, None, problem


def use_system_certificates():
    """Python from python.org has no certificates on a Mac until an extra step is run. Use the system's."""
    context = ssl.create_default_context()
    if sys.platform == "darwin" and not context.get_ca_certs() and os.path.isfile("/etc/ssl/cert.pem"):
        context.load_verify_locations("/etc/ssl/cert.pem")
        urllib.request.install_opener(
            urllib.request.build_opener(urllib.request.HTTPSHandler(context=context))
        )


def find_browser():
    """Command that opens Chrome, Edge or Chromium, or None."""
    if os.name == "nt":
        for base in ("ProgramFiles", "ProgramFiles(x86)", "LocalAppData"):
            for exe in (r"Google\Chrome\Application\chrome.exe", r"Microsoft\Edge\Application\msedge.exe"):
                path = os.path.join(os.environ.get(base, ""), exe)
                if os.path.isfile(path):
                    return [path]
    elif sys.platform == "darwin":
        for app in ("Google Chrome", "Microsoft Edge", "Chromium"):
            for folder in ("/Applications", os.path.expanduser("~/Applications")):
                if os.path.isdir(f"{folder}/{app}.app"):
                    return ["open", "-a", f"{folder}/{app}.app"]
    else:
        for name in ("google-chrome", "google-chrome-stable", "microsoft-edge", "microsoft-edge-stable",
                     "chromium", "chromium-browser"):
            if path := shutil.which(name):
                return [path]
    return None


def open_browser(address):
    """The page needs Chrome or Edge, so prefer those over the default browser."""
    if command := find_browser():
        # Its own session, so Ctrl+C here does not close the browser.
        subprocess.Popen([*command, address], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         start_new_session=True)
    else:
        print("Chrome, Edge or Chromium was not found. Other browsers cannot write to the USB.")
        webbrowser.open(address)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit())
    use_system_certificates()
    server, port, found = find_port()
    if found == "other":
        sys.exit(f"Another version of this manager is already running: {url(port)}\n"
                 "Click Shut down on its page, then start this one again.")
    if found == "same":
        print(f"The manager is already running: {url(port)}")
        if "--no-browser" not in sys.argv:
            open_browser(url(port))
        sys.exit()
    if not server:
        sys.exit(f"Could not use any of the ports {PORTS[0]} to {PORTS[-1]} ({found}).\n"
                 "Close programs that may use them, or restart the computer, and try again.")
    if port != PORT:
        print(f"Port {PORT} is in use by another program, so this uses {port}.")
        PORT = port
    print(f"SonicRetroARCH arcade manager: {url(port)}")
    print("Keep this window open while you use it. To stop, click Shut down on the page or press Ctrl+C here.")
    if "--no-browser" not in sys.argv:
        open_browser(url(port))
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
