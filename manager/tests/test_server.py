"""Server tests for the arcade manager. Run from the manager folder: python -m unittest discover tests
Temporary folders go to SONICRETROARCH_TEST_TMP when it is set, else the system's temp folder. manager/downloads is never used."""
import http.client
import io
import json
import lzma
import os
import socket
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.parse
import zipfile
from unittest import mock

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(1, os.path.join(os.path.dirname(sys.path[0]), "tools"))
import make_launchbox  # noqa: E402
import server  # noqa: E402



class Reply:
    """Stands in for an answer from another site."""

    def __init__(self, body=b"", status=200, headers=None):
        self.body, self.status, self.headers = body, status, headers or {}

    def read(self, *_):
        body, self.body = self.body, b""
        return body

    def close(self):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass


class Running(unittest.TestCase):
    """A server on a free port, with a temporary downloads folder."""

    def setUp(self):
        base = os.environ.get("SONICRETROARCH_TEST_TMP")
        if base:
            os.makedirs(base, exist_ok=True)
        folder = tempfile.TemporaryDirectory(dir=base)
        self.addCleanup(folder.cleanup)
        self.folder = folder.name
        self.httpd = server.Server(("127.0.0.1", 0), server.Handler)
        self.port = self.httpd.server_address[1]
        for patch in (
            mock.patch.object(server, "DOWNLOADS", folder.name),
            mock.patch.object(server, "PORT", self.port),
            mock.patch.object(server.Handler, "log_message", lambda *_: None),
        ):
            patch.start()
            self.addCleanup(patch.stop)
        self.loop = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.loop.start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)

    def get(self, path, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        c.request("GET", path, headers=headers or {})
        r = c.getresponse()
        return r.status, r.read(), r

    def put(self, path, body, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        c.request("PUT", path, body, headers or {})
        return c.getresponse().status


class ServerTest(Running):
    def post(self, path, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        c.request("POST", path, headers=headers or {})
        return c.getresponse().status

    def test_page_only_for_this_computer(self):
        self.assertEqual(self.get("/")[0], 200)
        self.assertEqual(self.get("/", {"Host": "example.com"})[0], 403)
        self.assertEqual(self.get("/data/arcade-button-labels.json", {"Host": "example.com"})[0], 403)

    def test_libarchive_wasm_mime_type(self):
        status, body, r = self.get("/vendor/libarchive/libarchive.wasm")
        self.assertEqual(status, 200)
        self.assertEqual(r.getheader("Content-Type"), "application/wasm")
        self.assertTrue(body.startswith(b"\x00asm"))
        status_js, _, r_js = self.get("/vendor/libarchive/libarchive.js")
        self.assertEqual((status_js, r_js.getheader("Content-Type")), (200, "text/javascript"))

    def test_logo_relay_only_for_libretro_logo_names(self):
        asked = []
        with mock.patch.object(server.Handler, "artwork", lambda h, url: (asked.append(url), h.send_error(404))):
            self.get("/thumbs/MAME/Metal%20Slug%202%20-%20Super%20Vehicle-001_II%20(NGM-2410%20~%20NGH-2410).png")
            for bad in ("/thumbs/Evil/x.png", "/thumbs/MAME/x.jpg", "/thumbs/MAME/a%2Fb.png", "/thumbs/MAME/a%5cb.png",
                        "/thumbs/MAME/../x.png", "/thumbs/MAME/x.png?y=1"):
                self.get(bad)
        self.assertEqual(asked, [server.THUMBS_SITE + "/MAME/master/Named_Logos/Metal%20Slug%202%20-%20Super%20Vehicle-001_II%20(NGM-2410%20~%20NGH-2410).png"])

    def test_picture_relay_only_for_libretro_screenshots_and_boxes(self):
        asked = []
        with mock.patch.object(server.Handler, "artwork", lambda h, url: (asked.append(url), h.send_error(404))):
            self.get("/pictures/snaps/MAME/1942%20(set%201).png")
            self.get("/pictures/boxes/FBNeo_-_Arcade_Games/1942.png")
            for bad in ("/pictures/logos/MAME/x.png", "/pictures/snaps/Evil/x.png", "/pictures/snaps/MAME/x.jpg", "/pictures/boxes/MAME/a%2Fb.png",
                        "/pictures/boxes/MAME/a%5cb.png", "/pictures/snaps/MAME/../x.png", "/pictures/snaps/MAME/x.png?y=1",
                        "/thumbs/FBNeo_-_Arcade_Games/x.png"):
                self.assertEqual(self.get(bad)[0], 404, bad)
        self.assertEqual(asked, [server.THUMBS_SITE + "/MAME/master/Named_Snaps/1942%20(set%201).png",
                                 server.THUMBS_SITE + "/FBNeo_-_Arcade_Games/master/Named_Boxarts/1942.png"])

    def test_never_serves_the_downloads_folder_or_other_files(self):
        with open(os.path.join(self.folder, "fbneo-arcade.dat"), "wb") as f:
            f.write(b"<datafile/>")
        for path in ("/downloads/fbneo-arcade.dat", "/server.py", "/../server.py", "/%2e%2e/server.py",
                     "/data/other.json", "/data/../server.py", "/data/%2e%2e%2fserver.py", "/tests/test_server.py"):
            self.assertEqual(self.get(path)[0], 404, path)

    def test_homebrew_games_are_served_whole_and_fit_the_page(self):
        """app/homebrew: every file the list names is there, complete, and its texts fit the control picture."""
        import hashlib
        status, body, _ = self.get("/homebrew/index.json")
        self.assertEqual(status, 200)
        games = json.loads(body)["games"]
        self.assertGreaterEqual(len(games), 2)
        for g in games:
            name = g["file"]
            # Step 3 hides titles with these tags, and the Genesis folder lists these file types.
            self.assertNotRegex(name, r"\((Homebrew|Unl|Aftermarket)", name)
            self.assertRegex(name, r"\.(md|bin|gen|smd)$", name)
            status, rom, _ = self.get("/homebrew/" + name.replace(" ", "%20"))
            self.assertEqual((status, len(rom), hashlib.sha256(rom).hexdigest()), (200, g["size"], g["sha256"]), name)
            self.assertIn(rom[0x100:0x110].decode("ascii").strip(), ("SEGA MEGA DRIVE", "SEGA GENESIS"), name)
            for key in ("logo", "box"):
                status, png, _ = self.get("/homebrew/" + g[key].replace(" ", "%20"))
                self.assertEqual((status, png[:4]), (200, b"\x89PNG"), g[key])
            status, jpg, _ = self.get("/homebrew/" + g["cover"].replace(" ", "%20"))
            self.assertEqual((status, jpg[:3]), (200, b"\xff\xd8\xff"), g["cover"])
            self.assertTrue(g["title"] and g["desc"] and len(g["desc"]) <= 600, name)
            self.assertRegex(g["year"], r"^\d{4}$", name)
            c = g["controls"]
            labels = [c[k] for k in ("joy", "blue", "orange", "red", "joy2", "blue2", "orange2", "red2") if c.get(k)]
            self.assertGreaterEqual(len(labels), 2, name)
            self.assertTrue(all(1 <= len(v) <= 26 for v in labels), name)
            self.assertLessEqual(len(c.get("notes", "")), 320, name)

    def test_data_files_come_from_the_data_folder(self):
        for name in server.DATA_FILES:
            if name == "ratings.json" and not os.path.isfile(os.path.join(server.DATA, name)):
                continue  # made by a separate tool; may not be there yet (see RatingsTest)
            status, body, r = self.get(f"/data/{name}")
            self.assertEqual((status, r.getheader("Content-Type")), (200, "application/json"), name)
            with open(os.path.join(server.DATA, name), "rb") as f:
                self.assertEqual(body, f.read(), name)

    def test_gives_out_no_cabinet_software(self):
        os.makedirs(os.path.join(self.folder, "cabinet-update", "19"))
        for path in ("sonic-cabinet-kit.zip", "cabinet-update/19/SonicUpdate.state"):
            with open(os.path.join(self.folder, *path.split("/")), "wb") as f:
                f.write(b"x")
        for path in ("/kit.zip", "/config.json", "/cabinet-update/19", "/update-recipe/19.bin", "/sonic-cabinet-kit.zip"):
            self.assertEqual(self.get(path)[0], 404, path)
        for path in ("/cabinet-update/19", "/usb/locate", "/usb/kit-files"):
            c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
            self.addCleanup(c.close)
            c.request("POST", path, b"{}", {"Content-Type": "application/json", "Origin": f"http://localhost:{self.port}"})
            self.assertEqual(c.getresponse().status, 404, path)

    def test_shutdown_only_from_the_page(self):
        with mock.patch.object(self.httpd, "shutdown", wraps=self.httpd.shutdown) as stop:
            self.assertEqual(self.post("/shutdown", {"Origin": "https://example.com"}), 403)
            self.assertEqual(self.post("/shutdown", {"Origin": "null"}), 403)
            self.assertEqual(self.post("/other"), 404)
            self.assertEqual(self.get("/shutdown")[0], 404)
            stop.assert_not_called()
            self.assertEqual(self.post("/shutdown", {"Origin": f"http://localhost:{self.port}"}), 200)
            self.loop.join(5)
            self.assertFalse(self.loop.is_alive())

    def test_nothing_can_be_uploaded(self):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        c.request("PUT", "/kit.zip", b"x", {"Origin": f"http://localhost:{self.port}"})
        self.assertNotIn(c.getresponse().status, (200, 201, 204))
        self.assertEqual(os.listdir(self.folder), [])


DAT = b"""<?xml version="1.0"?>
<datafile>
	<game name="neogeo" isbios="yes"><description>Neo Geo</description><rom name="sp-s2.sp1" size="4" crc="9036D879"/></game>
	<game name="mslug" romof="neogeo"><description>Metal Slug &amp; Co</description><year>1996</year><manufacturer>Nazca</manufacturer>
		<rom name="201-p1.p1" size="4" crc="08d8daa5"/><rom name="sp-s2.sp1" merge="sp-s2.sp1" size="4" crc="9036d879"/><rom name="x" size="4" status="nodump"/>
		<driver status="good"/></game>
	<game name="broken"><description>Broken</description><rom name="a" size="1" crc="00000001"/><driver status="preliminary"/></game>
</datafile>
"""
# Cut short like the real MAME 2003-Plus list.
XML = b"""<?xml version="1.0"?>
<mame>
	<game name="robotron"><description>Robotron</description><rom name="a" size="1" crc="66c7d3ef"/><input players="1" control="doublejoy8way"/><driver status="good"/></game>
	<game name="robotryo" cloneof="robotron" romof="robotron"><description>Robotron (Yellow)</description><rom name="a" merge="a" size="1" crc="66c7d3ef"/><input players="1" control="doublejoy8way"/><driver status="good"/></game>
	<game name="cut"><description>Cut"""
# MAME 0.139, as made by the MAME 2010 core: controls are in <control> lines.
M10 = b"""<?xml version="1.0"?>
<!DOCTYPE mame [
<!ELEMENT mame (game+)>
]>
<mame build="0.139 (Jan  2 2019)" debug="no" mameconfig="10">
	<game name="robotron"><description>Robotron</description><rom name="a" size="1" crc="66c7d3ef"/><input players="1" coins="3"><control type="doublejoy8way"/></input><driver status="good"/></game>
	<game name="arkanoid"><description>Arkanoid</description><rom name="b" size="1" crc="00000002"/><input players="2" buttons="1"><control type="joy8way"/><control type="dial"/></input><driver status="good"/></game>
	<game name="tank"><description>Tank</description><rom name="c" size="1" crc="00000003"/><input players="2"><control type="vdoublejoy2way"/></input><driver status="imperfect"/></game>
</mame>
"""

# Written like Flycast's naomi_roms.cpp and naomi_roms_input.h, with made-up games.
NAOMI = b"""/* a license
   text { "nogame", nullptr } */
const BIOS_t BIOS[] =
{
	{
		"naomi",
		{
			// Japan bios
			{ 0, "epr-1.ic27", 0x000000, 0x200000, 0xD2A1C6BF },	// BAD DUMP
			{ 1, "epr-2.ic27", 0x000000, 0x200000, 0x0000beef },
		}
	},
	{
		"naomi-jp-d",
		{
			{ 0, "epr-3.ic27", 0x000000, 0x200000, 0x0000cafe },
		},
		"naomi"
	},
	{
		"awbios",
		{
			{ 0, "aw.ic23", 0x000000, 0x020000, 0x00000aaa },
		}
	},
	{
		nullptr
	}
};

const Game Games[] =
{
	{
		"fighter",
		nullptr,
		"Big Fighter (Export, Korea)",
		0x08900000,
		0xffffffff,	// not populated
		"naomi",
		M2,
		ROT0,
		{
			{ "epr-1a.ic22", 0x0000000, 0x0400000, 0x00000001 },
			{ "mpr-2.ic1", 0x0800000, 0x0800000, 0x0000000A, InterleavedWord },
			{ "nodump.ic2", 0x0800000, 0x0800000, 0x00000000 },
			{ "copy", 0x0400000, 0x0400000, 0, Copy, 0x0800000 },
			{ "fighter-eeprom.bin", 0, 0x80, 0x0000000b, Eeprom },
		},
		nullptr,
		&fighter_inputs,
		fighter_eeprom_dump,
	},
	{
		"fighteru",
		"fighter",
		"Big Fighter (USA)",
		0x08900000,
		0x1234,
		"naomi",
		M2,
		ROT0,
		{
			{ "epr-1u.ic22" , 0x0000000, 0x0400000, 0x00000002 },
			{ "mpr-2.ic1", 0x0800000, 0x0800000, 0x0000000a, InterleavedWord },
		},
		nullptr,
		&fighter_inputs
	},
	{ "shooter", nullptr, "Shooter", 0, 0, "naomi-jp-d", GD, ROT270, { { "317-1-jpn.pic", 0, 0x4000, 0x00000003 }, }, "gdl-0001", &shooter_inputs, },
	{ "racer", NULL, "Racer", 0x1, 0x1, "naomi", M1, ROT0, { { "a.ic1", 0, 1, 0x4 } }, nullptr, &racer_inputs },
	{ "gunner", NULL, "Gunner", 0x1, 0x1, "naomi", M1, ROT0, { { "b.ic1", 0, 1, 0x5 } }, nullptr, &gun_inputs },
	{ "mazan", NULL, "Sword", 0x1, 0x1, "naomi", M1, ROT0, { { "c.ic1", 0, 1, 0x6 } }, nullptr, &shooter_inputs },
	{ "mystery", NULL, "Mystery", 0x1, 0x1, "naomi", M1, ROT0, { { "d.ic1", 0, 1, 0x7 } } },
	{ "wave", NULL, "Atomic Wave", 0x1, 0x1, "awbios", AW, ROT0, { { "e.ic1", 0, 1, 0x8 } }, nullptr, &shooter_inputs },
};
"""
NAOMI_INPUTS = b"""#define INPUT_2_BUTTONS(btn0, btn1) {	\\
	{ { NAOMI_BTN0_KEY, btn0 }, { NAOMI_BTN1_KEY, btn1 }, } }
static InputDescriptors shooter_inputs = INPUT_2_BUTTONS("SHOT", "CHANGE");
static InputDescriptors fighter_inputs = {
	  {
			{ NAOMI_BTN0_KEY, "LIGHT PUNCH" },
			{ NAOMI_BTN1_KEY, "STRONG PUNCH" },
			{ NAOMI_BTN2_KEY, "ASSIST A" },
			{ NAOMI_BTN3_KEY, "LIGHT KICK", NAOMI_BTN2_KEY },
			NAO_DPAD_DESC
	  },
};
static InputDescriptors racer_inputs = {
	  { { NAOMI_BTN0_KEY, "VIEW" }, },
	  { { "HANDLE", Full, 0 }, { "ACCEL", Half, 4 }, },
};
static InputDescriptors gun_inputs = { { { NAOMI_BTN0_KEY, "TRIGGER" }, { NAOMI_RELOAD_KEY, "" }, }, };
"""
LIST_FILES = ["fbneo-arcade.dat", "flycast-naomi.txt", "mame2003-plus-2026-12-13.xml", "mame2010.xml"]


class ArcadeListTest(Running):
    def site(self, dat=DAT, xml=XML, m10=M10, naomi=NAOMI, inputs=NAOMI_INPUTS, length=None):
        def answer(request, timeout=None):
            url = request.full_url
            body = (dat if "FBNeo" in url else m10 if "mame2010" in url else naomi if url.endswith("naomi_roms.cpp")
                    else inputs if url.endswith("naomi_roms_input.h") else xml)
            return Reply(body, headers={"Content-Length": str(length if length is not None else len(body))})
        return mock.patch.object(server.urllib.request, "urlopen", side_effect=answer)

    def lists(self):
        status, body, _ = self.get("/arcade/lists")
        self.assertEqual(status, 200)
        return json.loads(body)

    def test_lists_are_read_from_lists_that_are_cut_short(self):
        games = server.arcade_games(XML.decode())
        self.assertEqual(sorted(games), ["robotron", "robotryo"])
        self.assertEqual(games["robotryo"]["r"], ["*66c7d3ef"])
        self.assertEqual(games["robotron"]["i"], [1, 0, "doublejoy8way"])
        games = server.arcade_games(M10.decode())
        self.assertEqual([games[n]["i"] for n in ("robotron", "arkanoid", "tank")],
                         [[1, 0, "doublejoy8way"], [2, 1, "dial"], [2, 0, "doublejoy2way"]])
        games = server.arcade_games(DAT.decode())
        self.assertEqual(games["mslug"]["t"], "Metal Slug & Co")
        self.assertEqual(games["mslug"]["r"], ["08d8daa5", "*9036d879"])
        self.assertEqual((games["neogeo"]["b"], games["mslug"]["b"], games["broken"]["w"]), (1, 0, 0))

    def test_naomi_games_come_from_flycasts_source(self):
        with self.site():
            got = self.lists()["flycast"]
        self.assertEqual((got["name"], got["complete"], got.get("error")), ("Flycast", True, None))
        games = got["games"]
        self.assertEqual(sorted(games), ["fighter", "fighteru", "gunner", "mazan", "mystery", "naomi", "racer", "shooter"], "no Atomiswave")
        self.assertEqual((games["naomi"]["b"], games["naomi"]["r"]), (1, ["d2a1c6bf", "0000beef", "0000cafe"]), "every BIOS in naomi.zip")
        f = games["fighter"]
        self.assertEqual((f["t"], f["c"], f["o"], f["z"], f["w"], f["b"]), ("Big Fighter (Export, Korea)", "", "naomi", "naomi", 1, 0))
        self.assertEqual(f["r"], ["00000001", "0000000a"], "no missing dump, copy or Eeprom")
        self.assertEqual((f["i"], f["l"]), ([2, 4, "joy8way"], ["Light punch", "Strong punch", "Assist a"]))
        self.assertNotIn("d", f)
        self.assertEqual((games["fighteru"]["c"], games["fighteru"]["o"], games["fighteru"]["r"]), ("fighter", "fighter", ["00000002", "0000000a"]))
        s = games["shooter"]
        self.assertEqual((s["d"], s["z"], s["o"], s["i"], s["l"]), ([["gdl-0001", "", 1]], "naomi", "naomi", [2, 2, "joy8way"], ["Shot", "Change", ""]))
        self.assertEqual([games[n]["i"][2] for n in ("racer", "gunner", "mazan")], ["wheel", "lightgun", "other"])
        self.assertNotIn("i", games["mystery"], "controls that are not known are not made up")

    def test_a_bad_flycast_download_never_replaces_a_good_copy(self):
        with self.site():
            self.lists()
        for bad in ({"naomi": b"<html>rate limited</html>"}, {"inputs": b""}, {"naomi": NAOMI[:NAOMI.index(b'"shooter"')]}):
            with self.site(**bad):
                got = json.loads(self.refresh()[1])["flycast"]
            self.assertEqual(sorted(got["games"])[0], "fighter")
            self.assertIn("i", got["games"]["shooter"])
            self.assertIn("The saved copy is used", got["error"])

    def test_disk_images_are_listed(self):
        sha = "81d833236e994528d1482979261401b198d1ca53"
        # MAME style (region, merge, nodump, optional) and FinalBurn Neo style (name and sha1 only).
        games = server.arcade_games(f"""<mame build="0.139">
            <game name="kinst"><description>KI</description><rom name="a" size="1" crc="00000001"/>
                <disk name="kinst" sha1="{sha.upper()}" region="ide" index="0"/><driver status="good"/></game>
            <game name="kinstb" cloneof="kinst" romof="kinst"><description>KI (b)</description>
                <disk name="kinst" merge="kinst" sha1="{sha}" region="ide" index="0"/></game>
            <game name="laser"><description>Laser</description><disk name="vhs" region="vhs" status="nodump" index="0"/>
                <disk name="extra" sha1="{sha}" optional="yes"/></game>
            <game name="plain"><description>Plain</description><rom name="b" size="1" crc="00000002"/></game>
        </mame>""")
        self.assertEqual(games["kinst"]["d"], [["kinst", sha, 1]])
        self.assertEqual(games["kinstb"]["d"], [["kinst", sha, 1]])
        self.assertEqual(games["laser"]["d"], [["vhs", "", 0], ["extra", sha, 0]])
        self.assertNotIn("d", games["plain"])
        dat = server.arcade_games(f'<datafile><game name="kinst"><description>KI</description><disk name="kinst" sha1="{sha}" /></game></datafile>')
        self.assertEqual(dat["kinst"]["d"], [["kinst", sha, 1]])

    def test_downloaded_once_then_kept(self):
        with self.site() as site:
            first = self.lists()
            self.assertEqual(site.call_count, 5)
        self.assertEqual(sorted(os.listdir(self.folder)), LIST_FILES)
        self.assertEqual(sorted(first["fbneo"]["games"]), ["broken", "mslug", "neogeo"])
        self.assertEqual((first["fbneo"]["complete"], first["mame2003plus"]["complete"], first["mame2010"]["complete"]),
                         (True, False, True))
        self.assertEqual(first["mame2010"]["name"], "MAME 2010")
        self.assertNotIn("error", first["fbneo"])
        with mock.patch.object(server.urllib.request, "urlopen", side_effect=urllib.error.URLError("down")) as site:
            self.assertEqual(self.lists()["fbneo"]["games"], first["fbneo"]["games"])
            site.assert_not_called()

    def test_offline_the_first_time(self):
        with mock.patch.object(server.urllib.request, "urlopen", side_effect=urllib.error.URLError("down")):
            lists = self.lists()
        self.assertEqual(lists["fbneo"]["games"], {})
        self.assertIn("could not be downloaded (down)", lists["fbneo"]["error"])
        self.assertIn("Connect to the internet", lists["mame2003plus"]["error"])
        self.assertIn("The MAME 2010 list could not be downloaded", lists["mame2010"]["error"])
        self.assertEqual(os.listdir(self.folder), [])

    def refresh(self, origin=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        c.request("POST", "/arcade/refresh", headers={"Origin": origin or f"http://localhost:{self.port}"})
        r = c.getresponse()
        return r.status, r.read()

    def test_a_bad_download_never_replaces_a_good_copy(self):
        with self.site():
            self.lists()
        path = os.path.join(self.folder, "fbneo-arcade.dat")
        with open(path, "rb") as f:
            good = f.read()
        for bad in ({"dat": b"<html>rate limited</html>"}, {"length": len(DAT) + 50},
                    {"dat": DAT.replace(b'<game name="broken"', b'<gone name="broken"').replace(b'<game name="neogeo"', b'<gone name="neogeo"')}):
            with self.site(**bad):
                status, body = self.refresh()
            self.assertEqual(status, 200)
            self.assertIn("The saved copy is used", json.loads(body)["fbneo"]["error"])
            with open(path, "rb") as f:
                self.assertEqual(f.read(), good, bad)
        newer = DAT.replace(b"</datafile>", b'<game name="extra"><description>New</description></game></datafile>')
        with self.site(dat=newer):
            self.assertEqual(self.refresh(f"http://127.0.0.1:{self.port}")[0], 200)
        self.assertIn("extra", self.lists()["fbneo"]["games"])
        self.assertEqual(sorted(os.listdir(self.folder)), LIST_FILES)

    def test_mame2010_list_must_be_for_mame_0139(self):
        other = M10.replace(b'build="0.139', b'build="0.140')
        with self.site(m10=other):
            lists = self.lists()
        self.assertEqual(lists["mame2010"]["games"], {})
        self.assertIn("it is not a MAME 0.139 list", lists["mame2010"]["error"])
        self.assertNotIn("mame2010.xml", os.listdir(self.folder))
        with self.site():
            self.assertEqual(sorted(self.lists()["mame2010"]["games"]), ["arkanoid", "robotron", "tank"])
        with self.site(m10=other):
            status, body = self.refresh()
        self.assertIn("The saved copy is used", json.loads(body)["mame2010"]["error"])
        with open(os.path.join(self.folder, "mame2010.xml"), "rb") as f:
            self.assertEqual(f.read(), M10)

    def test_refresh_only_from_the_page(self):
        with self.site() as site:
            self.assertEqual(self.refresh("https://example.com")[0], 403)
            self.assertEqual(self.get("/arcade/lists", {"Host": "example.com"})[0], 403)
            site.assert_not_called()


class CutShort(Reply):
    """An answer that ends too early, as http.client reports it."""

    def read(self, *_):
        raise http.client.IncompleteRead(self.body, 1000)


class CutShortTest(Running):
    site, lists, refresh = ArcadeListTest.site, ArcadeListTest.lists, ArcadeListTest.refresh

    def test_a_download_that_is_cut_short_keeps_the_saved_copy(self):
        with self.site():
            first = self.lists()
        with mock.patch.object(server.urllib.request, "urlopen", side_effect=lambda *_, **__: CutShort(b"<datafile>")):
            status, body = self.refresh()
        self.assertEqual(status, 200)
        lists = json.loads(body)
        self.assertEqual(lists["fbneo"]["games"], first["fbneo"]["games"])
        self.assertIn("(the download was cut short). The saved copy is used.", lists["fbneo"]["error"])


class ArtworkTest(Running):
    LOGO = "/launchbox/logo/aaaaaaaa-usa.png"

    def ask(self, reply, path=LOGO):
        with mock.patch.object(server.urllib.request, "urlopen", side_effect=lambda *_, **__: reply):
            status, body, r = self.get(path)
        return status, body, r.getheader("Content-Type")

    def test_pictures_and_answers_pass_with_their_own_type(self):
        png = b"\x89PNG\r\n\x1a\n" + b"x" * 500
        for body, kind in ((png, "image/png"), (b"\xff\xd8\xff\xe0" + b"x" * 500, "image/jpeg"), (b"RIFF1234WEBP" + b"x" * 500, "image/webp"),
                           (b'{"games": []}', "application/json"), (b"Another Game (USA).png", "text/plain; charset=utf-8")):
            self.assertEqual(self.ask(Reply(body, headers={"Content-Type": "text/html"})), (200, body, kind))

    def test_anything_else_is_refused(self):
        for body in (b"<html><script>alert(1)</script></html>", b'<svg xmlns="http://www.w3.org/2000/svg"/>', b"MZ" + b"x" * 500, b"", b"{not json",
                     b"\x89PNG\r\n\x1a\n" + b"x" * server.ARTWORK_LIMIT):
            self.assertEqual(self.ask(Reply(body, headers={"Content-Type": "image/png"}))[0], 502, body[:20])
        self.assertEqual(self.ask(CutShort(b"\x89PNG"))[0], 502)

    def test_a_real_answer_that_ends_too_early_is_refused(self):
        png = b"\x89PNG\r\n\x1a\n" + b"x" * 1000
        for size, status in ((len(png), 200), (5000, 502)):
            with socket.create_server(("127.0.0.1", 0)) as site:
                def answer():
                    caller, _ = site.accept()
                    with caller:
                        caller.recv(4096)
                        caller.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: image/png\r\nContent-Length: %d\r\n\r\n" % size + png)

                threading.Thread(target=answer, daemon=True).start()
                with mock.patch.object(server, "LAUNCHBOX_IMAGES", f"http://127.0.0.1:{site.getsockname()[1]}"):
                    self.assertEqual(self.get(self.LOGO)[0], status, size)


class LogoNamesTest(Running):
    """The names of a repository's logos: read once from GitHub, kept for a month, and the old copy used when GitHub does not answer."""

    def site(self, names):
        server._names_top.clear()

        def answer(request, timeout=None):
            if request.full_url.endswith("/git/trees/master"):
                return Reply(json.dumps({"tree": [{"path": "Named_Boxarts", "sha": "b"}, {"path": "Named_Logos", "sha": "c0de"}]}).encode())
            self.assertTrue(request.full_url.endswith("/libretro-thumbnails/MAME/git/trees/c0de"), request.full_url)
            return Reply(json.dumps({"tree": [{"path": n, "sha": "x"} for n in names]}).encode())
        return mock.patch.object(server.urllib.request, "urlopen", side_effect=answer)

    def test_kept_and_old_copy_used(self):
        with mock.patch.object(server.urllib.request, "urlopen", side_effect=urllib.error.URLError("down")):
            self.assertEqual(self.get("/logo-names/MAME")[0], 502)
        self.assertEqual(os.listdir(self.folder), [])
        with self.site(["Mega Zone (program code L).png", "README.md"]) as site:
            for _ in range(2):
                self.assertEqual(json.loads(self.get("/logo-names/MAME")[1]), ["Mega Zone (program code L)"])
            self.assertEqual(site.call_count, 2)
        path = os.path.join(self.folder, "logo-names-MAME.json")
        os.utime(path, (1, 1))
        with mock.patch.object(server.urllib.request, "urlopen", side_effect=urllib.error.URLError("down")):
            self.assertEqual(json.loads(self.get("/logo-names/MAME")[1]), ["Mega Zone (program code L)"])
        with self.site(["New.png"]):
            self.assertEqual(json.loads(self.get("/logo-names/MAME")[1]), ["New"])

    def test_screenshots_and_boxes_have_their_own_lists(self):
        folders = {"master": ["Named_Boxarts", "Named_Logos", "Named_Snaps"], "Named_Boxarts": ["Box.png"], "Named_Snaps": ["Snap.png"]}
        asked = []

        def answer(request, timeout=None):
            asked.append(request.full_url.rsplit("/", 1)[1])
            return Reply(json.dumps({"tree": [{"path": n, "sha": n} for n in folders[asked[-1]]]}).encode())
        server._names_top.clear()
        with mock.patch.object(server.urllib.request, "urlopen", side_effect=answer):
            for _ in range(2):
                self.assertEqual(json.loads(self.get("/picture-names/snaps/MAME")[1]), ["Snap"])
                self.assertEqual(json.loads(self.get("/picture-names/boxes/MAME")[1]), ["Box"])
        self.assertEqual(asked, ["master", "Named_Snaps", "Named_Boxarts"], "GitHub was asked more often than needed")
        self.assertEqual(sorted(os.listdir(self.folder)), ["picture-names-boxes-MAME.json", "picture-names-snaps-MAME.json"])

    def test_only_known_repositories(self):
        with self.site([]) as site:
            for bad in ("/picture-names/logos/MAME", "/picture-names/snaps/Evil", "/picture-names/snaps/", "/picture-names/MAME",
                        "/logo-names/Evil", "/logo-names/", "/logo-names/MAME/x", "/logo-names/..%2FMAME"):
                self.assertEqual(self.get(bad)[0], 404, bad)
            site.assert_not_called()


def launchbox_zip(games=None):
    """A small LaunchBox file: Metadata.xml, Mame.xml and Files.xml, with only made-up games."""
    def record(tag, **fields):
        return f"<{tag}>" + "".join(f"<{k}>{v}</{k}>" for k, v in fields.items()) + f"</{tag}>"
    records = games if games is not None else [
        record("Game", DatabaseID=1, Name="The Good Game: Second Try", ReleaseYear=1991, Platform="Sega Genesis", Developer="Maker", MaxPlayers=4,
               Genres="Action; Platform", Overview="First. " + "Long words here. " * 60, CommunityRating="4.5", CommunityRatingCount=100),
        record("Game", DatabaseID=2, Name="Good Game", ReleaseDate="1985-02-03T00:00:00", Platform="Arcade", CommunityRating="3", CommunityRatingCount=2),
        record("Game", DatabaseID=3, Name="Good Game", Platform="Arcade", CommunityRating="4", CommunityRatingCount=50, Overview="The one people rated."),
        record("Game", DatabaseID=4, Name="Pocket &amp; Color", Platform="Nintendo Game Boy Color"),
        record("Game", DatabaseID=5, Name="Other machine", Platform="Commodore 64"),
        record("Game", DatabaseID=6, Name="10-Yard Test", Platform="Arcade"),
        record("GameAlternateName", AlternateName="10", DatabaseID=6),
        record("Game", DatabaseID=7, Name="1942", Platform="Arcade"),
        record("GameAlternateName", AlternateName="Second Name", DatabaseID=1),
        record("GameAlternateName", AlternateName="Good Game", DatabaseID=1),
        record("GameImage", DatabaseID=1, FileName="aaaaaaaa-usa.png", Type="Clear Logo", Region="North America"),
        record("GameImage", DatabaseID=1, FileName="bbbbbbbb-eur.png", Type="Clear Logo", Region="Europe"),
        record("GameImage", DatabaseID=1, FileName="ffffffff-fan.jpg", Type="Fanart - Box - Front", Region="Europe"),
        record("GameImage", DatabaseID=1, FileName="cccccccc-box.jpg", Type="Box - Front", Region="North America"),
        record("GameImage", DatabaseID=1, FileName="eeeeeeee-box.jpeg", Type="Box - Front", Region="Europe"),
        record("GameImage", DatabaseID=1, FileName="../evil-box.jpg", Type="Box - Front", Region="Europe"),
        record("GameImage", DatabaseID=1, FileName="99999999-back.jpg", Type="Box - Back", Region="Europe"),
        record("GameImage", DatabaseID=2, FileName="77777777-box.jpg", Type="Box - Front"),
        record("GameImage", DatabaseID=2, FileName="88888888-fly.jpg", Type="Advertisement Flyer - Front", Region="Japan"),
        record("GameImage", DatabaseID=1, FileName="../../evil.png", Type="Clear Logo", Region="Europe"),
        record("GameImage", DatabaseID=1, FileName="11111111-spine.jpg", Type="Box - Spine", Region="North America"),
        record("GameImage", DatabaseID=1, FileName="22222222-spine.png", Type="Box - Spine", Region="Europe"),
        record("GameImage", DatabaseID=1, FileName="33333333-spine.png", Type="Box - Spine", Region="Japan"),
        record("GameImage", DatabaseID=1, FileName="../evil-spine.png", Type="Box - Spine", Region="Europe"),
        record("GameImage", DatabaseID=2, FileName="dddddddd-arc.png", Type="Clear Logo")]
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as z:
        z.writestr("Metadata.xml", f"<LaunchBox>{''.join(records)}</LaunchBox>")
        z.writestr("Mame.xml", "<LaunchBox>" + record("MameFile", FileName="goodgm2", Name="Good Game (set 2)") + "</LaunchBox>")
        z.writestr("Files.xml", "<LaunchBox>" + record("File", Platform="Arcade", FileName="ggame", GameName="Good Game")
                   + record("File", Platform="Sega Genesis", FileName="other", GameName="Good Game") + "</LaunchBox>")
    return out.getvalue()


class LaunchBoxTest(Running):
    def setUp(self):
        super().setUp()
        self.list = os.path.join(self.folder, "launchbox.json.xz")
        for patch in (mock.patch.dict(server._launchbox, clear=True), mock.patch.object(server, "LAUNCHBOX_FILE", self.list),
                      mock.patch("builtins.print")):
            patch.start()
            self.addCleanup(patch.stop)

    def post(self, path, data=None, origin=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        c.request("POST", path, json.dumps(data) if data is not None else None,
                  {"Origin": origin or f"http://localhost:{self.port}", **({"Content-Type": "application/json"} if data is not None else {})})
        r = c.getresponse()
        return r.status, r.read()

    def find(self, *games):
        status, body = self.post("/launchbox/find", {"games": [{"id": str(i), "system": s, "titles": t} for i, (s, t) in enumerate(games)]})
        self.assertEqual(status, 200)
        return json.loads(body)

    def make(self, body=None):
        with zipfile.ZipFile(io.BytesIO(body or launchbox_zip())) as z:
            make_launchbox.write(make_launchbox.make_index(z), self.list)
        server._launchbox.clear()

    def test_without_the_list_or_with_a_damaged_one(self):
        with mock.patch.object(server.urllib.request, "urlopen") as site:
            for body in (None, b"", b"no list", lzma.compress(b"{}"), lzma.compress(b'{"version":1,"systems":{}}'), lzma.compress(b"[1]" * 999)[:-20]):
                if body is not None:
                    with open(self.list, "wb") as f:
                        f.write(body)
                server._launchbox.clear()
                self.assertEqual(json.loads(self.get("/launchbox")[1]), {"ready": False, "date": "", "ratings": {}}, body)
                self.assertEqual(self.find(("arcade", ["ggame"])), {"ready": False, "games": {}})
            self.assertEqual(self.post("/launchbox/find", {"games": []}, origin="https://example.com")[0], 403)
            self.assertEqual(self.post("/launchbox/update")[0], 404, "nothing is downloaded any more")
            site.assert_not_called()

    def test_games_are_found_by_name_set_and_region(self):
        self.make()
        self.assertEqual(os.listdir(self.folder), ["launchbox.json.xz"])
        status = json.loads(self.get("/launchbox")[1])
        self.assertRegex(status["date"], r"^\d{4}-\d\d-\d\d$")
        self.assertEqual(status["ratings"], {"arcade": [1, 80.0], "megadrive": [1, 90.0]}, "2 votes count in the average")
        games = self.find(("megadrive", ["Good Game, The - Second Try (Europe)"]), ("megadrive", ["nothing", "second name (USA)"]),
                          ("arcade", ["goodgm2"]), ("arcade", ["GGAME"]), ("gb", ["Pocket and Color (World)"]), ("megadrive", ["Unknown"]),
                          ("arcade", ["New Title/Good Game"]), ("c64", ["Other machine"]))["games"]
        self.assertEqual(sorted(games), ["0", "1", "2", "3", "4", "6"])
        g = games["0"]
        self.assertEqual((g["n"], g["y"], g["d"], g["g"], g["p"]), ("The Good Game: Second Try", "1991", "Maker", "Action, Platform", 4))
        self.assertEqual(g["l"], ["bbbbbbbb-eur.png", "aaaaaaaa-usa.png"], "the logo of the game's own region first, no odd file name")
        self.assertEqual(games["1"]["l"][0], "aaaaaaaa-usa.png")
        self.assertTrue(len(g["o"]) <= 600 and g["o"].endswith("here."), g["o"][-30:])
        # Listed twice: the one most people rated, with the other one's logo.
        self.assertEqual((games["2"]["v"], games["2"]["l"], games["2"]["o"]), (50, ["dddddddd-arc.png"], "The one people rated."))
        self.assertEqual(games["3"], games["2"])
        self.assertEqual(games["6"], games["2"])

    def test_covers_come_only_when_asked_for(self):
        self.make()
        ask = [{"id": "a", "system": "megadrive", "titles": ["Good Game, The - Second Try (Europe)"]}, {"id": "b", "system": "arcade", "titles": ["ggame"]},
               {"id": "c", "system": "gb", "titles": ["Pocket and Color"]}]
        plain = json.loads(self.post("/launchbox/find", {"games": ask})[1])["games"]
        self.assertFalse(any("c" in g for g in plain.values()))
        # Twice: the list in memory stays whole.
        for _ in range(2):
            games = json.loads(self.post("/launchbox/find", {"games": [{**g, "covers": True} for g in ask]})[1])["games"]
            self.assertEqual(games["a"]["c"], [["b", "Europe", "eeeeeeee-box.jpeg"], ["b", "North America", "cccccccc-box.jpg"], ["f", "Europe", "ffffffff-fan.jpg"]])
            # Of the twin that fewer people rated; the flyer goes before the box.
            self.assertEqual(games["b"]["c"], [["a", "Japan", "88888888-fly.jpg"], ["b", "", "77777777-box.jpg"]])
            self.assertEqual(games["c"]["c"], [])
        self.assertEqual({k: {**g, "c": 0} for k, g in games.items()}, {k: {**g, "c": 0} for k, g in plain.items()})

    def test_spines_of_the_regions_the_game_can_be_from(self):
        self.make()
        name = "Good Game, The - Second Try"
        ask = [{"id": "e", "system": "megadrive", "titles": [f"{name} (Europe)"]}, {"id": "u", "system": "megadrive", "titles": [f"{name} (USA)"]},
               {"id": "j", "system": "megadrive", "titles": [f"{name} (Japan)"]}, {"id": "a", "system": "arcade", "titles": ["ggame"]}]
        plain = json.loads(self.post("/launchbox/find", {"games": ask})[1])["games"]
        self.assertFalse(any("s" in g for g in plain.values()))
        for _ in range(2):
            games = json.loads(self.post("/launchbox/find", {"games": [{**g, "spines": True} for g in ask]})[1])["games"]
            self.assertEqual(games["e"]["s"], ["22222222-spine.png", "11111111-spine.jpg"])
            self.assertEqual(games["u"]["s"][0], "11111111-spine.jpg")
            self.assertEqual(games["j"]["s"][0], "33333333-spine.png")
            self.assertEqual(len(games["u"]["s"]), 2, "a Japanese box can have another name on it")
            self.assertNotIn("s", games["a"])

    def test_a_date_in_a_title_is_no_list_of_names(self):
        self.make()
        games = self.find(("arcade", ["Some Game Ver 1.5 (2006/10/23 MASTER VER.)"]), ("arcade", ["Some Game 2006/10/23"]), ("arcade", ["Some Game [a/10]"]),
                          ("arcade", ["1942 (Revision B)"]), ("arcade", ["10-Yard Test (World, set 1)"]), ("arcade", ["Unknown / Good Game (set 3)"]))["games"]
        self.assertEqual({k: g["n"] for k, g in games.items()}, {"3": "1942", "4": "10-Yard Test", "5": "Good Game"})

    def test_the_list_that_comes_with_the_manager(self):
        with mock.patch.object(server, "LAUNCHBOX_FILE", os.path.join(server.DATA, "launchbox.json.xz")):
            server._launchbox.clear()
            status = json.loads(self.get("/launchbox")[1])
            self.assertTrue(status["ready"])
            self.assertEqual(set(status["ratings"]), set(make_launchbox.SYSTEMS))
            games = self.find(("arcade", ["mslug3"]), ("arcade", ["Mushihime-Sama Futari Ver 1.5 (2006/10/23 MASTER VER.)"]), ("megadrive", ["Sonic The Hedgehog 2 (World)"]))["games"]
            self.assertEqual(games["0"]["n"], "Metal Slug 3")
            self.assertNotIn("Yard", games.get("1", {}).get("n", ""))
            self.assertTrue(games["2"]["l"] and games["2"]["o"] and games["2"]["y"] == "1992", games["2"])

    def test_requests_that_make_no_sense(self):
        for bad in ({}, {"games": "x"}, {"games": [1]}, {"games": [{"titles": [1]}]}, {"games": [{"titles": ["a"] * 13}]}, {"games": [{"titles": []}] * 2001}):
            self.assertEqual(self.post("/launchbox/find", bad)[0], 400, str(bad)[:60])

    def test_logo_relay_only_for_file_names(self):
        asked = []
        with mock.patch.object(server.Handler, "artwork", lambda h, url: (asked.append(url), h.send_error(404))):
            for path in ("r2_97f219e8-f8a8-4ff9-a3b9-d4ec703e2ff6.png", "../x.png", "a/b.png", "x.exe", "abcdefgh.png?x=1", "abcdefgh.svg"):
                self.get(f"/launchbox/logo/{path}")
        self.assertEqual(asked, [server.LAUNCHBOX_IMAGES + "/r2_97f219e8-f8a8-4ff9-a3b9-d4ec703e2ff6.png"])


class RatingsTest(Running):
    """data/ratings.json is optional: served read-only when it is there, 404 when it is not, so the page sorts by name."""

    def setUp(self):
        super().setUp()
        folder = tempfile.TemporaryDirectory(dir=os.environ.get("SONICRETROARCH_TEST_TMP"))
        self.addCleanup(folder.cleanup)
        self.data = folder.name
        patch = mock.patch.object(server, "DATA", folder.name)
        patch.start()
        self.addCleanup(patch.stop)

    def test_missing_is_404(self):
        self.assertEqual(self.get("/data/ratings.json")[0], 404)

    def test_served_as_it_is_and_never_written(self):
        body = b'{"sources":[],"systems":{"arcade":{"sf2":{"score":88,"src":"x"}}}}'
        path = os.path.join(self.data, "ratings.json")
        with open(path, "wb") as f:
            f.write(body)
        status, got, r = self.get("/data/ratings.json")
        self.assertEqual((status, r.getheader("Content-Type"), got), (200, "application/json", body))
        self.assertEqual(self.get("/data/ratings.json", {"Host": "example.com"})[0], 403)
        self.assertNotIn(self.put("/data/ratings.json", b"{}", {"Origin": f"http://localhost:{self.port}"}), (200, 201, 204))
        with open(path, "rb") as f:
            self.assertEqual(f.read(), body)


class FormatTest(unittest.TestCase):
    def test_mounted_fs(self):
        linux = "/dev/sda1 on / type ext4 (rw,relatime)\n/dev/sdb1 on /media/me/MY STICK type vfat (rw,nosuid)\n/dev/sdc1 on /media/me/BIG type exfat (rw)\n"
        mac = "/dev/disk3s1 on / (apfs, sealed, local)\n/dev/disk4s1 on /Volumes/MY STICK (1) (msdos, local, nodev)\n/dev/disk5s1 on /Volumes/NT (ntfs, local)\n"
        for text, root, want in ((linux, "/media/me/MY STICK", "FAT32"), (linux, "/media/me/BIG", "exFAT"), (linux, "/media/me/NONE", ""),
                                 (mac, "/Volumes/MY STICK (1)", "FAT32"), (mac, "/Volumes/NT", "NTFS"), (mac, "/", "apfs")):
            self.assertEqual(server.mounted_fs(text, root), want, root)


class DrivesTest(Running):
    """Free space for step 1: labels and sizes only, and only for this computer."""

    def test_free_space_only(self):
        usage = mock.Mock(free=5, total=8, used=3)
        with mock.patch.object(server.shutil, "disk_usage", return_value=usage):
            status, body, r = self.get("/drives")
        self.assertEqual((status, r.getheader("Content-Type")), (200, "application/json"))
        for d in json.loads(body):
            self.assertEqual(sorted(d), ["free", "fs", "label", "root", "total"])
            self.assertEqual((d["free"], d["total"]), (5, 8))
        self.assertEqual(self.get("/drives", {"Host": "example.com"})[0], 403)

    def test_a_drive_that_cannot_be_read_is_left_out(self):
        with mock.patch.object(server.shutil, "disk_usage", side_effect=OSError("not ready")):
            self.assertEqual(server.drives(), [])


class GenesisDataTest(Running):
    def test_served_and_every_game_has_usable_labels(self):
        status, body, _ = self.get("/data/genesis-controls.json")
        self.assertEqual(status, 200)
        games = json.loads(body)["games"]
        self.assertGreater(len(games), 100)
        for name, g in games.items():
            with self.subTest(name):
                labels = [g[b] for b in "ABC" if b in g]
                self.assertGreaterEqual(len(labels), 2)
                self.assertTrue(all(0 < len(x) <= 26 for x in labels))
                self.assertIn(g["source"], ("manual", "wikipedia", "SonicEncoder"))
                self.assertEqual(g["source"] == "SonicEncoder", "url" not in g)


class ConsoleDataTest(Running):
    """The SNES / GBA button list the page reads. It is served as it is and can never be written through the server."""
    NAME = "console-button-usage.json"

    def path(self):
        return os.path.join(server.DATA, self.NAME)

    def test_served_unchanged_and_only_to_this_computer(self):
        with open(self.path(), "rb") as f:
            data = f.read()
        status, body, r = self.get(f"/data/{self.NAME}")
        self.assertEqual((status, r.getheader("Content-Type"), body), (200, "application/json", data))
        self.assertEqual(self.get(f"/data/{self.NAME}", {"Host": "example.com"})[0], 403)

    def test_cannot_be_written(self):
        before = os.stat(self.path())
        origin = {"Origin": f"http://localhost:{self.port}"}
        self.assertNotIn(self.put(f"/data/{self.NAME}", b"{}", origin), (200, 201, 204))
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        c.request("POST", f"/data/{self.NAME}", b"{}", origin)
        self.assertEqual(c.getresponse().status, 404)
        after = os.stat(self.path())
        self.assertEqual((before.st_size, before.st_mtime_ns), (after.st_size, after.st_mtime_ns))

    def test_the_fields_the_picker_uses(self):
        with open(self.path(), encoding="utf-8") as f:
            data = json.load(f)
        self.assertTrue(any("CC BY-SA 4.0" in s for s in data["sources"]), "the licence is not named in the sources")
        self.assertEqual(sorted(data["systems"]), ["gba", "snes"])
        crcs = {}
        for system, info in data["systems"].items():
            self.assertTrue(info["games"], system)
            for title, g in info["games"].items():
                where = f"{system}: {title}"
                self.assertTrue(g["crc32"], where)
                for crc in g["crc32"]:
                    self.assertRegex(crc, r"^[0-9A-Fa-f]{8}$", where)
                    # One checksum names one game, so a CRC match is never ambiguous.
                    self.assertNotIn((system, crc.lower()), crcs, where)
                    crcs[(system, crc.lower())] = title
                self.assertEqual(g["buttons_used"], len(g["buttons"]), where)
                self.assertEqual(g["fits_3"], g["buttons_used"] <= 3, where)
                self.assertIsInstance(g["select_used"], bool, where)
                self.assertIsInstance(g["labels"], dict, where)


class FindPortTest(unittest.TestCase):
    """Which port a start takes. Ports of its own, so a manager in use on 8795 is left alone."""

    def setUp(self):
        def free(port):
            with socket.socket() as s:
                try:
                    s.bind(("127.0.0.1", port))
                    return True
                except OSError:
                    return False
        first = next(p for p in range(42000 + os.getpid() % 5000, 60000, 3) if all(free(p + i) for i in range(3)))
        self.ports = range(first, first + 3)
        for patch in (mock.patch.object(server, "PORTS", self.ports), mock.patch.object(server, "PORT", first),
                      mock.patch.object(server.Handler, "log_message", lambda *_: None)):
            patch.start()
            self.addCleanup(patch.stop)

    def serve(self, port, handler, host="127.0.0.1"):
        httpd = server.ThreadingHTTPServer((host, port), handler) if handler is not server.Handler else server.Server((host, port), handler)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        self.addCleanup(httpd.server_close)
        self.addCleanup(httpd.shutdown)

    def program(self, page=b"hello", about=None):
        """Another program: its page, and its answer to /about (404 when None)."""
        class Other(server.SimpleHTTPRequestHandler):
            def do_GET(self):
                body = about if self.path == "/about" else page
                self.send_response(200 if body is not None else 404)
                self.end_headers()
                self.wfile.write(body or b"")

            def log_message(self, *_):
                pass
        return Other

    def found(self):
        httpd, port, why = server.find_port()
        if httpd:
            httpd.server_close()
        return bool(httpd), port, why

    def test_the_usual_port_when_it_is_free(self):
        self.assertEqual(self.found(), (True, self.ports[0], None))

    def test_a_running_copy_is_found(self):
        self.serve(self.ports[0], server.Handler)
        self.assertEqual(self.found(), (False, self.ports[0], "same"))

    def test_another_version_is_told_apart(self):
        about = json.dumps({"app": server.NAME, "version": "older"}).encode()
        self.serve(self.ports[0], self.program(about=about))
        self.assertEqual(self.found(), (False, self.ports[0], "other"))

    def test_a_copy_from_before_about_is_known_by_its_page(self):
        with open(os.path.join(server.APP, "index.html"), "rb") as f:
            page = f.read()
        self.serve(self.ports[0], self.program(page))
        self.assertEqual(self.found(), (False, self.ports[0], "other"))

    def test_the_next_port_when_another_program_has_it(self):
        for about in (None, b"not json", b"[1]", b'{"app":"Something else"}'):
            with self.subTest(about=about):
                self.assertIsNone(self.port_of(self.program(about=about)))

    def port_of(self, handler):
        httpd = server.ThreadingHTTPServer(("127.0.0.1", self.ports[0]), handler)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()
        try:
            self.assertEqual(self.found(), (True, self.ports[1], None))
        finally:
            httpd.shutdown()
            httpd.server_close()

    def test_a_program_on_all_addresses_or_ipv6_only_counts(self):
        self.serve(self.ports[0], self.program(), "0.0.0.0")
        self.assertEqual(self.found(), (True, self.ports[1], None))
        if not socket.has_ipv6:
            return
        six = socket.socket(socket.AF_INET6)
        self.addCleanup(six.close)
        try:
            six.bind(("::1", self.ports[1]))
        except OSError:
            return
        six.listen()
        self.assertEqual(self.found(), (True, self.ports[2], None))

    def test_a_program_that_never_answers(self):
        with socket.socket() as quiet:
            quiet.bind(("127.0.0.1", self.ports[0]))
            quiet.listen()
            self.assertEqual(self.found(), (True, self.ports[1], None))

    def test_a_port_windows_keeps_for_itself(self):
        real = server.Server

        def refuse(address, handler):
            if address[1] == self.ports[0]:
                raise PermissionError(13, "not allowed")
            return real(address, handler)
        with mock.patch.object(server, "Server", refuse):
            self.assertEqual(self.found(), (True, self.ports[1], None))

    def test_no_port_is_free(self):
        for p in self.ports:
            self.serve(p, self.program())
        self.assertEqual(self.found()[:2], (False, None))
        self.assertTrue(self.found()[2])


class AdbTest(Running):
    """The stick in the cabinet over a cable: /adb/... A folder and fake_adb.py stand in for the cabinet, never a real one."""
    THEME = "pegasus-frontend/themes/oneup/theme.qml"
    PICTURE = "ROMs/nes/media/Kirby's Adventure (USA) & more/poster.jpg"

    def setUp(self):
        super().setUp()
        self.stick = os.path.join(self.folder, "cabinet", "stick")
        self.file(self.THEME, b"old look")
        self.file("ROMs/nes/Kirby's Adventure (USA) & more.nes", b"rom")
        env = mock.patch.dict(os.environ, {"FAKE_ADB_ROOT": self.stick,
                                           server.TEST_ADB_ENV: json.dumps([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "fake_adb.py")])})
        env.start()
        self.addCleanup(env.stop)

    def file(self, path, body):
        path = os.path.join(self.stick, *path.split("/"))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(body)

    def read(self, path):
        with open(os.path.join(self.stick, *path.split("/")), "rb") as f:
            return f.read()

    def say(self, name, text):
        with open(os.path.join(self.folder, "cabinet", name), "w") as f:
            f.write(text)

    def ask(self, path, body, kind="application/json", origin=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=120)
        self.addCleanup(c.close)
        c.request("POST", "/adb/" + path, body if isinstance(body, bytes) else json.dumps(body).encode(),
                  {"Content-Type": kind, "Origin": origin or f"http://localhost:{self.port}"})
        r = c.getresponse()
        body = r.read()
        return r.status, json.loads(body) if r.status == 200 and r.headers["Content-Type"] == "application/json" else body

    def write(self, *files, stick="ABCD-1234", **more):
        """files: path, body, path, body..."""
        pairs = list(zip(files[::2], files[1::2]))
        body = json.dumps([[path, len(b)] for path, b in pairs]).encode() + b"\n" + b"".join(b for _, b in pairs)
        return self.ask("write?stick=" + stick, body, "application/octet-stream", **more)

    def test_the_status_says_what_is_missing(self):
        found = self.ask("status", {})[1]
        self.assertEqual((found["state"], found["stick"], found["free"] > 0), ("ready", "ABCD-1234", True))
        for state in ("unauthorized", "offline"):
            self.say("state.txt", state)
            self.assertEqual(self.ask("status", {})[1]["state"], state)
        self.say("state.txt", "none")
        self.assertEqual(self.ask("status", {})[1]["state"], "nodevice")
        self.say("state.txt", "device")
        os.unlink(os.path.join(self.stick, *self.THEME.split("/")))
        self.assertEqual(self.ask("status", {})[1]["state"], "nostick", "a phone is not a cabinet")
        with mock.patch.object(server, "adb_command", lambda: None):
            self.assertEqual(self.ask("status", {})[1]["state"], "none")

    def test_files_are_listed_read_and_written(self):
        self.ask("status", {})
        files = {p: size for p, size, _ in self.ask("tree", {"stick": "ABCD-1234"})[1]["files"]}
        self.assertEqual((files[self.THEME], files["ROMs/nes"], files["ROMs/nes/Kirby's Adventure (USA) & more.nes"]), (8, None, 3))
        self.assertEqual(self.ask("read", {"stick": "ABCD-1234", "path": self.THEME}), (200, b"old look"))
        self.assertIn("could not be read", self.ask("read", {"stick": "ABCD-1234", "path": "ROMs/none"})[1]["error"])
        # Many at once: their sizes, then all of them. One that is not there: none.
        both = [self.THEME, "ROMs/nes/Kirby's Adventure (USA) & more.nes"]
        self.assertEqual(self.ask("read", {"stick": "ABCD-1234", "paths": both}), (200, b"[8, 3]\nold lookrom"))
        self.assertIn("could not be read", self.ask("read", {"stick": "ABCD-1234", "paths": [*both, "ROMs/none"]})[1]["error"])
        for paths in ([], ["../out"], [1], [self.THEME] * (server.ADB_FILES + 1)):
            self.assertEqual(self.ask("read", {"stick": "ABCD-1234", "paths": paths})[0], 400, paths)
        body = bytes(range(256)) * 50
        for path in (self.PICTURE, self.THEME):
            self.assertEqual(len(self.write(path, body)[1]["times"]), 1)
            self.assertEqual(self.read(path), body)
        self.assertEqual(self.ask("remove", {"stick": "ABCD-1234", "path": self.PICTURE})[1], {"ok": True})
        self.assertEqual(os.listdir(os.path.join(self.stick, *self.PICTURE.split("/")[:-1])), [], "nothing of the copy stays")

    def test_many_files_go_together(self):
        self.ask("status", {})
        files = {f"ROMs/nes/media/Game's {i} $x `&/boxSpine.jpg": bytes([i, 10, 13, 26]) * i for i in range(60)}
        sent = [x for path, body in files.items() for x in (path, body)]
        self.assertEqual(self.write(*sent, self.THEME, b"first", self.THEME, b"second")[0], 400, "the same file twice")
        self.assertEqual(len(self.write(*sent, self.THEME, b"new look")[1]["times"]), 61)
        self.assertEqual({p: self.read(p) for p in files}, files)
        self.assertEqual(self.read(self.THEME), b"new look")
        self.assertNotIn(server.ADB_PART, os.listdir(self.stick))

    def test_a_copy_that_is_cut_short_leaves_all_the_old_files(self):
        self.ask("status", {})
        # The second file, the sums, and the list of what to do.
        for cut in ("1", "sums", "run"):
            self.say("cut.txt", cut)
            self.assertIn("did not arrive whole, so the old files stay", self.write(self.PICTURE, b"a picture", self.THEME, b"a new look")[1]["error"])
            self.assertEqual(self.read(self.THEME), b"old look")
            self.assertEqual(sorted(os.listdir(self.stick)), ["ROMs", "pegasus-frontend"])
            self.assertEqual(os.listdir(os.path.join(self.stick, "ROMs", "nes")), ["Kirby's Adventure (USA) & more.nes"])

    def test_a_body_that_is_not_as_it_says_is_refused(self):
        self.ask("status", {})
        for body in (b"", b"[]\n", b"x\n", b'{"a":1}\n', b'[["%s",5]]\nfour' % self.THEME.encode(), b'[["%s",-1]]\n' % self.THEME.encode(),
                     b'[["%s",true]]\nx' % self.THEME.encode(), b'[["%s",1]]\nxy' % self.THEME.encode(), b"[1]\n", b"[[1,1]]\nx"):
            self.assertEqual(self.ask("write?stick=ABCD-1234", body, "application/octet-stream")[0], 400, body)
        self.assertEqual(self.write(*[self.THEME, b"x"] * (server.ADB_FILES + 1))[0], 400)
        self.assertEqual(self.read(self.THEME), b"old look")

    def test_games_can_be_written_but_not_removed_and_the_rest_stays_closed(self):
        self.ask("status", {})
        game = "ROMs/nes/Kirby's Adventure (USA) & more.nes"
        for path in ("SonicUpdate.state", "cabinet-kit/retroarch.cfg", "cabinet-kit/config/a.cfg", "Android/data/com.retroarch/files/saves/a.srm", "ROMs/a.zip",
                     "ROMs/nes/._a.nes", "ROMs/.nes/a.nes", "ROMs/nes/media/a/._logo.png", "ROMs/a/b/c/d/e.png", "SonicRetroARCH-manager/other.txt", "bios/a.bin"):
            self.assertEqual(self.write(self.THEME, b"x", path, b"x")[0], 403, path)
            if "._logo" not in path:
                self.assertEqual(self.ask("remove", {"stick": "ABCD-1234", "path": path})[0], 403, path)
        for path in (game, "ROMs/nes/metadata.pegasus.txt", "ROMs/naomi/ikaruga/gdl-0010.chd", "SonicRetroARCH-manager/controls.json"):
            self.assertEqual(self.ask("remove", {"stick": "ABCD-1234", "path": path})[0], 403, path)
        for path in ("../out", "pegasus-frontend/themes/oneup/../../../x", "ROMs/nes/../../x", "/data/x", "pegasus-frontend/themes/oneup/a\nb", ""):
            self.assertEqual(self.write(path, b"x")[0], 400, path)
            self.assertEqual(self.ask("read", {"stick": "ABCD-1234", "path": path})[0], 400, path)
        self.assertEqual(self.read(game), b"rom")
        files = {"ROMs/nes/New game (USA) & it's.nes": b"new", "ROMs/naomi/ikaruga/gdl-0010.chd": b"disk", "ROMs/nes/metadata.pegasus.txt": b"list",
                 "ROMs/nes/media/New/panel.png": b"png", "SonicRetroARCH-manager/controls.json": b"{}"}
        out = self.write(*[x for pair in files.items() for x in pair])[1]
        self.assertEqual((out["ok"], len(out["times"]), out["free"] > 0), (True, 5, True))
        self.assertEqual({p: self.read(p) for p in files}, files)

    def test_a_large_game_is_sent_whole_and_says_how_far_it_is(self):
        self.ask("status", {})
        body, seen = os.urandom(1 << 20) * 20, []
        run = server.adb_run

        def slow(*args, **more):
            done = run(*args, **more)
            if args[0] == "push":
                seen.append(self.ask("progress", {"stick": "ABCD-1234"})[1]["bytes"])
            return done
        with mock.patch.object(server, "adb_run", slow):
            self.assertTrue(self.write("ROMs/fbneo/big.zip", body)[1]["ok"])
        self.assertEqual(self.read("ROMs/fbneo/big.zip"), body)
        self.assertEqual(len(seen), 1)
        self.assertGreaterEqual(seen[0], len(body))

    def test_a_full_stick_is_told_before_anything_is_sent(self):
        self.ask("status", {})
        with mock.patch.object(server, "adb_free", lambda out: 1000):
            out = self.write("ROMs/nes/New.nes", b"x" * 2000)[1]
        self.assertEqual((out["ok"], out["full"]), (False, True))
        self.assertFalse(os.path.exists(os.path.join(self.stick, "ROMs", "nes", "New.nes")))
        self.assertFalse(os.path.exists(os.path.join(self.stick, server.ADB_PART)))

    def test_coins_and_the_naomi_settings_keep_the_users_lines(self):
        self.ask("status", {})
        ask = lambda what, **more: self.ask(what, {"stick": "ABCD-1234", **more})
        self.file("cabinet-kit/kit.txt", b"202612191-abc")
        server.write_buttons(self.stick, "ours19")
        mine = "cabinet-kit/config/FinalBurn Neo/"
        self.file(mine + "galaga.cfg", b'video_smooth = "true"\n')
        self.file(mine + "pacman.cfg", b'input_player1_select_btn = "96"\ninput_player2_select = "num5"\n')
        self.assertEqual(ask("coins", games={"fbneo": {"galaga": True, "pacman": False, "mushisam": False}})[1], {"ok": True, "changed": 2, "smooth": 1})
        self.assertEqual(sorted(self.read(mine + "galaga.cfg").decode().split("\n")), ["", 'input_player1_select_btn = "96"', 'input_player2_select = "num5"', 'video_smooth = "true"'])
        self.assertFalse(os.path.exists(os.path.join(self.stick, *(mine + "pacman.cfg").split("/"))), "nothing else was in it")
        self.assertEqual(ask("coins", games={"fbneo": {"galaga": True}})[1]["changed"], 0)
        self.assertEqual(ask("coins", games={"fbneo": {"../x": True}})[0], 400)
        self.assertEqual(ask("coins", games={"other": {"x": True}})[0], 400)
        self.assertEqual(ask("naomi")[1], {"ok": True, "written": 1})
        self.assertEqual(ask("naomi")[1], {"ok": True, "written": 0})
        # Settings that do not come over whole are never replaced.
        run = server.adb_run

        def lossy(*args, **more):
            done = run(*args, **more)
            if args[0] == "pull":
                os.unlink(os.path.join(args[2], "FinalBurn Neo", "galaga.cfg"))
            return done
        with mock.patch.object(server, "adb_run", lossy):
            self.assertIn("could not be read", ask("coins", games={"fbneo": {"galaga": False}})[1]["error"])
        self.assertIn(b"video_smooth", self.read(mine + "galaga.cfg"))

    def test_other_sites_and_other_sticks_are_refused(self):
        self.ask("status", {})
        self.assertEqual(self.write(self.THEME, b"x", origin="https://example.com")[0], 403)
        self.assertEqual(self.ask("status", {}, origin="https://example.com")[0], 403)
        self.assertEqual(self.ask("write?stick=ABCD-1234", b"x", "text/plain")[0], 415)
        self.assertIn("does not answer", self.write(self.THEME, b"x", stick="FFFF-0000")[1]["error"])
        self.assertEqual(self.read(self.THEME), b"old look")

    def test_kiosk_mode_goes_on_and_off_and_changes_only_its_lines(self):
        self.ask("status", {})
        ask = lambda what, **more: self.ask(what, {"stick": "ABCD-1234", **more})[1]
        self.assertEqual(ask("buttons"), {"ok": True, "buttons": None, "kiosk": False, "arcadeFresh": False, "arcadeKeys": False}, "no kit on this stick")
        self.file("cabinet-kit/kit.txt", b"202612191-abc")
        self.file("Android/data/com.retroarch/files/config/Snes9x/Snes9x.cfg", b'video_smooth = "true"\n')
        self.assertIn("not set by this manager yet", ask("kiosk", on=True)["error"])
        for way, button in (("ours17", "96"), ("kit", "nul")):
            server.write_buttons(self.stick, way)
            tree = lambda: {p: self.read(p) for p, size, _ in ask("tree")["files"] if size is not None}
            before = tree()
            self.assertEqual(ask("buttons"), {"ok": True, "buttons": way, "kiosk": False, "arcadeFresh": True, "arcadeKeys": True})
            self.assertEqual(ask("kiosk", on=True), {"ok": True, "buttons": way, "kiosk": True, "arcadeFresh": True, "arcadeKeys": True})
            self.assertEqual(ask("buttons"), {"ok": True, "buttons": way, "kiosk": True, "arcadeFresh": True, "arcadeKeys": True})
            locked = tree()
            changed = [p for p in locked if locked[p] != before.get(p)]
            self.assertEqual((len(changed), set(locked)), (24, set(before)), way)
            for p in changed:
                was, now = (dict(line.split(" = ") for line in t[p].decode().splitlines()) for t in (before, locked))
                differ = {k for k in now if now[k] != was[k]}
                self.assertLessEqual(differ, {"input_menu_toggle_gamepad_combo", "input_menu_toggle_btn"}, p)
                self.assertEqual(now["input_menu_toggle_gamepad_combo"], '"0"')
                self.assertNotIn(now["input_menu_toggle_btn"], ('"99"', '"96"'))
            self.assertEqual(ask("kiosk", on=False)["kiosk"], False)
            after = tree()
            self.assertEqual({p: sorted(t.splitlines()) for p, t in after.items()}, {p: sorted(t.splitlines()) for p, t in before.items()})
            self.assertIn(f'input_menu_toggle_btn = "{button}"'.encode(), after["cabinet-kit/config/Snes9x/Snes9x.cfg"])
        self.assertEqual(self.ask("kiosk", {"stick": "ABCD-1234", "on": "yes"})[0], 400)

    def test_the_menu_starts_again_only_when_it_is_in_front(self):
        self.ask("status", {})
        self.say("front.txt", "com.retroarch")
        self.assertEqual(self.ask("restart", {"stick": "ABCD-1234"})[1]["restarted"], False)
        self.assertFalse(os.path.exists(os.path.join(self.folder, "cabinet", "log.txt")))
        self.say("front.txt", "org.pegasus_frontend.android")
        self.assertEqual(self.ask("restart", {"stick": "ABCD-1234"})[1]["restarted"], True)
        with open(os.path.join(self.folder, "cabinet", "log.txt")) as f:
            self.assertEqual([line.split()[1] for line in f], ["force-stop", "start"])


class UsbMatchTest(Running):
    """Free space of the stick: /usb/match. Nothing is written. The drives searched are temporary folders only
    (SONICRETROARCH_TEST_DRIVE_ROOTS), so no real drive is read or written."""

    def setUp(self):
        super().setUp()
        self.stick = os.path.join(self.folder, "stick")
        self.other = os.path.join(self.folder, "other")
        for d in (self.stick, self.other):
            os.makedirs(d)
        roots = mock.patch.dict(os.environ, {server.TEST_ROOTS_ENV: os.pathsep.join((self.other, self.stick))})
        roots.start()
        self.addCleanup(roots.stop)

    def post_json(self, path, data, headers=None, raw=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        h = {"Content-Type": "application/json", "Origin": f"http://localhost:{self.port}", **(headers or {})}
        c.request("POST", path, raw if raw is not None else json.dumps(data).encode(), h)
        r = c.getresponse()
        body = r.read()
        return r.status, (json.loads(body) if r.status == 200 else None)

    def test_match_gives_the_size_of_the_kits_cfg(self):
        # Chrome hides .cfg files from web pages, so the stick check asks here.
        os.makedirs(os.path.join(self.stick, "cabinet-kit"))
        with open(os.path.join(self.stick, "cabinet-kit", "retroarch.cfg"), "wb") as f:
            f.write(b"1234567")
        self.assertEqual(self.post_json("/usb/match", {"entries": [{"name": "cabinet-kit", "size": None}]})[1]["kitCfg"], 7)

    def kit(self, version="202612191-abc", installed=True):
        os.makedirs(os.path.join(self.stick, "cabinet-kit"), exist_ok=True)
        with open(os.path.join(self.stick, "cabinet-kit", "kit.txt"), "w") as f:
            f.write(version)
        page = [{"name": "cabinet-kit", "size": None}]
        if installed:
            os.makedirs(os.path.join(self.stick, "Android", "data", "com.retroarch", "files"), exist_ok=True)
            page.append({"name": "Android", "size": None})
        return page

    def files(self):
        out = {}
        for d, _, names in os.walk(self.stick):
            for n in names:
                with open(os.path.join(d, n), encoding="utf-8") as f:
                    out[os.path.relpath(os.path.join(d, n), self.stick).replace(os.sep, "/")] = f.read()
        return out

    def test_faster_naomi_settings(self):
        page = self.kit()
        places = ["Android/data/com.retroarch/files/config/Flycast/naomi.opt", "cabinet-kit/config/Flycast/naomi.opt"]
        self.assertEqual(self.post_json("/usb/naomi", {"entries": page}), (200, {"ok": True, "written": 2}))
        files = self.files()
        self.assertEqual(sorted(n for n in files if "Flycast" in n), places)
        lines = files[places[0]].splitlines()
        for line in ('reicast_enable_dsp = "disabled"', 'reicast_auto_skip_frame = "some"', 'reicast_alpha_sorting = "per-strip (fast, least accurate)"',
                     'reicast_delay_frame_swapping = "disabled"', 'reicast_anisotropic_filtering = "off"', 'reicast_force_freeplay = "enabled"'):
            self.assertIn(line, lines)
        # The user's own changes stay.
        with open(os.path.join(self.stick, *places[0].split("/")), "w") as f:
            f.write('reicast_enable_dsp = "enabled"\n')
        self.assertEqual(self.post_json("/usb/naomi", {"entries": page})[1], {"ok": True, "written": 0})
        self.assertEqual(self.files()[places[0]], 'reicast_enable_dsp = "enabled"\n')
        self.assertFalse([n for n in self.files() if n.endswith(".tmp")])
        self.assertEqual(self.post_json("/usb/naomi", {"entries": "x"})[0], 400)
        self.assertFalse(self.post_json("/usb/naomi", {"entries": [{"name": "another stick", "size": 1}]})[1]["ok"])

    def test_buttons_ours_and_back_to_the_kits(self):
        page = self.kit()
        way = lambda: self.post_json("/usb/match", {"entries": page})[1]["buttons"]
        self.assertEqual(way(), "none")
        mine = os.path.join(self.stick, "Android", "data", "com.retroarch", "files", "config", "Snes9x")
        os.makedirs(mine)
        with open(os.path.join(mine, "Snes9x.cfg"), "w") as f:
            f.write('video_smooth = "true"\nquit_press_twice = "true"\n')
        self.assertEqual(self.post_json("/usb/buttons", {"entries": page, "way": "ours19"}), (200, {"ok": True}))
        self.assertEqual(way(), "ours19")
        files = self.files()
        self.assertEqual(len([n for n in files if n.endswith(".cfg")]), 24, "12 emulators in two places")
        self.assertFalse([n for n in files if n.endswith(".tmp")])
        self.assertEqual(files["cabinet-kit/config/Genesis Plus GX/Genesis Plus GX.cfg"].splitlines(), [
            'input_menu_toggle_gamepad_combo = "0"', 'input_enable_hotkey_btn = "108"', 'input_menu_toggle_btn = "99"',
            'quit_press_twice = "false"', 'notification_show_config_override_load = "false"', 'input_hotkey_block_delay = "30"'])
        self.assertEqual(sorted(n.split("/")[-1] for n in files if 'savestate_auto_load = "false"' in files[n].splitlines()),
                         sorted(["FinalBurn Neo.cfg", "MAME 2003-Plus.cfg", "MAME 2010.cfg"] * 2), "arcade games start fresh, console games do not")
        for n, t in files.items():
            if n.endswith(".cfg"):
                arcade = n.split("/")[-1] in ("FinalBurn Neo.cfg", "MAME 2003-Plus.cfg", "MAME 2010.cfg")
                self.assertEqual('input_player1_select = "num8"\ninput_player1_select_btn = "200"\n' in t, arcade, f"{n}: 2P is the coin in arcade games only")
        snes = files["Android/data/com.retroarch/files/config/Snes9x/Snes9x.cfg"]
        self.assertTrue(snes.startswith('video_smooth = "true"\n'), "another setting of the user stays")
        self.assertEqual(snes.count("quit_press_twice"), 1)
        self.post_json("/usb/buttons", {"entries": page, "way": "ours17"})
        self.assertEqual(way(), "ours17")
        self.assertIn('input_menu_toggle_btn = "96"', self.files()["cabinet-kit/config/Flycast/Flycast.cfg"])
        self.post_json("/usb/buttons", {"entries": page, "way": "kit"})
        self.assertEqual(way(), "kit")
        text = self.files()["Android/data/com.retroarch/files/config/Snes9x/Snes9x.cfg"]
        for line in ('video_smooth = "true"', 'input_menu_toggle_gamepad_combo = "7"', 'input_enable_hotkey_btn = "nul"', 'input_menu_toggle_btn = "nul"', 'quit_press_twice = "true"'):
            self.assertIn(line, text.splitlines())
        self.assertNotIn("input_hotkey_block_delay", text)
        # The kit's buttons, but written before arcade games started fresh: still the kit's, and the page is told what is missing.
        fresh = lambda: self.post_json("/usb/match", {"entries": page})[1]["arcadeFresh"]
        self.assertTrue(fresh())
        neo = os.path.join(self.stick, "cabinet-kit", "config", "FinalBurn Neo", "FinalBurn Neo.cfg")
        with open(neo) as f:
            lines = f.read()
        self.assertNotIn("input_player1_select", lines)
        with open(neo, "w") as f:
            f.write(lines.replace('savestate_auto_load = "false"\n', ""))
        self.assertEqual((way(), fresh()), ("kit", False))
        # Written before 1P's coin was fixed: not complete, so the page offers to write them again.
        self.post_json("/usb/buttons", {"entries": page, "way": "ours19"})
        with open(os.path.join(mine, "Snes9x.cfg"), "w") as f:
            f.write(files["Android/data/com.retroarch/files/config/Snes9x/Snes9x.cfg"].replace('input_hotkey_block_delay = "30"\n', ""))
        self.assertEqual(way(), "none")
        self.post_json("/usb/buttons", {"entries": page, "way": "ours19"})
        self.assertEqual(way(), "ours19")
        os.remove(os.path.join(mine, "Snes9x.cfg"))
        self.assertEqual(way(), "none", "one emulator that is not set")

    def test_kiosk_mode_is_written_with_the_buttons(self):
        page = self.kit()
        now = lambda: [self.post_json("/usb/match", {"entries": page})[1][k] for k in ("buttons", "kiosk")]
        for way, button in (("ours19", "201"), ("ours17", "202"), ("kit", "nul")):
            self.assertEqual(self.post_json("/usb/buttons", {"entries": page, "way": way, "kiosk": True}), (200, {"ok": True}))
            self.assertEqual(now(), [way, True])
            lines = self.files()["cabinet-kit/config/FinalBurn Neo/FinalBurn Neo.cfg"].splitlines()
            self.assertIn(f'input_menu_toggle_btn = "{button}"', lines)
            self.assertIn('input_menu_toggle_gamepad_combo = "0"', lines)
            self.post_json("/usb/buttons", {"entries": page, "way": way})
            self.assertEqual(now(), [way, False])
        self.assertEqual(self.post_json("/usb/buttons", {"entries": page, "way": "kit", "kiosk": 1})[0], 400)

    def test_player_2_is_no_keyboard_in_mame_2003_plus(self):
        page = self.kit()
        keys = lambda: self.post_json("/usb/match", {"entries": page})[1]["arcadeKeys"]
        places = [d + "/MAME 2003-Plus/MAME 2003-Plus.opt" for d in ("Android/data/com.retroarch/files/config", "cabinet-kit/config")]
        mine = os.path.join(self.stick, *places[0].split("/"))
        os.makedirs(os.path.dirname(mine))
        with open(mine, "w") as f:
            f.write('mame2003-plus_input_interface = "simultaneous"\nmame2003-plus_skip_warnings = "enabled"\n')
        self.assertFalse(keys())
        for way in ("ours19", "kit"):
            self.post_json("/usb/buttons", {"entries": page, "way": way})
            self.assertTrue(keys())
            files = self.files()
            self.assertEqual(files[places[0]], 'mame2003-plus_skip_warnings = "enabled"\nmame2003-plus_input_interface = "retropad"\n')
            self.assertEqual(files[places[1]], 'mame2003-plus_input_interface = "retropad"\n')
            for d in ("Android/data/com.retroarch/files/config", "cabinet-kit/config"):
                self.assertEqual(files[d + "/FinalBurn Neo/FinalBurn Neo.opt"], 'fbneo-diagnostic-input = "None"\n', "a held Start opens no test menu")
        for core in ("MAME 2003-Plus", "FinalBurn Neo"):
            path = os.path.join(self.stick, "cabinet-kit", "config", core, core + ".opt")
            os.remove(path)
            self.assertFalse(keys())
            self.post_json("/usb/buttons", {"entries": page, "way": "ours19"})
            self.assertTrue(keys())

    def test_a_free_button_is_a_coin_too(self):
        page = self.kit()
        send = lambda games: self.post_json("/usb/coins", {"entries": page, "games": games})
        places = ("Android/data/com.retroarch/files/config", "cabinet-kit/config")
        mine = os.path.join(self.stick, *places[0].split("/"), "FinalBurn Neo", "dkong.cfg")
        os.makedirs(os.path.dirname(mine))
        with open(mine, "w") as f:
            f.write('video_smooth = "true"\n')
        coin = 'input_player1_select_btn = "96"\ninput_player2_select = "num5"\n'
        games = {"fbneo": {"dkong": True, "mslug": False}, "mame2003plus": {"ssrdrjbd": True}}
        self.assertEqual(send(games), (200, {"ok": True, "changed": 2, "smooth": 0}))
        files = self.files()
        for d in places:
            self.assertEqual(files[d + "/MAME 2003-Plus/ssrdrjbd.cfg"], coin)
            self.assertNotIn(d + "/FinalBurn Neo/mslug.cfg", files)
        self.assertEqual(files[places[0] + "/FinalBurn Neo/dkong.cfg"], 'video_smooth = "true"\n' + coin, "another setting of the user stays")
        self.assertEqual(send(games)[1]["changed"], 0)
        # Back to the kit's buttons: only our lines go. A game that is not named stays as it is.
        self.assertEqual(send({"fbneo": {"dkong": False}})[1]["changed"], 1)
        files = self.files()
        self.assertEqual(files[places[0] + "/FinalBurn Neo/dkong.cfg"], 'video_smooth = "true"\n')
        self.assertNotIn(places[1] + "/FinalBurn Neo/dkong.cfg", files)
        self.assertEqual(files[places[1] + "/MAME 2003-Plus/ssrdrjbd.cfg"], coin)
        self.assertFalse([n for n in files if n.endswith(".tmp")])
        before = self.files()
        for bad in ({"fbneo": {"../x": True}}, {"fbneo": {"a": 1}}, {"other": {"a": True}}, {"fbneo": ["a"]}, "x"):
            self.assertEqual(send(bad)[0], 400, bad)
        self.assertEqual(self.post_json("/usb/coins", {"entries": page, "games": games}, {"Origin": "https://example.com"})[0], 403)
        self.assertFalse(self.post_json("/usb/coins", {"entries": [{"name": "other", "size": 3}], "games": games})[1]["ok"])
        self.assertEqual(self.files(), before)

    def test_mushihime_sama_has_no_snapshots(self):
        page = self.kit()
        send = lambda games: self.post_json("/usb/coins", {"entries": page, "games": games})[1]
        places = ("Android/data/com.retroarch/files/config", "cabinet-kit/config")
        lines = 'input_save_state = "nul"\nsavestate_auto_save = "false"\n'
        self.assertEqual(send({"fbneo": {"mslug": False}, "mame2003plus": {"mushisam": False}})["smooth"], 0, "only this game, only in FinalBurn Neo")
        self.assertFalse([n for n in self.files() if "mushisam" in n])
        for coin in (False, True):  # with the kit's buttons and with ours: the game uses three buttons, but a wrong list must not break it
            self.assertEqual(send({"fbneo": {"mushisam": coin, "mslug": False}})["smooth"], 0 if coin else 1)
            for d in places:
                self.assertTrue(self.files()[d + "/FinalBurn Neo/mushisam.cfg"].startswith(lines))
        self.assertNotIn(places[0] + "/FinalBurn Neo/mslug.cfg", self.files())
        # The user's own file stays, and the other place still gets ours.
        mine = os.path.join(self.stick, *places[0].split("/"), "FinalBurn Neo", "mushisam.cfg")
        with open(mine, "w") as f:
            f.write('input_save_state = "f2"\n')
        os.remove(os.path.join(self.stick, *places[1].split("/"), "FinalBurn Neo", "mushisam.cfg"))
        self.assertEqual(send({"fbneo": {"mushisam": False}})["smooth"], 1)
        files = self.files()
        self.assertEqual(files[places[0] + "/FinalBurn Neo/mushisam.cfg"], 'input_save_state = "f2"\n')
        self.assertEqual(files[places[1] + "/FinalBurn Neo/mushisam.cfg"], lines)
        self.assertEqual(send({"fbneo": {"mushisam": False}})["smooth"], 0)
        self.assertFalse([n for n in files if n.endswith(".tmp")])

    def test_buttons_only_with_kit_1_3(self):
        page = self.kit("202612161-abc")
        self.assertIsNone(self.post_json("/usb/match", {"entries": page})[1]["buttons"])
        before = self.files()
        self.assertFalse(self.post_json("/usb/buttons", {"entries": page, "way": "ours19"})[1]["ok"])
        self.assertEqual(self.files(), before)
        page = self.kit(installed=False) + [{"name": "Android", "size": None}]
        self.assertTrue(self.post_json("/usb/buttons", {"entries": page, "way": "ours19"})[1]["ok"])

    def test_buttons_refuses_what_is_not_from_the_page(self):
        page = self.kit(installed=False)
        before = self.files()
        for bad in ({"entries": page, "way": "x"}, {"entries": page}, {"entries": "x", "way": "kit"}, {"way": "kit"}, {"entries": page, "way": ["kit"]}):
            self.assertEqual(self.post_json("/usb/buttons", bad)[0], 400, bad)
        self.assertEqual(self.post_json("/usb/buttons", {"entries": page, "way": "kit"}, {"Origin": "https://example.com"})[0], 403)
        self.assertFalse(self.post_json("/usb/buttons", {"entries": [{"name": "other", "size": 3}], "way": "kit"})[1]["ok"])
        self.assertEqual(self.files(), before)
        # Not set up on a cabinet yet: only the kit's own folder, which the setup copies.
        self.assertTrue(self.post_json("/usb/buttons", {"entries": page, "way": "ours19"})[1]["ok"])
        self.assertFalse(os.path.exists(os.path.join(self.stick, "Android")))
        self.assertEqual(self.post_json("/usb/match", {"entries": page})[1]["buttons"], "ours19")

    def test_match_finds_free_space_by_the_top_folder(self):
        # Chrome names a drive root "\", so the page sends the root's names and file sizes instead. Nothing is written.
        os.makedirs(os.path.join(self.stick, "ROMs"))
        os.makedirs(os.path.join(self.stick, "System Volume Information"))
        with open(os.path.join(self.stick, "README.txt"), "wb") as f:
            f.write(b"12345")
        page = [{"name": "ROMs", "size": None}, {"name": "README.txt", "size": 5}]
        status, body = self.post_json("/usb/match", {"entries": page})
        self.assertEqual(status, 200)
        self.assertTrue(body["ok"])
        self.assertEqual(body["root"], self.stick)
        self.assertGreater(body["total"], 0)
        self.assertIsInstance(body["fs"], str)
        self.assertIsNone(body["kitCfg"])
        self.assertEqual(self.post_json("/usb/match", {"entries": [{"name": "ROMs", "size": None}, {"name": "README.txt", "size": 6}]}),
                         (200, {"ok": False}), "size differs")
        self.assertEqual(self.post_json("/usb/match", {"entries": page[:1]}), (200, {"ok": False}), "a file is missing in the list")
        status, body = self.post_json("/usb/match", {"entries": []})
        self.assertEqual((status, body.get("root")), (200, self.other), "a blank stick")
        os.makedirs(os.path.join(self.other, "ROMs"))
        with open(os.path.join(self.other, "README.txt"), "wb") as f:
            f.write(b"54321")
        self.assertEqual(self.post_json("/usb/match", {"entries": page}), (200, {"ok": False}), "two drives match")
        for bad in (None, "x", [1], [{"name": 5}], [{"name": "a", "size": -1}]):
            self.assertEqual(self.post_json("/usb/match", {"entries": bad})[0], 200 if isinstance(bad, list) and bad and isinstance(bad[0], dict) else 400, bad)
        self.assertEqual(self.post_json("/usb/match", {"entries": page}, {"Origin": "https://example.com"})[0], 403)

    def test_only_from_the_page(self):
        for headers in ({"Origin": "https://example.com"}, {"Origin": "null"}, {"Host": "example.com"}):
            self.assertEqual(self.post_json("/usb/match", {"entries": []}, headers)[0], 403, headers)
        self.assertEqual(self.post_json("/usb/match", {"entries": []}, {"Content-Type": "text/plain"})[0], 415)
        self.assertEqual(self.post_json("/usb/match", None, raw=b"not json")[0], 400)
        self.assertEqual(self.post_json("/usb/match", None, raw=b"[1]")[0], 400)
        # Too big: answered from the headers alone, the body is never read.
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        self.addCleanup(c.close)
        c.putrequest("POST", "/usb/match")
        for k, v in (("Content-Type", "application/json"), ("Origin", f"http://localhost:{self.port}"), ("Content-Length", str(server.BODY_LIMIT + 1))):
            c.putheader(k, v)
        c.endheaders()
        self.assertEqual(c.getresponse().status, 413)


if __name__ == "__main__":
    unittest.main()
