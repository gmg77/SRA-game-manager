"""Pattern checks on the control card that the manager adds to the kit's Pegasus theme (THEME_BLOCK in app/index.html).
Pegasus itself (Qt 5) is not run here. Run from the manager folder: python -m unittest discover tests"""
import os
import re
import unittest

PAGE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "app", "index.html")


# Names that Qt 5's QML does not allow. Qt 6 allows them, so a check there says nothing: on a cabinet the whole menu stayed black
# with "Theme loading failed", because one variable was called "long" (2026-12-25).
QT5_RESERVED = ("abstract boolean byte char double final float goto implements int interface long native package private protected public "
                "short static synchronized throws transient volatile").split()


def reserved_names(code):
    """[(line, word)] of the reserved names in QML code. Comments, texts, and the types after "property" are allowed."""
    found = []
    for number, line in enumerate(code.splitlines(), 1):
        line = re.sub(r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'', '""', line)
        line = re.sub(r"(^|\s)//.*", "", line)
        line = re.sub(r"\bproperty (?:int|double)\b", "property", line)
        found += [(number, word) for word in re.findall(r"\b(?:" + "|".join(QT5_RESERVED) + r")\b", line)]
    return found


class Qt5NamesTest(unittest.TestCase):
    def test_the_menu_has_no_names_that_qt5_does_not_allow(self):
        with open(os.path.join(os.path.dirname(PAGE), "templates", "menu-look.qml"), encoding="utf-8") as f:
            menu = f.read()
        self.assertGreater(len(menu), 50000)
        self.assertEqual(reserved_names(menu), [])

    def test_the_control_card_has_no_names_that_qt5_does_not_allow(self):
        with open(PAGE, encoding="utf-8") as f:
            page = f.read()
        block = re.findall(r"^'(.*)'[,;]?$", page[page.index("const THEME_BLOCK=["):page.index("const THEME_KEY_LINE=")], re.M)
        self.assertGreater(len(block), 10)
        key_line = re.search(r"const THEME_KEY_LINE='(.*)';", page).group(1)
        self.assertEqual(reserved_names("\n".join(block + [key_line])), [])

    def test_the_check_finds_the_name_that_broke_the_menu(self):
        self.assertEqual(reserved_names('var a, long = 2; // long\nproperty int size: 3\ntext: "a long, short text"'), [(1, "long")])


class ControlCardTest(unittest.TestCase):
    def setUp(self):
        with open(PAGE, encoding="utf-8") as f:
            page = f.read()
        self.block = re.findall(r"^'(.*)'[,;]?$", page[page.index("const THEME_BLOCK=["):page.index("const THEME_KEY_LINE=")], re.M)
        self.key_line = re.search(r"const THEME_KEY_LINE='(.*)';", page).group(1)

    def test_the_key_line_asks_the_card_first(self):
        self.assertIn("if (cardKey(event)) { event.accepted = true; return; }", self.key_line)

    def test_the_card_comes_when_a_game_is_chosen_and_any_button_starts_it(self):
        block = "\n".join(self.block)
        self.assertIn('property string cardPicture: cardGame ? cardGame.assets.panel || cardGame.assets.titlescreen || "" : ""', block)
        key = block[block.index("function cardKey(event) {"):block.index("onGameIndexChanged")]
        # Only a new press of "play" on a game with a picture opens it, and it is the one place that does.
        self.assertIn('if (cardPicture === "" || event.isAutoRepeat || !api.keys.isAccept(event)) return false;', key)
        self.assertEqual(block.count("cardShown = true"), 1)
        self.assertGreater(key.index("cardShown = true"), key.index("isAccept(event)) return false;"))
        # The same press, held or sent twice, does not start the game.
        self.assertIn("if (cardFresh.running || cardShown && event.isAutoRepeat) return true;", key)
        # The joystick goes back, before the line that starts the game with the menu's own function.
        self.assertLess(key.index("event.key === Qt.Key_Down) return true;"), key.index("if (root.play) root.play(); else root.launch();"))

    def test_the_picture_is_read_after_a_rest_and_hidden_by_every_move(self):
        block = "\n".join(self.block)
        self.assertIn("Timer { id: cardTimer; interval: 500; running: true; onTriggered: root.cardNear = true }", block)
        self.assertIn("function cardWait() { cardShown = false; cardNear = false; cardTimer.restart(); }", block)
        self.assertIn("onGameIndexChanged: cardWait()", block)
        self.assertIn("onCollectionIndexChanged: cardWait()", block)
        self.assertEqual(re.findall(r"source: (.*)", block), ['root.cardNear ? root.cardPicture : ""'])
        # The grid under it is dimmed, not hidden.
        self.assertRegex(block, r"Rectangle \{ anchors\.fill: parent; color: \"#000000\"; opacity: 0\.\d+ \}")

    def test_card_never_takes_focus_or_keys(self):
        block = "\n".join(self.block)
        for word in ("focus", "Keys.", "forceActiveFocus", "MouseArea"):
            self.assertNotIn(word, block)


