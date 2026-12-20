"""Pattern checks on the control card that the manager adds to the kit's Pegasus theme (THEME_BLOCK in app/index.html).
Pegasus itself (Qt 5) is not run here. Run from the manager folder: python -m unittest discover tests"""
import os
import re
import unittest

PAGE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "app", "index.html")


class ControlCardTest(unittest.TestCase):
    def setUp(self):
        with open(PAGE, encoding="utf-8") as f:
            page = f.read()
        self.block = re.findall(r"^'(.*)'[,;]?$", page[page.index("const THEME_BLOCK=["):page.index("const THEME_KEY_LINE=")], re.M)
        self.key_line = re.search(r"const THEME_KEY_LINE='(.*)';", page).group(1)

    def test_the_key_line_hides_the_card_and_leaves_the_key_alone(self):
        self.assertIn("cardWait();", self.key_line)
        self.assertNotIn("accepted", self.key_line)

    def test_card_shows_the_panel_after_a_one_second_rest_and_fades_in(self):
        block = "\n".join(self.block)
        self.assertIn("property string cardPanel: cardGame ? cardGame.assets.panel : \"\"", block)
        self.assertIn("property string cardInfo: cardGame ? cardGame.assets.titlescreen : \"\"", block)
        self.assertRegex(block, r"Timer \{ id: cardTimer; interval: 500; running: true; onTriggered: \{ root\.cardNear = true; cardLate\.restart\(\); \} \}")
        self.assertIn("Timer { id: cardLate; interval: 500; onTriggered: root.cardShow() }", block)
        self.assertIn("cardShown = cardInfo !== \"\" || cardPanel !== \"\";", block)
        # Every place that hides the card also stops the change from info card to control picture.
        self.assertEqual(block.count("cardSwitch.stop()"), 2)
        self.assertIn("onGameIndexChanged: cardWait()", block)
        self.assertIn("onCollectionIndexChanged: cardWait()", block)
        self.assertIn("Behavior on opacity { NumberAnimation { duration: root.cardShown ? 350 : 0 } }", block)
        # No picture is read while moving through the menu, only after resting on a game.
        self.assertEqual(re.findall(r"source: (.*)", block), ['root.cardNear ? root.cardInfo : ""', 'root.cardNear ? root.cardPanel : ""'])
        self.assertIn("cardShown = false; cardNear = false; cardLate.stop();", block)
        self.assertIn("anchors.fill: parent", block)
        # The grid under it is dimmed, not hidden.
        self.assertRegex(block, r"Rectangle \{ anchors\.fill: parent; color: \"#000000\"; opacity: 0\.\d+ \}")

    def test_card_never_takes_focus_or_keys(self):
        block = "\n".join(self.block)
        for word in ("focus", "Keys.", "forceActiveFocus", "MouseArea"):
            self.assertNotIn(word, block)


if __name__ == "__main__":
    unittest.main()