class MenuLookTest(unittest.TestCase):
    def setUp(self):
        with open(PAGE, encoding="utf-8") as f:
            self.page = f.read()
        with open(os.path.join(os.path.dirname(PAGE), "templates", "menu-look.qml"), encoding="utf-8") as f:
            self.menu = f.read()

    def test_the_page_knows_the_version_of_the_menu_file(self):
        """Raise both when menu-look.qml changes in a way that sticks with an older one need."""
        self.assertEqual(re.search(r"^// version: (\d+)$", self.menu, re.M)[1], re.search(r"const LOOK_VERSION=(\d+)", self.page)[1])
        # Recently played: the page says how many games it has.
        self.assertEqual(re.search(r"old\.length && list\.length < (\d+)", self.menu)[1], re.search(r"Add a menu with the last (\d+) games", self.page)[1])

    def test_a_change_of_system_does_not_draw_an_effect_again(self):
        # Each system has its own color. All cranes drawn again for it stopped the cabinet's menu for 0.6 seconds at each change (measured 2026-12-31).
        def part(start, end):
            return self.menu.split(start, 1)[1].split(end, 1)[0]
        cranes = part("        id: flyer\n", "        delegate: flyer\n")
        self.assertNotIn("onToneChanged", cranes)
        self.assertIn("root.plainLook[2]", cranes)
        self.assertNotIn("onToneChanged", part("root.matrixStreams()", "// Invaders:"))
        self.assertIn("onToneChanged: newTone.restart()", part("// Invaders: four rows", "// Lament:"))

    def test_the_drawn_effects_are_the_same_in_the_page_and_the_menu(self):
        def code(text, start, end):
            part = text[text.index(start):text.index(end)]
            return [line.strip() for line in part.splitlines() if line.strip()]

        for start, end, least in (("// Border effects: from here", "// End of the border effects.", 150),
                                  ("// Game stats: from here", "// End of the game stats.", 40),
                                  ("// Arcade buttons: from here", "// End of the arcade buttons.", 50),
                                  ("// Cherry blossoms: from here", "// End of the cherry blossoms.", 60),
                                  ("// D12: from here", "// End of D12.", 150),
                                  ("// Flying toasters: from here", "// End of the flying toasters.", 150),
                                  ("// ESCHER: from here", "// End of ESCHER.", 150),
                                  ("// Matrix: from here", "// End of Matrix.", 100),
                                  ("// Origami: from here", "// End of Origami.", 60),
                                  ("// Invaders: from here", "// End of Invaders.", 50),
                                  ("// Lament: from here", "// End of Lament.", 250)):
            with self.subTest(start):
                self.assertEqual(code(self.page, start, end), code(self.menu, start, end))
                self.assertGreater(len(code(self.page, start, end)), least)
                # What Chrome takes and the cabinet's Qt 5.15 does not: old reserved words as names, unshift, which can lose an entry,
                # and transform, which it does in the wrong order.
                plain = "\n".join(re.sub(r'//.*|"[^"]*"', "", line) for line in code(self.menu, start, end))
                self.assertEqual(re.findall(r"\.unshift\(|\.transform\(|\b(?:long|short|int|float|double|char|byte|final|native|goto|let|const)\b|=>|`", plain), [])

    def test_the_cover_flow_is_only_loaded_when_it_is_chosen(self):
        # The grid must stay as it is: the cover flow is one Loader, and the file as it is here shows the grid.
        self.assertIn('property string layout: "grid"\n', self.menu)
        self.assertEqual(self.menu.count("// Cover flow: the other layout."), 1)
        part = self.menu.split("// Cover flow: the other layout.", 1)[1].split("\n    }\n", 1)[0]
        self.assertIn("active: root.covers\n", part)
        self.assertIn("model: root.covers ? 0 : root.perPage", self.menu)
        # Another system has another color: nothing is drawn again for it (see the test above), and only put() moves the covers.
        self.assertNotIn("requestPaint", part)
        # Only the logo and icon of the open system wait for their picture, which is there already: those of the neighbors are read before.
        self.assertEqual(part.count("asynchronous: true"), part.count("Image {") - 2)
        # It shows what the manager's preview shows: sizes, the spring and the length of a list that goes round.
        self.assertIn("FLOW_CARD=[375,500,.595,560]", self.page)
        for word in ("Math.min(375, 500 * a)", "Math.min(560, 500 * a)", "0.595 + 0.405 * k", "169 * (goal - p) - 26 * v", "count >= 11"):
            self.assertIn(word, part)
        self.assertIn("169*(FLOW.to-FLOW.at)-26*FLOW.speed", self.page)
        self.assertIn("flowRound=n=>n>=11", self.page)
        # A box looks the same there and here: how far it is turned, how thick it is and how far away we stand.
        for here, there in (('sides === "spines" ? 90 : 52', "turned:[52,18],spines:[90,0]"), ("Math.min(0.17, Math.max(0.09, s.thick))", "Math.min(.17,Math.max(.09,spine.width/spine.height))"),
                            ("w * Math.sin(a) / 1024", "FLOW_FAR=1024")):
            self.assertIn(here, part)
            self.assertIn(there, self.page)

    def test_the_background_of_the_cover_flow_is_below_the_effects(self):
        self.assertEqual(self.menu.count("// The background of the cover flow,"), 1)
        at = self.menu.index("// The background of the cover flow,")
        self.assertLess(at, self.menu.index("// Speed: bundles of three parallel streaks"))
        part = self.menu[at:].split("\n    }\n", 1)[0]
        self.assertIn("active: root.covers\n", part)
        for name in ("sra-flow-1.png", "sra-flow-2.png", "sra-flow-noise.png"):
            self.assertIn(name, self.page)
        self.assertIn('"assets/sra-flow-" + (index + 1) + ".png"', part)
        self.assertIn('"assets/sra-flow-noise.png"', part)
        # The program of the skies comes from the page, so that there is only one. Every value it asks for is there.
        self.assertIn('property string skyCode: ""\n', self.menu)
        code = self.page.split("const SKY_CODE=`", 1)[1].split("`;", 1)[0]
        for kind, name in re.findall(r"uniform (\w+) (\w+);", code):
            if name != "qt_Opacity":
                self.assertRegex(part, rf"property \w+ {name}: ")
        self.assertIn("SKIES={aurora:1,north:2,smoke:3}", self.page)
        self.assertIn('["", "aurora", "north", "smoke"]', part)

    def test_the_game_that_starts_is_the_one_on_the_screen(self):
        # After the red button no other button moves the menu, and in a moving row red is for the cover in the middle. Both before the control picture.
        keys = self.menu[self.menu.index("    Keys.onPressed: {"):self.menu.index("        // CONTROL-CARD-KEY")]
        self.assertIn("        if (away) {\n            event.accepted = true;\n            return;\n        }\n", keys)
        self.assertIn("api.keys.isAccept(event))\n            flowRow.item.settle();", keys)
        self.assertIn("var number = Math.round(at);", self.menu)

    def test_a_change_of_system_fills_the_row_once_and_a_shelf_bit_by_bit(self):
        self.assertIn("onMenuChanged: Qt.callLater(flow.snap)\n                onCountChanged: Qt.callLater(flow.snap)", self.menu)
        self.assertIn('reach = sides === "spines" ? 4 : 99;', self.menu)

    def test_every_effect_ends_at_the_shelf_in_the_cover_flow(self):
        # Nothing of the older effects flies over the floor below the games, and the skies bring none of them along.
        parts = re.findall(r"\n    Repeater \{\n(?:        id: \w+\n)?(?:        parent: (.*)\n)?        model: (.*(?:root\.floating|root\.signs).*)\n", self.menu)
        self.assertEqual(len(parts), 16)
        for parent, model in parts:
            self.assertEqual(parent, "root.covers ? shelf : root", model)
            self.assertNotIn("floating !==", model)
        self.assertIn("Item { id: shelf; visible: root.covers; width: root.width; height: 562 * root.u; clip: true }", self.menu)
        self.assertIn("x.rect(0,0,V,562);x.clip();paintLook(", self.page)

    def test_a_game_that_does_not_start_leaves_the_menu_as_it_was(self):
        # Pegasus only shows a message then. The menu waited for a game to end: no music, no animations, no settings, and one play too many (2026-12-31).
        part = self.menu[self.menu.index("function notStarted()"):self.menu.index("// Game stats. Pegasus stops")]
        for word in ("stats.games[stats.now[0]]", 'memory.set("sraRecent", recentBefore)', "away = false", "startMusic()"):
            self.assertIn(word, part)
        self.assertRegex(self.menu, r"startDelay\.start\(\);\s+startCheck\.restart\(\);")
        self.assertRegex(self.menu, r"startCheck\.stop\(\);\s+root\.away = true;")

    def test_the_game_stats_share_their_room_when_the_cells_come_later(self):
        # Pegasus loads the menu bit by bit: worked out once, the last value stood outside of its panel (seen on the cabinet 2026-12-31).
        part = self.menu[self.menu.index("id: statsRow"):self.menu.index("id: statTop")]
        for word in ("onWidthChanged: share()", "onItemAdded: statsRow.share()", "onWideChanged: statsRow.share()"):
            self.assertIn(word, part)

    def test_the_place_is_saved_after_a_rest_and_at_once_before_a_game(self):
        self.assertIn("Timer { id: placeRest; interval: 1000; onTriggered: root.rememberNow() }", self.menu)
        self.assertRegex(self.menu, r"rememberNow\(\);\s+recordPlay\(\);")
        # No other place writes where the player is, but for the first game of Recently played.
        self.assertEqual(self.menu.count('memory.set("sraSystem"'), 1)
        self.assertEqual(self.menu.count('memory.set("sraGame"'), 2)

    def test_the_settings_menu_never_starts_a_game_or_writes_before_it_is_closed(self):
        keys = self.menu[self.menu.index("Keys.onPressed: {"):]
        # An open settings menu takes every button before the control card and "play" see it.
        self.assertLess(keys.index("settingsKey(event);"), keys.index("// CONTROL-CARD-KEY"))
        part = self.menu[self.menu.index("function settingsKey(event)"):self.menu.index("// Says for a moment where")]
        self.assertNotRegex(part, r"\b(?:launch|play)\(")
        # One place writes, and only closing with something changed gets there.
        self.assertEqual(self.menu.count('memory.set("sraSettings"'), 1)
        self.assertEqual(self.menu.count("keepSettings()"), 2)
        self.assertIn("if (JSON.stringify(chosen) !== chosenBefore)\n            keepSettings();", self.menu)
        # A game in front: no settings, and buttons held when it started do not count after it.
        away = self.menu[self.menu.index("onAwayChanged: {"):]
        self.assertIn("startDown = false;\n            blueDown = false;\n            closeSettings();", away[:400])

    def test_a_favorite_has_a_star_on_its_cover_in_the_cover_flow(self):
        flow = self.menu[self.menu.index("id: flowRow"):]
        star = flow[flow.index("// The star of a favorite, at the bottom left"):flow.index("sourceComponent: goldStar")]
        # On the cover and on its mirror image, and made once for each place: while the row moves it is only shown or hidden.
        self.assertIn("active: root.starring\n", star)
        self.assertIn("opacity: root.starred(spot.game) ? 1 : 0\n", star)
        self.assertEqual(flow.count("id: goldStar"), 1)

    def test_kiosk_mode_locks_the_settings_menu_and_the_stars(self):
        keys = self.menu[self.menu.index("Keys.onPressed: {"):]
        self.assertRegex(keys, r"if \(settings && !kiosk && [^{]*\{\s+openSettings\(\);")
        self.assertRegex(keys, r"else if \(starring && !kiosk && [^{]*\{[^}]*toggleStar\(\);")
        # No other place opens the one or changes the other.
        self.assertEqual((self.menu.count(" openSettings();"), self.menu.count(" toggleStar();")), (1, 1))


if __name__ == "__main__":
    unittest.main()
