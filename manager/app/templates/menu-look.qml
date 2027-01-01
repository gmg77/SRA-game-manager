// SonicRetroARCH menu look: written by the game manager (step 4, Menu look). Change it there: this file is replaced each time.
// look: {}
// version: 28
// The menu file that was here before is kept beside this one as theme-before-look.txt.
import QtQuick 2.12
import QtMultimedia 5.9

FocusScope {
    id: root
    focus: true

    // look start
    property color lookMain: "#12306b"
    property color lookMainInk: "#ffffff"
    property color lookHigh: "#5fd8ff"
    property color lookBar: "#0d1f45"
    property color lookBarInk: "#ffffff"
    property string lookPicture: "assets/sra-background.jpg"
    property real lookLeft: 0.028
    property bool lookPictureLeft: false
    property bool lookSide: false
    property string musicMode: "off"
    property var songs: ["assets/menu_bg_music.mp3"]
    property var systemSongs: ({})
    property real musicVolume: 0.6
    property real soundVolume: 1
    property string moveSound: "assets/navigation.wav"
    property string playSound: "assets/accept.wav"
    property string backSound: "assets/back.wav"
    property bool motion: false
    property bool dimOthers: false
    property bool drift: true
    // "glitter", "laser", "fire", "rainbow", "pulse", "electric", "neon", "ice", "bulbs" or none.
    property string border: ""
    property bool bounce: true
    // Gem keeps the logo still, unless the manager's look has both.
    property bool gemBounce: false
    property string floating: ""
    property string introVideo: ""
    // The games across, and on a page. Step 4 of the manager reads these two lines to show the same pages.
    property int cols: 3
    property int perPage: 9
    property int attractAfter: 0
    property bool attractMoves: false
    property bool recents: false
    property bool starring: false
    // For kids: the orange button and the settings menu do nothing. The games that are in Favorites stay there.
    property bool kiosk: false
    // Game stats below the side panel: which ones, "plays" and "time". statsFrom: another word here starts them again at zero.
    property var gameStats: []
    property string statsFrom: ""
    property var systemLooks: ({})
    // The background in the color of each system: its picture. Empty when the background is the same for all.
    property var glowBacks: ({})
    // The systems in a band along the top. Of each: [name, color, highlight or "", logo or "", whether its name stands beside that logo, icon or "", whether the open one shows the icon alone].
    // "menu-" is for the menus of the player's own and "" for a system the manager does not know; without a name it is the menu's own.
    property bool band: false
    property var bandRows: ({})
    property color bandInk: "#ffffff"
    // "slant", "plain", "narrow", or the file of a font.
    property string bandFont: "slant"
    // The settings menu of the cabinet: whether there is one, the look it belongs to, and what it can choose: [name, look] and [key, name].
    property bool settings: false
    property string lookStamp: ""
    property var themes: []
    property var effects: []
    property var borders: []
    // "grid" or "flow", the covers in a row. flowLights: no picture behind them, only the lights. flowGlow: it has the color of the open system.
    // Its systems have the text, logo, icon and color of bandRows.
    property string layout: "grid"
    property bool flowLights: false
    property bool flowGlow: false
    // How the games at the sides stand: "covers", "turned" a little so the spine shows as well, or "spines". flowTone: a sky takes the color flowGlow
    // gives. skyCode: the program of the three skies, "aurora", "north" and "smoke", which are effects of the cover flow alone.
    property string flowSides: "covers"
    property bool flowTone: false
    property string skyCode: ""
    // look end

    // The menus: those of the stick, and after them the ones the cabinet fills itself (Recently played, Favorites).
    property int menuVersion: 0
    property var systems: makeSystems(menuVersion, api.collections.count)
    property int systemCount: systems.length
    property int systemIndex: 0
    property int gameIndex: 0
    property int collectionIndex: systemIndex
    property var collection: systems[systemIndex] || null
    property int gameCount: collection ? collection.games.count : 0
    property var game: gameIndex < gameCount ? collection.games.get(gameIndex) : null
    property int page: Math.floor(gameIndex / perPage)
    property int pageCount: Math.max(1, Math.ceil(gameCount / perPage))
    property var starting: null
    property bool covers: layout === "flow"

    // Sizes: made for 1280 x 1024 and scaled to the screen. The manager's preview uses the same numbers.
    property real u: Math.max(0.1, Math.min(width / 1280, height / 1024))
    property real barHeight: height * 0.13
    property real leftEdge: width * lookLeft
    property real areaWidth: width - leftEdge - 36 * u
    // Letters and stars: as they are with 3 games across, larger with 2 and smaller with 4.
    property real tileU: u * 3 / cols

    // The side panel's texts, in a file of their own: "folder/file" -> [maker and year, text]. Without it the menu list's own words are shown.
    property var infos: infoFile.item ? infoFile.item.games : ({})
    property var info: infos[infoKey(game)] || ["", ""]
    property bool infoWanted: lookSide || covers
    onLookSideChanged: if (lookSide) infoWanted = true
    Loader { id: infoFile; active: root.infoWanted; source: "sra-info.qml" }

    // A game in Favorites has a stand-in file: sra-favorites/<folder> - <file>.fav
    function infoKey(which) {
        var file = which && which.files && which.files.count > 0 ? which.files.get(0) : null;
        var parts = file ? file.path.toLowerCase().split("/") : [];
        if (parts.length < 2)
            return "";
        var name = parts[parts.length - 1];
        var folder = parts[parts.length - 2];
        if (folder !== "sra-favorites")
            return folder + "/" + name;
        var cut = name.indexOf(" - ");
        return name.slice(0, cut) + "/" + name.slice(cut + 3).replace(/\.fav$/, "");
    }

    function about(which) {
        if (!which)
            return "";
        var words = [];
        if (which.developer)
            words.push(which.developer);
        if (which.releaseYear > 0)
            words.push(which.releaseYear);
        return words.join(" \u00b7 ");
    }

    // Players and rating: what the manager knows, or else the menu list. Pegasus says 1 player when the list says nothing.
    function facts(which) {
        if (!which)
            return "";
        var known = infoFile.item && infoFile.item.known ? infoFile.item.known[infoKey(which)] : null;
        var players = known && known[0] ? known[0] : which.players > 1 ? which.players : 0;
        var rating = known && known[1] ? known[1] : which.rating > 0 ? Math.round(which.rating * 100) : 0;
        var words = [];
        if (players > 0)
            words.push(players === 1 ? "1 PLAYER" : players + " PLAYERS");
        if (rating > 0)
            words.push((rating / 10).toFixed(1) + " / 10");
        return words.join(" \u00b7 ");
    }

    // What the cabinet remembers itself, as text: the last games played, [game, menu, place], and the stars set here, game: [1 or 0, menu, place].
    // "game" is infoKey's "folder/file". Pegasus keeps it with its own settings, not on the stick.
    property var stars: ({})
    property var listed: ({})
    property bool menusOld: false
    // The stars the menus were made with. A change inside it does not make the menus again by itself: remakeMenus does.
    property var made: ({ stars: {} })

    function recorded(name, empty) {
        try {
            return (api.memory.has(name) && JSON.parse(api.memory.get(name))) || empty;
        } catch (e) {
            return empty;
        }
    }

    function gamesAs(name, shortName, list) {
        return { name: name, shortName: shortName, games: { count: list.length, get: function(i) { return list[i]; } } };
    }

    // The game itself: at its old place, or somewhere else in that menu, or in its system's menu. null when it is gone.
    function findGame(key, menu, place) {
        var names = [menu, key.split("/")[0], "arcade"];
        for (var n = 0; n < names.length; n++) {
            for (var c = 0; c < api.collections.count; c++) {
                var games = api.collections.get(c).shortName === names[n] ? api.collections.get(c).games : null;
                if (!games)
                    continue;
                if (n === 0 && place < games.count && infoKey(games.get(place)) === key)
                    return games.get(place);
                for (var i = 0; i < games.count; i++)
                    if (infoKey(games.get(i)) === key)
                        return games.get(i);
            }
        }
        return null;
    }

    function makeSystems() {
        var list = [];
        var favorites = -1;
        for (var i = 0; i < api.collections.count; i++) {
            if (api.collections.get(i).shortName === "favorites")
                favorites = i;
            list.push(api.collections.get(i));
        }
        if (starring) {
            var stars = made.stars;
            var mine = favorites < 0 ? null : list[favorites].games;
            var on = {};
            var kept = [];
            for (var m = 0; mine && m < mine.count; m++) {
                var key = infoKey(mine.get(m));
                on[key] = true;
                if (!stars[key] || stars[key][0])
                    kept.push(mine.get(m));
            }
            var changed = mine && kept.length !== mine.count;
            for (var k in stars) {
                var found = stars[k][0] && !on[k] ? findGame(k, stars[k][1], stars[k][2]) : null;
                if (found) {
                    kept.push(found);
                    changed = true;
                }
            }
            listed = on;
            if (changed) {
                if (favorites >= 0)
                    list.splice(favorites, 1);
                if (kept.length > 0)
                    list.splice(favorites >= 0 ? favorites : list.length, 0, gamesAs("Favorites", "favorites", kept));
            }
        }
        if (recents) {
            var played = recorded("sraRecent", []);
            var last = [];
            for (var r = 0; r < played.length; r++) {
                var game = findGame(played[r][0], played[r][1], played[r][2]);
                if (game)
                    last.push(game);
            }
            if (last.length > 0)
                list.push(gamesAs("Recently played", "sra-recent", last));
        }
        return list;
    }

    // Makes the menus again and stays in the open one. True when that one is gone, so that the next one is in its place.
    function remakeMenus() {
        var name = collection ? collection.shortName : "";
        var was = systemIndex;
        menusOld = false;
        made.stars = stars;
        menuVersion++;
        var now = findSystem(name);
        systemIndex = now >= 0 ? now : Math.max(0, Math.min(was, systemCount - 1));
        gameIndex = now >= 0 ? Math.max(0, Math.min(gameIndex, gameCount - 1)) : 0;
        return now < 0 && was < systemCount;
    }

    function recordPlay() {
        var key = recents ? infoKey(game) : "";
        if (key === "")
            return;
        var old = recorded("sraRecent", []);
        var list = [[key, collection.shortName, gameIndex]];
        for (var i = 0; i < old.length && list.length < 16; i++) {
            if (old[i][0] !== key)
                list.push(old[i]);
            else if (collection.shortName === "sra-recent")
                list[0] = old[i];
        }
        api.memory.set("sraRecent", JSON.stringify(list));
        menusOld = true;
    }

    function starred(which) {
        var key = starring && which ? infoKey(which) : "";
        return key !== "" && (stars[key] ? stars[key][0] === 1 : listed[key] === true);
    }

    // In Favorites the game stays where it is until another menu opens, so a second press takes a mistake back.
    function toggleStar() {
        var key = infoKey(game);
        if (key === "")
            return;
        var now = {};
        for (var k in stars)
            now[k] = stars[k];
        var old = stars[key];
        now[key] = [starred(game) ? 0 : 1, old ? old[1] : collection.shortName, old ? old[2] : gameIndex];
        stars = now;
        api.memory.set("sraStars", JSON.stringify(now));
        if (collection.shortName === "favorites")
            menusOld = true;
        else
            remakeMenus();
    }

    // A system's own look: colors, picture, where the games start, the picture at the left, the side panel. Without one it is the menu's.
    property var plainLook: []
    property var worn: []
    property bool manyLooks: settings || Object.keys(systemLooks).length > 0 || Object.keys(glowBacks).length > 0
    onCollectionChanged: dress()
    function dress() {
        // A theme chosen on the cabinet is for all systems.
        var look = (collection && !chosen.theme && systemLooks[collection.shortName]) || plainLook;
        if (plainLook.length < 1)
            return;
        // With the band the border and the title can take the color of the system.
        var mark = band ? bandRow(collection)[2] : "";
        lookHigh = mark || look[2];
        if (look !== worn) {
            worn = look;
            lookMain = look[0];
            lookMainInk = look[1];
            lookBar = look[3];
            lookBarInk = look[4];
            lookLeft = look[6];
            lookSide = look[8];
        }
        // The background can have the color of the system, too.
        var picture = (look === plainLook && collection && !chosen.theme && glowBacks[collection.shortName]) || look[5];
        if (picture == lookPicture)
            return;
        // The old picture stays below until the new one is there.
        if (pictureFront.status === Image.Ready && pictureFront.opacity === 1)
            pictureBelow.source = lookPicture;
        pictureBelow.atLeft = lookPictureLeft;
        pictureFront.opacity = 0;
        lookPictureLeft = look[7];
        lookPicture = picture;
        if (pictureFront.status === Image.Ready)
            pictureIn.restart();
    }

    // The place in the menu. Pegasus writes its settings file, which also holds the stars and the games played, at every change, so the
    // place is saved a second after the last move, and at once before a game starts or something else comes to the front.
    function remember() {
        placeRest.restart();
    }
    Timer { id: placeRest; interval: 1000; onTriggered: root.rememberNow() }

    function rememberNow() {
        placeRest.stop();
        if (!collection)
            return;
        if (!api.memory.has("sraSystem") || api.memory.get("sraSystem") !== collection.shortName)
            api.memory.set("sraSystem", collection.shortName);
        if (!api.memory.has("sraGame") || api.memory.get("sraGame") !== gameIndex)
            api.memory.set("sraGame", gameIndex);
    }

    function findSystem(name) {
        for (var i = 0; i < systemCount; i++)
            if (systems[i].shortName === name)
                return i;
        return -1;
    }

    function recall() {
        var last = api.memory.has("sraSystem") ? findSystem(api.memory.get("sraSystem")) : -1;
        var place = last >= 0 && api.memory.has("sraGame") ? api.memory.get("sraGame") : 0;
        systemIndex = last >= 0 ? last : Math.max(0, findSystem("megadrive"));
        gameIndex = Math.max(0, Math.min(place, gameCount - 1));
    }

    function sound(which) {
        if (which.source != "")
            which.again();
    }

    function choose(index) {
        sound(soundMove);
        if (index < 0 || index >= gameCount || index === gameIndex)
            return;
        gameIndex = index;
        remember();
    }

    // Left and right go on to the page before or after at the edge, in the same row.
    // In the cover flow they go round the whole menu.
    function goAcross(step) {
        if (covers) {
            choose(gameCount > 0 ? (gameIndex + step + gameCount) % gameCount : 0);
            return;
        }
        var place = gameIndex - page * perPage;
        var column = place % cols;
        var next = gameIndex + step;
        if (column + step >= 0 && column + step < cols && next < gameCount) {
            choose(next);
            return;
        }
        var row = place - column;
        var was = page;
        var other = (page + step + pageCount) % pageCount;
        choose(Math.min(other * perPage + row + (step > 0 ? 0 : cols - 1), gameCount - 1));
        if (page !== was)
            arrive(step);
    }

    // Up and down stay on the page and go round.
    // In the cover flow they jump five games; a short menu has two ends.
    function goDown(step) {
        if (covers) {
            var far = gameIndex + step * 5;
            choose(gameCount >= 11 ? (far + gameCount) % gameCount : Math.max(0, Math.min(far, gameCount - 1)));
            return;
        }
        var first = page * perPage;
        var column = (gameIndex - first) % cols;
        var rows = Math.ceil((Math.min(gameCount - first, perPage) - column) / cols);
        if (rows < 1)
            return;
        var row = (Math.floor((gameIndex - first) / cols) + step + rows) % rows;
        choose(first + row * cols + column);
    }

    function changeSystem(step) {
        if (systemCount < 1)
            return;
        sound(soundMove);
        gameIndex = 0;
        if (menusOld && remakeMenus() && step > 0)
            step = 0;
        systemIndex = (systemIndex + step + systemCount) % systemCount;
        remember();
        systemRest.restart();
        arrive(step || 1);
        if (band && step !== 0 && systemCount > 1) {
            bandShift = step;
            bandSlide.restart();
        }
        if (motion)
            namePop.restart();
    }

    function bandRow(which) {
        var name = which ? which.shortName : "";
        var row = bandRows[name] || bandRows[name.indexOf("homebrew") >= 0 ? "homebrew" : name.indexOf("menu-") === 0 ? "menu-" : ""] || ["", "" + lookMain, "", "", false, "", false];
        return row[0] !== "" || !which ? row : [which.name.toUpperCase(), row[1], row[2], row[3], row[4], row[5], row[6]];
    }

    function systemName(step) {
        return systemCount > 0 ? systems[(systemIndex + step + systemCount) % systemCount].name.toUpperCase() : "";
    }

    function play() {
        if (!game || startDelay.running)
            return;
        recentBefore = api.memory.has("sraRecent") ? "" + api.memory.get("sraRecent") : "[]";
        rememberNow();
        recordPlay();
        countPlay();
        // It is the first game there when the player comes back.
        if (menusOld && collection.shortName === "sra-recent")
            api.memory.set("sraGame", 0);
        starting = game;
        away = true;
        if (introVideo !== "")
            api.memory.set("sraInGame", true);
        if (motion) {
            zoomIn.restart();
            zoomOut.restart();
        }
        bgm.stop();
        sound(soundPlay);
        startDelay.start();
        startCheck.restart();
    }

    // Time for the sound before the game takes over.
    Timer { id: startDelay; interval: 400; onTriggered: root.starting.launch() }

    // A game that cannot start: Pegasus only shows a message, and nothing comes in front of the menu. Then the menu goes on, and it was not a play.
    property string recentBefore: "[]"
    property var statBefore: null
    Timer { id: startCheck; interval: 8000; onTriggered: root.notStarted() }
    function notStarted() {
        if (!away || Qt.application.state !== Qt.ApplicationActive)
            return;
        backRest.stop();
        backAt = 0;
        if (stats.now) {
            if (statBefore)
                stats.games[stats.now[0]] = statBefore;
            else
                delete stats.games[stats.now[0]];
            writeStats(null);
        }
        if (recents)
            api.memory.set("sraRecent", recentBefore);
        goOn();
    }
    function goOn() {
        away = false;
        zoom = 0;
        if (introVideo !== "")
            api.memory.set("sraInGame", false);
        // The kit's music plays only when the menu starts.
        if (musicMode !== "once")
            startMusic();
    }

    // Game stats. Pegasus stops its own play time on Android as soon as a game has started, so the menu counts: from the start of a game until the
    // menu is back in front. stats: count, the later of two wins; from: see statsFrom; visit: the number of this visit; seen: the clock when it was
    // last written; now: [game, clock] while one is played; games: game -> [plays, seconds, visit]. Kept like the settings below, and on the cabinet.
    property var stats: ({ count: 0, visit: 1, seen: 0, now: null, games: {} })
    property bool statsReady: false
    property real backAt: 0
    property var statsOf: gameStats.length > 0 && game ? stats.games[infoKey(game)] || null : null

    function readStats(text) {
        try {
            var all = JSON.parse(text);
            return all && all.from === statsFrom && all.count > 0 && all.visit > 0 && all.games && typeof all.games === "object" ? all : null;
        } catch (e) {
            return null;
        }
    }
    function recallStats() {
        if (gameStats.length < 1)
            return;
        var url = ownFile("sra-stats.json");
        function take(found) {
            if (found && found.count > stats.count)
                stats = found;
        }
        take(readStats(api.memory.has("sraStats") ? "" + api.memory.get("sraStats") : ""));
        if (url === "") {
            startStats();
            return;
        }
        statsAnyway.start();
        withFile(url, "", function (text) {
            // Too late when a game was already started.
            if (!statsReady)
                take(readStats(text));
            startStats();
        });
    }
    Timer { id: statsAnyway; interval: 1500; onTriggered: root.startStats() }

    // A new visit: the clock is earlier than when it was last written, or, on a cabinet that knows the time, many hours later. A game that was
    // played when the cabinet was switched off has no end, so its time does not count.
    function startStats() {
        if (statsReady)
            return;
        statsReady = true;
        var clock = Date.now(), fresh = clock < stats.seen || clock - stats.seen > 12 * 3600000;
        if (stats.count > 0 && fresh)
            stats = { count: stats.count, visit: stats.visit + 1, seen: stats.seen, now: null, games: stats.games };
        if (Qt.application.state === Qt.ApplicationActive)
            menuBack();
    }
    function writeStats(now) {
        stats = { count: stats.count + 1, from: statsFrom, visit: stats.visit, seen: Date.now(), now: now, games: stats.games };
        var text = JSON.stringify(stats), url = ownFile("sra-stats.json");
        api.memory.set("sraStats", text);
        if (url !== "")
            withFile(url, text, function () {});
    }
    function countPlay() {
        var key = gameStats.length > 0 ? infoKey(game) : "";
        if (key === "")
            return;
        startStats();
        endPlay();
        statBefore = stats.games[key] || null;
        var old = statBefore || [0, 0, 0];
        stats.games[key] = [old[0] + 1, old[1], stats.visit];
        writeStats([key, Date.now()]);
    }
    // The menu is in front. Pegasus can load it again while a game is only opening, so the game has ended when the menu stays there for a while.
    function menuBack() {
        if (gameStats.length < 1 || !stats.now || startDelay.running)
            return;
        backAt = Date.now();
        backRest.restart();
    }
    function endPlay() {
        backRest.stop();
        var was = stats.now, time = was && backAt > 0 ? Math.round((backAt - was[1]) / 1000) : 0;
        backAt = 0;
        if (!was)
            return;
        var old = stats.games[was[0]];
        if (old && time > 0 && time < 12 * 3600)
            stats.games[was[0]] = [old[0], old[1] + time, old[2]];
        writeStats(null);
    }
    Timer { id: backRest; interval: 4000; onTriggered: root.endPlay() }

    // Animations, as chosen in the manager. floating: "rings", "embers", "stars", "snow", "blossom", "fireworks", "lightning", "speed", "gem", "d12", "toaster", "escher", "matrix", "origami", "invaders", "lament" or none. The cover flow has "aurora", "north" and "smoke" as well.
    // Everything that keeps moving stops while a game is in front.
    // It pauses while something covers the menu (a control picture, the intro) and when no button was pressed for a while,
    // so that a menu nobody uses is not drawn again and again. Only the floating effect can go on in the attract mode, when the player wants that:
    // "showing". The menu is hidden then, and its background is as dark as the still picture of the attract mode.
    property bool idle: false
    property int idleAfter: 120000
    property bool showing: attract && attractMoves && motion && floating !== "" && !cardShown && !introShows
    property bool still: motion && !away && (cardShown || idle || introShows || attract)
    property bool resting: still && !showing
    Timer { id: idleTimer; interval: root.idleAfter; running: root.motion; onTriggered: root.idle = true }
    function awake() {
        idle = false;
        attract = false;
        if (motion)
            idleTimer.restart();
        if (attractAfter > 0)
            attractTimer.restart();
    }
    onAwayChanged: {
        if (away) {
            attract = false;
            startDown = false;
            blueDown = false;
            closeSettings();
            return;
        }
        awake();
        if (!menusOld)
            return;
        var first = collection && collection.shortName === "sra-recent";
        remakeMenus();
        if (first)
            gameIndex = 0;
    }

    property real bob: 0
    property real zoom: 0

    // The page or system that opens comes in from the side it was on.
    function arrive(step) {
        if (!motion || covers)
            return;
        slide.x = step * 90 * u;
        slideIn.restart();
    }

    SequentialAnimation {
        // Gem keeps the rest of the menu still, see there.
        running: root.motion && !root.away && (root.floating !== "gem" || root.gemBounce) && !root.covers
        paused: running && root.still
        loops: Animation.Infinite
        NumberAnimation { target: root; property: "bob"; to: 1; duration: 1300; easing.type: Easing.InOutSine }
        NumberAnimation { target: root; property: "bob"; to: -1; duration: 1300; easing.type: Easing.InOutSine }
    }
    ParallelAnimation {
        id: slideIn
        NumberAnimation { target: slide; property: "x"; to: 0; duration: 260; easing.type: Easing.OutCubic }
        NumberAnimation { target: tiles; property: "opacity"; from: 0.15; to: 1; duration: 260 }
    }
    NumberAnimation { id: namePop; target: nameplate; property: "scale"; from: 1.16; to: 1; duration: 260; easing.type: Easing.OutBack }
    NumberAnimation { id: titleFade; target: title; property: "opacity"; from: 0.1; to: 1; duration: 240 }
    NumberAnimation { id: zoomIn; target: root; property: "zoom"; from: 0; to: 1; duration: 380; easing.type: Easing.InQuad }
    Timer { id: zoomOut; interval: 1800; onTriggered: root.zoom = 0 }

    Keys.onPressed: {
        if (event.key === Qt.Key_8)
            startDown = true;
        else if (event.key === Qt.Key_5)
            blueDown = true;
        // Any button ends the attract mode, and does nothing else.
        var showing = attract;
        awake();
        if (showing) {
            event.accepted = true;
            return;
        }
        // Any button ends the intro, and does nothing else.
        if (root.introShows) {
            if (!event.isAutoRepeat)
                endIntro();
            event.accepted = true;
            return;
        }
        if (settingsOpen) {
            settingsKey(event);
            event.accepted = true;
            return;
        }
        if (settings && !kiosk && startDown && blueDown && !away && !cardShown && (event.key === Qt.Key_8 || event.key === Qt.Key_5)) {
            openSettings();
            event.accepted = true;
            return;
        }
        // A game is starting: what is pressed now is not for the menu, or it would show another game than the one that comes.
        if (away) {
            event.accepted = true;
            return;
        }
        if (covers && flowRow.item && !event.isAutoRepeat && api.keys.isAccept(event))
            flowRow.item.settle();
        // CONTROL-CARD-KEY
        if (api.keys.isAccept(event)) {
            if (!event.isAutoRepeat)
                play();
        } else if (starring && !kiosk && game && (api.keys.isCancel(event) || api.keys.isDetails(event) || api.keys.isFilters(event))) {
            // The orange button is cancel; the others did nothing before.
            if (!event.isAutoRepeat) {
                sound(soundBack);
                toggleStar();
            }
        } else if (api.keys.isCancel(event)) {
            sound(soundBack);
        } else if (api.keys.isPrevPage(event) || api.keys.isPageUp(event)) {
            changeSystem(-1);
        } else if (api.keys.isNextPage(event) || api.keys.isPageDown(event)) {
            changeSystem(1);
        } else if (event.key === Qt.Key_Left) {
            goAcross(-1);
        } else if (event.key === Qt.Key_Right) {
            goAcross(1);
        } else if (event.key === Qt.Key_Up) {
            goDown(-1);
        } else if (event.key === Qt.Key_Down) {
            goDown(1);
        } else {
            return;
        }
        event.accepted = true;
    }

    // 2P and player 2's blue button together open the settings menu; neither does anything else here. The kit sends the buttons of player 2 as
    // keys: 1 to 4 for the joystick, 5 blue, 6 orange, 7 red and 8 for 2P. Not a button of player 1 held: a pad's button that is held arrives as
    // new presses again and again, so the menu cannot tell it from short ones.
    property bool startDown: false
    property bool blueDown: false
    Keys.onReleased: {
        if (event.isAutoRepeat)
            return;
        if (event.key === Qt.Key_8)
            startDown = false;
        else if (event.key === Qt.Key_5)
            blueDown = false;
    }

    Rectangle { anchors.fill: parent; color: Qt.darker(root.lookMain, 2.5) }

    Item {
        id: backdrop
        // In the cover flow the middle of the picture is behind the covers.
        y: root.covers ? -134 * root.u : 0
        visible: !root.covers || !root.flowLights
        width: root.width
        height: root.height
        scale: root.motion && root.drift ? 1.07 : 1
        opacity: root.showing ? 0.45 : 1
        Behavior on opacity { NumberAnimation { duration: 400 } }
        SequentialAnimation {
            running: root.motion && root.drift && !root.away
            paused: root.drift && root.still
            loops: Animation.Infinite
            NumberAnimation { target: backdrop; property: "x"; to: root.width * 0.03; duration: 14000; easing.type: Easing.InOutSine }
            NumberAnimation { target: backdrop; property: "x"; to: root.width * -0.03; duration: 14000; easing.type: Easing.InOutSine }
        }
        Image {
            id: pictureBelow
            property bool atLeft: false
            anchors.fill: parent
            visible: source != ""
            fillMode: Image.PreserveAspectCrop
            horizontalAlignment: atLeft ? Image.AlignLeft : Image.AlignHCenter
            verticalAlignment: atLeft ? Image.AlignTop : Image.AlignVCenter
        }
        Image {
            id: pictureFront
            anchors.fill: parent
            source: root.covers && root.flowLights ? "" : root.lookPicture
            asynchronous: root.manyLooks
            onStatusChanged: if (root.manyLooks && status !== Image.Loading) pictureIn.restart()
            fillMode: Image.PreserveAspectCrop
            horizontalAlignment: root.lookPictureLeft && !root.covers ? Image.AlignLeft : Image.AlignHCenter
            verticalAlignment: root.lookPictureLeft && !root.covers ? Image.AlignTop : Image.AlignVCenter
        }
    }

    SequentialAnimation {
        id: pictureIn
        NumberAnimation { target: pictureFront; property: "opacity"; to: 1; duration: 240 }
        ScriptAction { script: pictureBelow.source = "" }
    }

    // The background of the cover flow, below the effects that fly behind the games.
    Loader {
        anchors.fill: parent
        active: root.covers
        sourceComponent: Component {
            Item {
                id: sky
                property real u: root.u
                property real wide: root.width / u
                property bool lively: root.motion && !root.away && !root.still
                property color tone: root.bandRow(root.collection)[1]
                property color base: root.flowGlow && !root.chosen.theme ? tone : root.lookMain
                property color light: root.flowGlow && !root.chosen.theme ? tone : root.lookHigh
                property bool pictured: root.lookPicture !== "" && !root.flowLights
                property int kind: root.skyCode === "" ? 0 : ["", "aurora", "north", "smoke"].indexOf(root.floating)
                // Until the sky is there the lights stay. Where a screen cannot draw it, the color behind it is seen.
                property bool moving: kind > 0 && noisePicture.status === Image.Ready && air.item !== null && air.item.log.indexOf("error") < 0
                Behavior on base { ColorAnimation { duration: 300 } }
                Behavior on light { ColorAnimation { duration: 300 } }
                function mix(a, b, k, clear) {
                    return Qt.rgba(a.r + (b - a.r) * k, a.g + (b - a.g) * k, a.b + (b - a.b) * k, clear);
                }

                // The background: the color, the picture of the look below it (see backdrop), and two layers of light that move from side to side.
                Rectangle {
                    width: parent.width
                    height: 562 * sky.u
                    color: "#38000000"
                    visible: sky.pictured
                }
                Rectangle {
                    width: parent.width
                    height: 562 * sky.u
                    visible: !sky.pictured
                    gradient: Gradient {
                        GradientStop { position: 0; color: sky.mix(sky.base, 0, 0.88, 1) }
                        GradientStop { position: 0.72; color: sky.mix(sky.base, 0, 0.45, 1) }
                        GradientStop { position: 1; color: sky.mix(sky.base, 1, 0.4, 1) }
                    }
                }
                Rectangle {
                    y: 562 * sky.u
                    width: parent.width
                    height: 298 * sky.u
                    gradient: Gradient {
                        GradientStop { position: 0; color: sky.mix(sky.base, 1, 0.62, sky.pictured ? 0.72 : 1) }
                        GradientStop { position: 1; color: sky.mix(sky.base, 0, 0.5, sky.pictured ? 0.72 : 1) }
                    }
                }
                // The lights are pictures from the manager, in black and white: black takes the color, so a change of system draws nothing again.
                Repeater {
                    model: 2
                    Item {
                        id: glow
                        visible: !sky.moving
                        property real way: index ? 1 : -1
                        width: 1800 * sky.u
                        height: 600 * sky.u
                        x: (sky.wide - 1800) / 2 * sky.u + way * 240 * sky.u
                        y: -20 * sky.u
                        opacity: index ? 0.6 : 0.8
                        Image { id: glowPicture; visible: false; asynchronous: true; source: "assets/sra-flow-" + (index + 1) + ".png" }
                        ShaderEffect {
                            anchors.fill: parent
                            visible: glowPicture.status === Image.Ready
                            property variant source: glowPicture
                            property color tone: sky.light
                            fragmentShader: "varying highp vec2 qt_TexCoord0; uniform sampler2D source; uniform lowp vec4 tone; uniform lowp float qt_Opacity; void main() { lowp vec4 t = texture2D(source, qt_TexCoord0); gl_FragColor = vec4(tone.rgb * (t.a - t.r) + vec3(t.r), t.a) * qt_Opacity; }"
                        }
                        SequentialAnimation {
                            running: root.motion && !root.away
                            paused: running && !sky.lively
                            loops: Animation.Infinite
                            NumberAnimation { target: glow; property: "way"; to: glow.way > 0 ? -1 : 1; duration: index ? 19600 : 15000; easing.type: Easing.InOutSine }
                            NumberAnimation { target: glow; property: "way"; to: index ? 1 : -1; duration: index ? 19600 : 15000; easing.type: Easing.InOutSine }
                        }
                        SequentialAnimation {
                            running: root.motion && !root.away
                            paused: running && !sky.lively
                            loops: Animation.Infinite
                            NumberAnimation { target: glow; property: "opacity"; to: index ? 0.9 : 1; duration: index ? 4500 : 3500; easing.type: Easing.InOutSine }
                            NumberAnimation { target: glow; property: "opacity"; to: index ? 0.3 : 0.6; duration: index ? 4500 : 3500; easing.type: Easing.InOutSine }
                        }
                    }
                }

                // Aurora, northern lights or smoke: drawn small, 25 times a second, and made larger, so that it costs little.
                Image { id: noisePicture; visible: false; asynchronous: true; source: sky.kind > 0 ? "assets/sra-flow-noise.png" : "" }
                ShaderEffectSource { id: noiseTiles; visible: false; width: 1; height: 1; sourceItem: noisePicture; textureSize: Qt.size(256, 256); wrapMode: ShaderEffectSource.Repeat; smooth: true }
                Loader {
                    id: air
                    active: sky.kind > 0 && noisePicture.status === Image.Ready
                    visible: sky.moving
                    transform: Scale { xScale: root.width / 480; yScale: 756 * sky.u / 284 }
                    sourceComponent: Component {
                        ShaderEffect {
                            id: veil
                            width: 480
                            height: 284
                            blending: false
                            layer.enabled: true
                            layer.smooth: true
                            layer.textureSize: Qt.size(480, 284)
                            property variant noise: noiseTiles
                            property real time: 40
                            property real kind: sky.kind
                            property real mine: root.flowTone ? 1 : 0
                            property color tone: sky.light
                            fragmentShader: root.skyCode
                            Timer { interval: 40; repeat: true; running: sky.lively; onTriggered: veil.time += 0.04 }
                        }
                    }
                }
            }
        }
    }

    // In the cover flow the effects end where the floor begins: nothing flies below the games.
    Item { id: shelf; visible: root.covers; width: root.width; height: 562 * root.u; clip: true }

    // Speed: bundles of three parallel streaks rush from right to left, seven behind the games and three fainter ones in front of them.
    Component {
        id: streak
        Item {
            id: dash
            property bool front: modelData
            // The nearer, the faster, longer and thicker.
            property real near: Math.random()
            property real fromY: Math.random()
            // Each run starts with a wait of its own, so that they do not come in step.
            property real hold: Math.random() * 0.5
            property real run: 0
            property real way: Math.max(0, (run - hold) / (1 - hold))
            property real size: (240 + near * 420) * root.u
            property real thick: (front ? 2.5 + near * 2.5 : 4 + near * 6) * root.u
            // Turned, because a gradient goes from top to bottom only: down in here is left on the screen.
            transformOrigin: Item.TopLeft
            rotation: 90
            x: (root.width + size) * (1 - way)
            y: (0.03 + 0.94 * fromY) * (root.height - root.barHeight)
            visible: way > 0
            opacity: front ? 0.5 : 0.85
            Repeater {
                model: 3
                Rectangle {
                    x: [0, -3.2, 2.6][index] * dash.thick
                    y: dash.size * [0, 0.34, 0.1][index]
                    width: dash.thick * [1, 0.45, 0.6][index]
                    height: dash.size * [1, 0.5, 0.7][index]
                    radius: width / 2
                    gradient: Gradient {
                        GradientStop { position: 0; color: Qt.rgba(root.lookHigh.r, root.lookHigh.g, root.lookHigh.b, 0) }
                        GradientStop { position: 0.8; color: root.lookHigh }
                        GradientStop { position: 1; color: "#ffffff" }
                    }
                }
            }
            SequentialAnimation {
                running: !root.away
                paused: root.resting
                loops: Animation.Infinite
                NumberAnimation { target: dash; property: "run"; from: 0; to: 1; duration: 2300 - dash.near * 1000 }
                ScriptAction { script: { dash.run = 0; dash.fromY = Math.random(); dash.hold = Math.random() * 0.5; } }
            }
        }
    }
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && root.floating === "speed" ? [false, false, false, false, false, false, false] : []
        delegate: streak
    }

    // Rings and embers go up, snowflakes come down, stars twinkle where they are.
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && ["rings", "embers", "stars", "snow"].indexOf(root.floating) >= 0 ? 14 : 0
        Rectangle {
            id: bit
            property bool ring: root.floating === "rings"
            property bool star: root.floating === "stars"
            property bool snow: root.floating === "snow"
            property real near: Math.random()
            property int life: star ? 2600 + near * 2600 : 17000 - near * 8000
            // Where it is on its way: 0 to 1.
            property real run: 0
            property real fromX: Math.random()
            property real fromY: Math.random()
            property real sway: star ? 0 : (Math.random() - 0.5) * 0.13
            x: (fromX + sway * run) * root.width
            y: star ? fromY * (root.height - root.barHeight) : snow ? (root.height - root.barHeight + height) * run - height : (root.height - root.barHeight) * (1 - run) - height * run
            width: (ring ? 16 + near * 30 : star ? 4 + near * 6 : snow ? 14 + near * 22 : 5 + near * 8) * root.u
            height: width
            radius: width / 2
            antialiasing: true
            opacity: 0.75 * (run < 0.25 ? run * 4 : run < 0.65 ? 1 : (1 - run) / 0.35)
            color: ring || snow ? "transparent" : star ? "#ffffff" : root.lookHigh
            border.color: root.lookHigh
            border.width: ring ? (3 + near * 3) * root.u : 0
            rotation: snow ? run * 230 : 0
            // A snowflake: three bars across each other, each with a short one near both ends.
            Repeater {
                model: bit.snow ? 3 : 0
                Item {
                    anchors.fill: parent
                    rotation: index * 60
                    Rectangle { anchors.centerIn: parent; width: parent.width; height: parent.width * 0.09; antialiasing: true }
                    Rectangle { x: parent.width * 0.115; anchors.verticalCenter: parent.verticalCenter; width: parent.width * 0.09; height: parent.width * 0.28; antialiasing: true }
                    Rectangle { x: parent.width * 0.795; anchors.verticalCenter: parent.verticalCenter; width: parent.width * 0.09; height: parent.width * 0.28; antialiasing: true }
                }
            }
            SequentialAnimation {
                running: !root.away
                paused: root.resting
                loops: Animation.Infinite
                PauseAnimation { duration: index * 400 }
                NumberAnimation { target: bit; property: "run"; from: 0; to: 1; duration: bit.life }
                ScriptAction { script: { bit.run = 0; bit.fromX = Math.random(); bit.fromY = Math.random(); } }
            }
        }
    }

    // Cherry blossoms come down slowly behind the games: pink and white, small ones far away and large ones near.
    // Each is drawn once, then only moved and turned.
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && root.floating === "blossom" ? 14 : 0
        Canvas {
            id: flower
            property real near: Math.random()
            // Where it is on its way: 0 to 1. The first ones start at different heights.
            property real run: 0
            property real from: Math.random()
            property int way: Math.floor(Math.random() * 10000)
            property var at: root.blossomAt(run, way)
            width: Math.round((34 + near * 52) * root.u)
            height: width
            x: at[0] * root.width - width / 2
            y: (root.height - root.barHeight + height) * run - height
            rotation: at[1]
            opacity: at[2]
            // Back from a game the drawing may be gone.
            property bool here: !root.away
            onHereChanged: if (here) requestPaint()
            onPaint: {
                var c = getContext("2d");
                c.reset();
                root.blossom(c, width, index % 4);
            }
            SequentialAnimation {
                running: !root.away
                paused: root.resting
                loops: Animation.Infinite
                NumberAnimation { target: flower; property: "run"; from: flower.from; to: 1; duration: (24000 - flower.near * 9000) * (1 - flower.from) }
                ScriptAction { script: { flower.from = 0; flower.run = 0; flower.way = Math.floor(Math.random() * 10000); } }
            }
        }
    }

    // Flying toasters go from the upper right to the lower left, ten behind the games and three small ones in front of them.
    // Each has its six pictures beside each other, drawn once, and shows one of them at a time.
    // Origami: paper cranes that fly in the same way, a little slower, with seven pictures each.
    Component {
        id: flyer
        Item {
            id: bird
            property bool front: modelData
            property bool paper: root.floating === "origami"
            property int count: front ? 3 : 10
            property int poses: paper ? 7 : 6
            property real near: Math.random()
            property int life: paper ? 26000 - near * 9000 : 21000 - near * 8000
            // Where it is on its way: 0 to 1. The first ones start at different heights.
            property real run: 0
            property real from: Math.random()
            property int way: Math.floor(Math.random() * 10000)
            width: Math.round((front ? 120 + near * 30 : 130 + near * 110) * root.u)
            height: width
            clip: true
            x: (paper ? root.craneAt(run, way, (index + 0.5) / count) : root.toasterAt(run, way, (index + 0.5) / count)) * root.width
            y: (root.height - root.barHeight + height) * run - height
            Canvas {
                // The color of the theme, not the one of the open system: to draw them all again at each change of system stopped the menu for
                // half a second. Only a crane whose own paper changes is drawn again.
                property string paper: bird.paper ? root.craneColor(index + (bird.front ? 1 : 0), root.plainLook[2] || String(root.lookHigh)) : ""
                width: bird.width * bird.poses
                height: bird.height
                x: -bird.width * (bird.paper ? root.cranePose(bird.run * bird.life / 95 + index * 5) : root.toasterPose(bird.run * bird.life / 75 + index * 3))
                onPaperChanged: requestPaint()
                // Back from a game the drawing may be gone.
                property bool here: !root.away
                onHereChanged: if (here) requestPaint()
                onPaint: {
                    var c = getContext("2d");
                    c.reset();
                    for (var i = 0; i < bird.poses; i++) {
                        c.save();
                        c.translate(i * height, 0);
                        if (bird.paper)
                            root.crane(c, height, i / 6, paper);
                        else
                            root.toaster(c, height, i / 5);
                        c.restore();
                    }
                }
            }
            SequentialAnimation {
                running: !root.away
                paused: root.resting
                loops: Animation.Infinite
                NumberAnimation { target: bird; property: "run"; from: bird.from; to: 1; duration: bird.life * (1 - bird.from) }
                ScriptAction { script: { bird.from = 0; bird.run = 0; bird.way = Math.floor(Math.random() * 10000); } }
            }
        }
    }
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && (root.floating === "toaster" || root.floating === "origami") ? [false, false, false, false, false, false, false, false, false, false] : []
        delegate: flyer
    }

    // ESCHER: solids that float and turn slowly, twelve behind the games and three small ones in front of them.
    // One clock for all of them, 25 times a second; at each tick one half of them is drawn again.
    property real escherTime: Math.random() * 1000
    Timer {
        interval: 40
        repeat: true
        running: root.motion && root.floating === "escher" && !root.away && !root.resting
        onTriggered: root.escherTime += 0.04
    }
    Component {
        id: polyhedron
        Canvas {
            property int number: modelData
            property var kind: root.escherList()[number]
            property var shape: root.escherShape(kind[0], kind[1], kind[2])
            property int step: Math.floor(root.escherTime * 12.5 + number / 2)
            property var at: root.escherAt(number, root.escherTime)
            width: Math.round(kind[2] * root.u)
            height: width
            x: at[0] * (root.width + width) - width
            y: at[1] * (root.height - root.barHeight + height) - height
            onStepChanged: requestPaint()
            onPaint: {
                var c = getContext("2d");
                c.reset();
                root.escher(c, width, step / 12.5, shape, number);
            }
        }
    }
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && root.floating === "escher" ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] : []
        delegate: polyhedron
    }

    // Matrix: streams of signs that rain down behind the games. Each has a small canvas of its own, which is drawn only when its first sign
    // goes on to the next row, about 5 times a second.
    property real matrixTime: Math.random() * 1000
    property var signs: motion && floating === "matrix" ? matrixSigns() : null
    Timer {
        interval: 40
        repeat: true
        running: root.motion && root.floating === "matrix" && !root.away && !root.resting
        onTriggered: root.matrixTime += 0.04
    }
    Repeater {
        parent: root.covers ? shelf : root
        model: root.signs ? root.matrixStreams() : []
        Canvas {
            property var one: modelData
            property real size: one[1] * root.u
            property int rows: Math.ceil((root.height - root.barHeight) / size)
            property int step: Math.floor(root.matrixTime * one[2])
            property color tone: root.lookHigh
            width: Math.ceil(size * 1.2)
            height: Math.ceil(size * (one[3] + 1))
            y: -height
            // A new color is there at the next step. All streams at once would stop the menu for a moment.
            onStepChanged: requestPaint()
            onPaint: {
                // It is moved here, so that its place and its picture change together.
                var at = root.matrixAt(index, one, step, rows), c = getContext("2d");
                x = at[2] * root.width - size * 0.6;
                y = (at[1] - one[3] + 1) * size;
                c.reset();
                root.matrix(c, root.signs, one, index, at[0], at[1], rows, size, String(tone), one[4]);
            }
        }
    }

    // Invaders: four rows of seven aliens behind the games. Quiet on purpose: half clear, in the color of the theme, and one row takes a small
    // step five times a second. Each has its two poses beside each other, drawn once, so there is next to nothing to do between the steps.
    property int invaderTick: Math.floor(Math.random() * 10000)
    Timer {
        interval: 200
        repeat: true
        running: root.motion && root.floating === "invaders" && !root.away && !root.resting
        onTriggered: root.invaderTick += 1
    }
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && root.floating === "invaders" ? 28 : 0
        Item {
            id: alien
            property int row: Math.floor(index / 7)
            property int place: index % 7
            property var at: root.invaderAt(row, root.invaderTick)
            property int block: Math.max(2, Math.round(8 * root.u))
            width: 13 * block
            height: 10 * block
            clip: true
            opacity: 0.6
            x: Math.round((root.width - width) * (place * 0.15 + at[0] * 0.1))
            y: Math.round(at[1] * (root.height - root.barHeight + height) - height)
            Canvas {
                property color tone: root.lookHigh
                width: alien.width * 2
                height: alien.height
                x: -alien.width * alien.at[2]
                // Back from a game the drawing may be gone.
                property bool here: !root.away
                onHereChanged: if (here) requestPaint()
                // Another system, another color: they take it one after the other when the games have slid in. All at once would stop the menu.
                onToneChanged: newTone.restart()
                Timer { id: newTone; interval: 450 + index * 34; onTriggered: parent.requestPaint() }
                onPaint: {
                    var c = getContext("2d");
                    c.reset();
                    for (var i = 0; i < 2; i++) {
                        c.save();
                        c.translate(i * alien.width, 0);
                        root.invader(c, alien.block, alien.row, i, (alien.place - 3) * 0.24, String(tone));
                        c.restore();
                    }
                }
            }
        }
    }

    // Lament: three metal puzzle boxes that turn behind the games and a small one in front of them. The top and the two kinds of sides
    // are pictures that are drawn once and then only turned, so a closed box is three pictures to draw. One of the four opens every 40 seconds.
    property real lamentTime: Math.random() * 130
    Timer {
        interval: 40
        repeat: true
        running: root.motion && root.floating === "lament" && !root.away && !root.resting
        onTriggered: root.lamentTime += 0.04
    }
    Component {
        id: puzzle
        Item {
            id: box
            property int number: modelData
            property int side: Math.ceil(width * 0.68)
            property var at: root.lamentAt(number, root.lamentTime)
            width: Math.round(root.lamentList()[number][0] * root.u)
            height: Math.ceil(width * 1.64)
            x: at[0] * root.width - width / 2
            y: at[1] * (root.height - root.barHeight) - width * 1.064
            Repeater {
                id: faces
                model: 3
                Canvas {
                    visible: false
                    width: box.side
                    height: box.side
                    // Back from a game the drawing may be gone.
                    property bool here: !root.away
                    onHereChanged: if (here) requestPaint()
                    onPaint: {
                        var c = getContext("2d");
                        c.reset();
                        root.lamentFace(c, width, index);
                    }
                }
            }
            Canvas {
                anchors.fill: parent
                property var at: box.at
                onAtChanged: requestPaint()
                onPaint: {
                    var c = getContext("2d"), pics = [];
                    c.reset();
                    for (var i = 0; i < 3; i++)
                        pics.push(faces.itemAt(i));
                    root.lament(c, width, pics, box.side, at);
                }
            }
        }
    }
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && root.floating === "lament" ? [0, 1, 2] : []
        delegate: puzzle
    }

    // The band: the open system is wide at the left, those that follow stand behind it, slanted and darker. It moves along by one
    // when another system opens: bandShift goes from 1 (or -1) to 0. The open one also reaches a little lower than the others.
    // The manager's preview draws it with the same numbers.
    property real bandShift: 0
    NumberAnimation { id: bandSlide; target: root; property: "bandShift"; to: 0; duration: 420; easing.type: Easing.InOutCubic }
    FontLoader { id: bandLetters; source: (root.band || root.covers) && root.bandFont.indexOf("/") > 0 ? root.bandFont : "" }
    property bool bandOwnFont: bandLetters.status === FontLoader.Ready
    property string bandFamily: bandOwnFont ? bandLetters.name : covers && bandFont === "plain" ? "Roboto" : bandFont === "narrow" && typeof globalFonts !== "undefined" ? globalFonts.condensed : Qt.application.font.family
    Item {
        id: bandBox
        visible: root.band && !root.showing
        width: root.width
        height: 78 * root.u
        property real drop: 18 * root.u
        property int count: root.systemCount
        property real first: width * 0.373
        property real each: (width - first) / Math.max(3, Math.min(5, count - 1))
        property real lean: 30 * root.u
        property real slope: 30 / 92
        function edge(place) {
            return place <= 1 ? first * place : first + (place - 1) * each;
        }

        Rectangle { anchors.fill: parent; color: "#0c0d12"; opacity: 0.94 }
        Rectangle {
            y: parent.height
            width: parent.width
            height: 12 * root.u
            gradient: Gradient {
                GradientStop { position: 0; color: "#80000000" }
                GradientStop { position: 1; color: "#00000000" }
            }
        }
        Repeater {
            model: root.band && bandBox.count > 0 ? Math.min(bandBox.count, 6) + 2 : 0
            Item {
                id: slot
                property int step: index - 1
                property real place: step + root.bandShift
                property real near: Math.max(0, 1 - Math.abs(place))
                property real from: bandBox.edge(place)
                property real wide: bandBox.edge(place + 1) - from
                property var row: root.bandRow(root.systems[(root.systemIndex + step + bandBox.count) % bandBox.count])
                property bool pictured: row[3] !== ""
                visible: place > -1 && place < bandBox.count && from < bandBox.width + bandBox.lean
                opacity: Math.min(1, bandBox.count - place)
                z: 20 - step
                x: from
                width: wide
                height: bandBox.height + bandBox.drop * near

                // How far it reaches below the one before it: far at the edge of the screen, else only so that no gap shows.
                property real under: Math.max(2, 44 - 130 * Math.max(0, place)) * root.u
                property color tone: Qt.darker(row[1], 1.75 - 0.75 * near)
                Rectangle {
                    x: -slot.under
                    width: slot.wide + slot.under
                    height: parent.height
                    antialiasing: true
                    transform: Matrix4x4 { matrix: Qt.matrix4x4(1, -bandBox.slope, 0, bandBox.lean, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1) }
                    gradient: Gradient {
                        GradientStop { position: 0; color: Qt.tint(slot.tone, Qt.rgba(1, 1, 1, 0.05 + 0.16 * slot.near)) }
                        GradientStop { position: 1; color: Qt.tint(slot.tone, "#29000000") }
                    }
                    Rectangle { anchors.right: parent.right; width: 2 * root.u; height: parent.height; color: "#66ffffff"; antialiasing: true }
                }
                // Open: the logo, or its sign with the name beside it, or the name alone; then the icon. All of it stands in the middle.
                Item {
                    id: open
                    x: 34 * root.u + Math.max(0, (room - signWide - nameWide - iconWide) / 2)
                    width: room
                    property real room: bandBox.first - 60 * root.u
                    property real iconWide: bandIcon.status === Image.Ready ? bandIcon.paintedWidth + gap : 0
                    property real gap: slot.row[6] ? 0 : 20 * root.u
                    property real signWide: slot.pictured && bandLogo.status !== Image.Error ? bandLogo.paintedWidth : 0
                    property real nameFrom: signWide > 0 ? signWide + 18 * root.u : 0
                    property real nameWide: bandName.visible ? nameFrom - signWide + bandName.contentWidth : 0
                    height: parent.height
                    opacity: Math.max(0, slot.near * 2 - 1)
                    visible: opacity > 0
                    Image {
                        id: bandLogo
                        anchors.verticalCenter: parent.verticalCenter
                        width: slot.row[4] ? 60 * root.u : open.room - open.iconWide
                        height: 60 * root.u
                        source: slot.row[3]
                        horizontalAlignment: Image.AlignLeft
                        fillMode: Image.PreserveAspectFit
                        mipmap: true
                    }
                    Image {
                        id: bandIcon
                        x: open.signWide + open.nameWide + open.gap
                        anchors.verticalCenter: parent.verticalCenter
                        width: 84 * root.u
                        height: 62 * root.u
                        source: slot.row[5]
                        horizontalAlignment: Image.AlignLeft
                        fillMode: Image.PreserveAspectFit
                        mipmap: true
                    }
                    Text {
                        id: bandName
                        x: open.nameFrom
                        width: open.room - open.iconWide - x
                        height: parent.height
                        visible: !slot.row[6] && (!slot.pictured || slot.row[4] || bandLogo.status === Image.Error)
                        text: slot.row[0]
                        textFormat: Text.PlainText
                        color: root.bandInk
                        font.family: root.bandFamily
                        font.pixelSize: 44 * root.u
                        font.bold: !root.bandOwnFont
                        font.italic: root.bandFont === "slant"
                        verticalAlignment: Text.AlignVCenter
                        fontSizeMode: Text.HorizontalFit
                        minimumPixelSize: 20 * root.u
                        elide: Text.ElideRight
                    }
                }
                // Behind it: the name.
                Text {
                    x: 32 * root.u
                    width: slot.wide - 34 * root.u
                    height: parent.height
                    opacity: Math.max(0, 1 - slot.near * 2) * 0.8
                    visible: opacity > 0
                    text: slot.row[0]
                    textFormat: Text.PlainText
                    color: root.bandInk
                    font.family: root.bandFamily
                    font.pixelSize: 23 * root.u
                    font.bold: !root.bandOwnFont
                    font.italic: root.bandFont === "slant"
                    horizontalAlignment: Text.AlignHCenter
                    verticalAlignment: Text.AlignVCenter
                    wrapMode: Text.WordWrap
                    maximumLineCount: 2
                    fontSizeMode: Text.Fit
                    minimumPixelSize: 12 * root.u
                    elide: Text.ElideRight
                }
            }
        }
    }

    // The systems: the open one in the middle, its neighbors beside it.
    Item {
        id: top
        visible: !root.band && !root.showing && !root.covers
        x: root.leftEdge
        y: 18 * root.u
        width: root.areaWidth
        height: 54 * root.u

        Rectangle {
            id: nameplate
            anchors.centerIn: parent
            width: Math.min(top.width * 0.6, nameSize.advanceWidth + 56 * root.u)
            height: top.height
            radius: 12 * root.u
            color: root.lookMain
            border.color: root.lookHigh
            border.width: 3 * root.u

            TextMetrics { id: nameSize; text: name.text; font.pixelSize: 26 * root.u; font.bold: true }
            Text {
                id: name
                anchors.fill: parent
                anchors.leftMargin: 20 * root.u
                anchors.rightMargin: 20 * root.u
                horizontalAlignment: Text.AlignHCenter
                verticalAlignment: Text.AlignVCenter
                text: root.systemName(0)
                color: root.lookMainInk
                font.pixelSize: 26 * root.u
                font.bold: true
                fontSizeMode: Text.HorizontalFit
                minimumPixelSize: 12 * root.u
            }
        }
        Text {
            anchors { left: parent.left; right: nameplate.left; rightMargin: 18 * root.u; verticalCenter: parent.verticalCenter }
            visible: root.systemCount > 2
            horizontalAlignment: Text.AlignRight
            elide: Text.ElideRight
            text: root.systemName(-1)
            color: "#ffffff"
            style: Text.Outline
            styleColor: "#000000"
            font.pixelSize: 17 * root.u
            font.bold: true
        }
        Text {
            anchors { right: parent.right; left: nameplate.right; leftMargin: 18 * root.u; verticalCenter: parent.verticalCenter }
            visible: root.systemCount > 1
            elide: Text.ElideRight
            text: root.systemName(1)
            color: "#ffffff"
            style: Text.Outline
            styleColor: "#000000"
            font.pixelSize: 17 * root.u
            font.bold: true
        }
    }

    // Game stats: from here to the line "End of the game stats" the page and the cabinet's menu have the same code; a test compares them.
    // The signs: "plays" is a joystick and "time" a clock. s: how wide.
    function statSign(c, s, kind, color) {
        c.save();
        c.scale(s / 24, s / 24);
        c.strokeStyle = color;
        c.fillStyle = color;
        c.lineWidth = 2.2;
        c.lineCap = "round";
        c.lineJoin = "round";
        c.beginPath();
        if (kind === "plays") {
            c.arc(12, 5.6, 4, 0, 2 * Math.PI);
            c.fill();
            c.beginPath();
            c.moveTo(12, 9);
            c.lineTo(12, 15.5);
            c.moveTo(4, 20.6);
            c.lineTo(4, 18.4);
            c.quadraticCurveTo(4, 15.8, 6.6, 15.8);
            c.lineTo(17.4, 15.8);
            c.quadraticCurveTo(20, 15.8, 20, 18.4);
            c.lineTo(20, 20.6);
            c.closePath();
        } else {
            c.arc(12, 12, 9, 0, 2 * Math.PI);
            c.moveTo(12, 6.8);
            c.lineTo(12, 12);
            c.lineTo(15.6, 14.2);
        }
        c.stroke();
        c.restore();
    }
    // What stands beside a sign. one: [plays, seconds, visit].
    function statText(kind, one) {
        if (kind === "plays")
            return "" + one[0];
        var minutes = Math.floor(one[1] / 60), hours = Math.floor(minutes / 60);
        return minutes < 1 ? "< 1 m" : hours < 1 ? minutes + " m" : hours > 99 ? hours + " h" : hours + " h " + (minutes % 60) + " m";
    }
    function statName(kind) {
        return kind === "plays" ? "PLAYS" : "PLAY TIME";
    }
    // End of the game stats.

    // Arcade buttons: from here to the line "End of the arcade buttons" the page and the cabinet's menu have the same code; a test compares them.
    // A push button of the control panel, s wide, seen from above: a round ring with a glint at each side, a dark gap, and a cap that shows a window.
    function arcadeButton(c, x, y, s, name) {
        var tones = { red: ["#ff4a55", "#d6081f", "#8a0212", "#e62437"], blue: ["#3f82f2", "#1049bd", "#04256f", "#2159cc"], orange: ["#ff9a5c", "#f7641c", "#b03505", "#fc7a37"], white: ["#ffffff", "#ececec", "#aeb2b8", "#f8f8f8"] }[name];
        function ball(r, dx, dy, stops) {
            var g = c.createRadialGradient(dx, dy, 0, dx, dy, r * 1.75);
            for (var i = 0; i < stops.length; i++)
                g.addColorStop(stops[i][0], stops[i][1]);
            c.fillStyle = g;
            c.beginPath();
            c.arc(0, 0, r, 0, 2 * Math.PI);
            c.fill();
        }
        function bow(r, from, to, wide, color) {
            c.beginPath();
            c.arc(0, 0, r, from * Math.PI, to * Math.PI);
            c.lineWidth = wide;
            c.strokeStyle = color;
            c.stroke();
        }
        c.save();
        c.translate(x + s / 2, y + s / 2);
        c.scale(s / 100, s / 100);
        c.lineCap = "round";
        // The shadow on the panel, and a thin light edge, so that it stands out from a bar of its own color.
        c.fillStyle = "rgba(0,0,0,0.3)";
        c.beginPath();
        c.arc(1.5, 3.5, 46.5, 0, 2 * Math.PI);
        c.fill();
        c.fillStyle = name === "white" ? "#8d9198" : "rgba(255,255,255,0.8)";
        c.beginPath();
        c.arc(0, 0, 47, 0, 2 * Math.PI);
        c.fill();
        // The ring.
        ball(45, -14, -24, [[0, tones[0]], [0.45, tones[1]], [1, tones[2]]]);
        bow(39.5, 1.02, 1.36, 3.4, name === "white" ? "#ffffff" : "rgba(255,255,255,0.75)");
        bow(39.5, 1.84, 2.04, 3, name === "white" ? "#ffffff" : "rgba(255,255,255,0.6)");
        // The gap is wider at the lower right, where the cap throws its shadow.
        c.fillStyle = name === "white" ? "#5b5d61" : "rgba(0,0,0,0.62)";
        c.beginPath();
        c.arc(0.9, 1.2, 33.4, 0, 2 * Math.PI);
        c.fill();
        // The cap, with light on its upper edge.
        ball(31, -8, -12, [[0, tones[3]], [0.5, tones[1]], [0.75, tones[1]], [1, tones[2]]]);
        bow(29.6, 0.95, 1.62, 1.8, name === "white" ? "#ffffff" : "rgba(255,255,255,0.5)");
        // The window in it.
        c.fillStyle = name === "white" ? "rgba(255,255,255,0.95)" : "rgba(255,255,255,0.62)";
        c.beginPath();
        c.arc(0, 0, 26.5, 0.06 * Math.PI, 0.36 * Math.PI);
        c.lineTo(5.5, 14);
        c.lineTo(12, 4.5);
        c.closePath();
        c.fill();
        c.restore();
    }
    // End of the arcade buttons.

    // Border effects: from here to the line "End of the border effects" the page and the cabinet's menu have the same code; a test compares them.
    // A number from 0 to 1 that is always the same for the same n, so that every spark keeps its own size and place.
    function dice(n) {
        var v = Math.sin(n * 127.1 + 11.7) * 43758.5453;
        return v - Math.floor(v);
    }
    // The color between a and b, both "#rrggbb"; k: 0 is a, 1 is b.
    function blend(a, b, k) {
        var out = "#";
        for (var i = 1; i < 7; i += 2) {
            var v = Math.round(parseInt(a.substr(i, 2), 16) * (1 - k) + parseInt(b.substr(i, 2), 16) * k).toString(16);
            out += v.length < 2 ? "0" + v : v;
        }
        return out;
    }
    // The point at way p (0 to 1, clockwise) on a frame of w by h with corners of r, moved outwards by out, and the direction there in degrees.
    function framePoint(p, w, h, r, out) {
        var q = Math.PI * r / 2, d = (p - Math.floor(p)) * (2 * (w + h) - 8 * r + 4 * q);
        for (var k = 0; k < 4; k++) {
            var dx = [1, 0, -1, 0][k], dy = [0, 1, 0, -1][k], side = (k % 2 ? h : w) - 2 * r;
            if (d < side || k === 3 && d >= side + q)
                return [(k === 0 || k === 3 ? r : w - r) + dy * (r + out) + dx * d, (k < 2 ? r : h - r) - dx * (r + out) + dy * d, k * 90];
            d -= side;
            if (d < q) {
                var c = Math.cos(d / r), s = Math.sin(d / r);
                return [(k < 2 ? w - r : r) + (dy * c + dx * s) * (r + out), (k === 0 || k === 3 ? r : h - r) + (dy * s - dx * c) * (r + out), k * 90 + d / r * 180 / Math.PI];
            }
            d -= q;
        }
    }
    // The pieces of a border effect on a tile of w by h, t seconds after its game was highlighted. Each piece is a rounded bar:
    // [middle x, middle y, width, height, turn in degrees, color, opacity, corner, line]. With a line it is only an outline of that width.
    function borderParts(kind, t, w, h, high) {
        var list = [], i, k, a, b, q, n, s, size, around = 2 * (w + h - 28) - 104 + 26 * Math.PI, turn = 2 * Math.PI;
        function at(p, out) {
            var f = framePoint(p, w - 14, h - 14, 13, out || 0);
            return [f[0] + 7, f[1] + 7, f[2]];
        }
        function dot(x, y, wide, color, alpha) {
            list.push([x, y, wide, wide, 0, color, alpha, wide / 2, 0]);
        }
        // A piece of a longer line: its ends are straight, so that no seams show, and round in the corners of the frame.
        function link(at, wide, thick, color, alpha) {
            list.push([at[0], at[1], wide, thick, at[2], color, alpha, at[2] % 90 ? thick / 2 : 0, 0]);
        }
        function bar(x, y, wide, thick, angle, color, alpha) {
            list.push([x, y, wide, thick, angle, color, alpha, thick / 2, 0]);
        }
        // An outline round the tile, grow further out than the frame.
        function outline(grow, line, color, alpha) {
            list.push([w / 2, h / 2, w - 8 + 2 * grow, h - 8 + 2 * grow, 0, color, alpha, Math.max(4, 16 + grow), line]);
        }
        if (kind === "glitter") {
            // A trail of sparkles as long as the frame. It starts at the top left with the leading one alone and grows for one lap; from then on
            // a sparkle goes out only when the leading one catches up with it. Every second one is a star that turns all the way round.
            var run = t / 4.444, soft = blend(high, "#ffffff", 0.5);
            for (i = 0; i < 60; i++) {
                var tail = i / 60, lag = i ? Math.pow(tail, 1.1) * 0.985 + 0.012 * dice(i + 5) : 0;
                if (run < lag)
                    break;
                a = at(run - lag, (dice(i + 20) - 0.5) * 13);
                size = i ? (10 - 4 * tail) * (0.55 + 0.75 * dice(i + 40)) : 15;
                var glow = i ? (1 - tail * 0.5) * Math.min(1, (1 - tail) / 0.08, (run - lag) / 0.02) * (0.55 + 0.45 * Math.sin(turn * (run * (3 + i % 3) + dice(i + 60)))) : 1;
                var tone = i % 4 === 1 || i % 4 === 2 ? soft : "#ffffff";
                dot(a[0], a[1], size, tone, glow);
                for (k = 0; k < 2 && i % 2 === 0; k++)
                    bar(a[0], a[1], size * 3.4, size * 0.3, 360 * run * (i % 8 > 3 ? -1 : 1) * (2 + i % 3) + k * 90, tone, glow);
            }
        } else if (kind === "laser") {
            // Two beams chase each other: a white-hot line in a red glow.
            for (b = 0; b < 2; b++) {
                for (i = 23; i >= 0; i--) {
                    a = at(t / 2.2 + b / 2 - i * 0.0145);
                    q = 1 - i / 24;
                    link(a, around * 0.0145, 5 + 9 * q, "#ff1f3a", 0.55 * q);
                    link(a, around * 0.0145 + 0.6, 1.5 + 3 * q, "#ffe3e6", q);
                }
                dot(a[0], a[1], 26, "#ff1f3a", 0.45);
                dot(a[0], a[1], 13, "#ffffff", 1);
            }
        } else if (kind === "fire") {
            // Tongues that lean and flicker, each with its own beat. A tongue is four upright bars on one spot, from a thin red one that is the
            // tip to a wide orange one, with a yellow heart.
            outline(0, 9, "#ff5a10", 1);
            for (i = 0; i < 40; i++) {
                a = at((i + 0.6 * dice(i + 60)) / 40);
                size = (34 + 28 * dice(i + 90)) * (0.7 + 0.3 * Math.sin(t * (7 + 6 * dice(i + 30)) + i * 2.4));
                for (k = 0; k < 6; k++) {
                    b = size * [1, 0.88, 0.72, 0.52, 0.46, 0.3][k];
                    q = Math.sin(t * 5 + i * 1.7) * 0.22 * (1 - k * 0.12);
                    bar(a[0] + Math.sin(q) * b / 2, a[1] + 6 - Math.cos(q) * b / 2, b, [5, 10, 16, 22, 11, 7][k], q * 180 / Math.PI + 90,
                        ["#d92c1c", "#ec4419", "#fb5e17", "#ff7f1c", "#ffc637", "#fff0a6"][k], 1);
                }
            }
        } else if (kind === "rainbow") {
            outline(1, 15, "#ffffff", 0.16);
            for (i = 0; i < 72; i++) {
                a = at((i + 0.5) / 72);
                var hues = ["#ff3b3b", "#ffb02e", "#f7f23c", "#3ddc5a", "#33c8ff", "#5a62ff", "#e14bff"];
                q = (i / 72 - t / 3.5) % 1;
                q = (q < 0 ? q + 1 : q) * 7;
                k = Math.floor(q) % 7;
                link(a, around / 72 + 1.5, 9, blend(hues[k], hues[(k + 1) % 7], q - Math.floor(q)), 1);
            }
        } else if (kind === "pulse") {
            // The frame beats, and every beat sends out a ring.
            s = Math.pow(0.5 + 0.5 * Math.cos(t / 1.2 * turn), 3);
            for (i = 0; i < 3; i++) {
                q = t / 3.6 + i / 3;
                q -= Math.floor(q);
                outline(2 + 34 * q, 1.5 + 7 * (1 - q), high, 0.85 * (1 - q) * (1 - q));
            }
            outline(1 + 2 * s, 6 + 7 * s, blend(high, "#ffffff", 0.75 * s), 1);
        } else if (kind === "electric") {
            // A crooked line that jumps to another shape 14 times a second, with short sparks that leave it.
            n = Math.floor(t * 14) % 991;
            s = 0.6 + 0.4 * dice(n + 0.5);
            var points = [], pair = function (p1, p2, thick) {
                var x = p2[0] - p1[0], y = p2[1] - p1[1], len = Math.sqrt(x * x + y * y), angle = Math.atan2(y, x) * 180 / Math.PI;
                bar((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, len + thick * 3, thick * 3.4, angle, "#2f7dff", 0.42 * s);
                bar((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2, len + thick, thick, angle, "#eef8ff", s);
            };
            for (i = 0; i < 52; i++)
                points.push(at((i + 0.7 * dice(i * 3.1 + n)) / 52, (dice(i * 7.7 + n * 1.3) - 0.5) * 19));
            for (i = 0; i < 52; i++)
                pair(points[i], points[(i + 1) % 52], 2.8);
            for (i = 0; i < 4; i++) {
                q = dice(i * 17 + n * 2.1);
                a = at(q);
                for (k = 1; k < 4; k++) {
                    b = at(q + (dice(i * 5 + k + n) - 0.4) * 0.012 * k, k * 10);
                    pair(a, b, 2.4 - k * 0.5);
                    a = b;
                }
            }
        } else if (kind === "neon") {
            // Two tubes that change their color, with a flicker as they come on.
            var tubes = ["#ff2bd6", "#22e6ff", "#a6ff2b", "#ff9a1f"];
            q = t / 3;
            n = Math.floor(q) % 4;
            q = (q - Math.floor(q)) * 3;
            s = q < 0.45 && dice(Math.floor(t * 22) % 997) < 0.45 ? 0.25 : 1;
            for (i = 0; i < 2; i++) {
                k = tubes[(n + i) % 4];
                outline(i * 11 - 1, 17 - i * 5, k, 0.32 * s);
                outline(i * 11 - 6, 7 - i * 2, k, s);
                outline(i * 11 - 7.5, 2.6 - i, "#ffffff", 0.85 * s);
            }
        } else if (kind === "ice") {
            outline(1, 10, "#bfe9ff", 0.8);
            outline(-1, 3, "#ffffff", 0.6 + 0.3 * Math.sin(t * 1.3));
            // Crystals grow on the frame, turn a little and melt.
            for (i = 0; i < 30; i++) {
                q = t / (3 + 2.4 * dice(i + 30)) + dice(i + 60);
                n = Math.floor(q) % 97;
                q -= Math.floor(q);
                a = at((i + 0.8 * dice(i * 3 + n)) / 30, (dice(i + n) - 0.4) * 10);
                size = 34 * (0.5 + 0.6 * dice(i + 90)) * Math.pow(Math.sin(q * Math.PI), 0.6);
                for (k = 0; k < 3; k++)
                    bar(a[0], a[1], size, size * 0.11 + 0.8, dice(i + 120) * 60 + q * 30 + k * 60, i % 3 ? "#ffffff" : "#8fd8ff", 0.95 * Math.min(1, size / 12));
            }
        } else if (kind === "bulbs") {
            // Bulbs as round an old marquee: every third one is lit, and the light goes round.
            n = Math.max(1, Math.round(around / 96)) * 3;
            s = Math.floor(t / 0.2) % 3;
            for (i = 0; i < n; i++) {
                a = at(i / n);
                q = (i - s + 3) % 3 === 0;
                dot(a[0], a[1], 24, "#ffae2b", q ? 0.4 : 0);
                dot(a[0], a[1], 13, q ? "#fff4c2" : "#8a5416", 1);
            }
        }
        return list;
    }
    // End of the border effects.
    // Cherry blossoms: from here to the line "End of the cherry blossoms" the page and the cabinet's menu have the same code; a test compares them.
    // One blossom from the front, drawn into a square with sides of s. kind: 0 pink, 1 white with a pink middle, 2 a deeper pink, 3 white and pink with a second ring of petals.
    function blossom(c, s, kind) {
        var r = s * 0.47, turn = Math.PI * 2, i, k, n, g, a, far, bend, ring;
        var tones = [["#e2447f", "#f9b4cd", "#fde3ec", "#f7a3c1"], ["#e4588c", "#fbdde7", "#ffffff", "#fbd3e0"], ["#cf2f6e", "#f48fb3", "#fac4d7", "#ee7ba5"], ["#d63c78", "#f8c3d6", "#fff4f8", "#f6aac6"]][kind];
        c.save();
        c.translate(s / 2, s / 2);
        for (ring = kind === 3 ? 0 : 1; ring < 2; ring++)
            for (i = 0; i < 5; i++) {
                n = kind * 40 + ring * 20 + i;
                c.save();
                c.rotate((i + (ring ? 0 : 0.5) + (dice(n) - 0.5) * 0.16) * turn / 5);
                far = r * (ring ? 0.9 + 0.1 * dice(n + 7) : 1) * (kind === 3 && ring ? 0.86 : 1);
                bend = (dice(n + 13) - 0.5) * 0.1;
                c.scale(far * (ring ? 0.8 : 0.9), far);
                // A petal: narrow at the middle of the flower, round, with a small notch at its end.
                c.beginPath();
                c.moveTo(0, 0);
                c.bezierCurveTo(-0.12, -0.16, -0.5, -0.34, -0.49, -0.66);
                c.bezierCurveTo(-0.48, -0.88, -0.27, -1.02, -0.12, -0.98);
                c.quadraticCurveTo(-0.05, -0.97, bend, -0.9);
                c.quadraticCurveTo(0.06, -0.97, 0.14, -0.99);
                c.bezierCurveTo(0.3, -1.01, 0.48, -0.86, 0.49, -0.64);
                c.bezierCurveTo(0.5, -0.34, 0.12, -0.16, 0, 0);
                c.closePath();
                g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
                g.addColorStop(0, tones[0]);
                g.addColorStop(0.3, tones[1]);
                g.addColorStop(0.66, tones[2]);
                g.addColorStop(1, tones[3]);
                c.fillStyle = g;
                c.fill();
                c.lineWidth = 0.025;
                c.strokeStyle = "rgba(190,60,110,0.35)";
                c.stroke();
                // Fine veins.
                c.lineWidth = 0.014;
                c.strokeStyle = "rgba(214,80,130,0.22)";
                for (k = -2; k < 3; k++) {
                    c.beginPath();
                    c.moveTo(k * 0.03, -0.2);
                    c.quadraticCurveTo(k * 0.13, -0.5, k * 0.14, -0.8);
                    c.stroke();
                }
                c.restore();
            }
        // The threads in the middle, each with a small golden or red end.
        for (i = 0; i < 15; i++) {
            n = kind * 40 + i;
            a = (i + 0.7 * dice(n + 300)) * turn / 15;
            far = r * (0.3 + 0.26 * dice(n + 330));
            bend = a + (dice(n + 360) - 0.5) * 0.7;
            c.lineWidth = Math.max(0.5, r * 0.022);
            c.strokeStyle = "#d8487f";
            c.beginPath();
            c.moveTo(0, 0);
            c.quadraticCurveTo(Math.cos(bend) * far * 0.55, Math.sin(bend) * far * 0.55, Math.cos(a) * far, Math.sin(a) * far);
            c.stroke();
            c.fillStyle = i % 3 ? "#f2b233" : "#b3344f";
            c.beginPath();
            c.arc(Math.cos(a) * far, Math.sin(a) * far, Math.max(0.7, r * 0.042), 0, turn);
            c.fill();
        }
        c.fillStyle = "#a81f52";
        c.beginPath();
        c.arc(0, 0, r * 0.085, 0, turn);
        c.fill();
        c.restore();
    }
    // Where a blossom is on its way down. p: 0 at the top to 1 at the bottom; n: a number for this one way. It sways to the left and right, and turns
    // one way round, faster while it swings. Gives the place across (0 to 1), the turn in degrees and how clear it is.
    function blossomAt(p, n) {
        var swing = Math.sin((p * (2 + Math.floor(dice(n) * 3)) + dice(n + 0.3)) * Math.PI * 2);
        return [0.02 + 0.96 * dice(n + 0.6) + swing * (0.025 + 0.03 * dice(n + 0.9)),
            dice(n + 1.2) * 360 + (dice(n + 1.5) < 0.5 ? -1 : 1) * p * (360 + 540 * dice(n + 1.8)) + swing * 22,
            p < 0.86 ? 1 : (1 - p) / 0.14];
    }
    // End of the cherry blossoms.
    // D12: from here to the line "End of D12" the page and the cabinet's menu have the same code; a test compares them.
    // A twelve-sided die that grows into its three stellations and back. All four forms are the same 62 points, only nearer to the middle or farther
    // from it: 12 over the middles of the faces (0 to 11), 20 at the corners (12 to 31) and 30 at the middles of the edges (32 to 61).
    function d12Shape() {
        var f = (1 + Math.sqrt(5)) / 2, faces = [], corners = [], middles = [], edges = [], i, j, k, m, a, b, c, e;
        function dot(p, q) {
            return p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
        }
        function unit(p) {
            var n = Math.sqrt(dot(p, p));
            return [p[0] / n, p[1] / n, p[2] / n];
        }
        for (a = -1; a < 2; a += 2)
            for (b = -1; b < 2; b += 2) {
                faces.push(unit([0, a * f, b]), unit([a * f, b, 0]), unit([a, 0, b * f]));
                corners.push(unit([a, b, -1]), unit([a, b, 1]), unit([0, a / f, b * f]), unit([a / f, b * f, 0]), unit([a * f, 0, b / f]));
            }
        // An edge: its two corners and the two faces beside it.
        for (i = 0; i < 20; i++)
            for (j = 0; j < i; j++)
                if (dot(corners[i], corners[j]) > 0.7) {
                    e = [i + 12, j + 12];
                    for (k = 0; k < 12; k++)
                        if (dot(faces[k], corners[i]) > 0.7 && dot(faces[k], corners[j]) > 0.7)
                            e.push(k);
                    edges.push(e);
                    middles.push(unit([corners[i][0] + corners[j][0], corners[i][1] + corners[j][1], corners[i][2] + corners[j][2]]));
                }
        var at = faces.concat(corners, middles), out = { at: at, sides: [], spikes: [], tips: [], all: [], lines: [[], [], []] };
        // Every side has its points in the same order, seen from outside.
        function add(list, p, q, r) {
            a = at[p];
            b = at[q];
            c = at[r];
            var way = a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
            list.push(way > 0 ? [p, q, r] : [p, r, q]);
        }
        for (i = 0; i < 30; i++) {
            e = edges[i];
            m = i + 32;
            out.lines[0].push([e[0], m, e[1]]);
            out.lines[1].push([e[2], m, e[3]]);
            for (j = 0; j < 2; j++) {
                add(out.spikes, e[2 + j], e[0], e[1]);
                add(out.tips, e[j], e[2], e[3]);
                for (k = 0; k < 2; k++)
                    add(out.all, m, e[j], e[2 + k]);
            }
        }
        for (i = 0; i < 12; i++) {
            // The five corners of a face, one after the other.
            var next = {}, ring = [];
            for (j = 0; j < 60; j++)
                if (out.spikes[j][0] === i)
                    next[out.spikes[j][1]] = out.spikes[j][2];
            for (k in next) {
                out.lines[2].push([i, +k]);
                m = +k;
            }
            for (j = 0; j < 5; j++) {
                ring.push(m);
                m = next[m];
            }
            out.sides.push(ring);
        }
        return out;
    }
    // How far the three kinds of points are from the middle in each form, and the size it is shown at: dodecahedron, small stellated dodecahedron,
    // great dodecahedron, great stellated dodecahedron. Then how clear the three kinds of lines are: those of the die, between the tips, and up to the tips.
    function d12Form(n) {
        return [[1.37638, 1.73205, 1.61803, 0.45, 1, 0, 0], [3.07768, 1.73205, 1.61803, 0.32, 1, 0, 1], [3.07768, 1.73205, 2.61803, 0.3, 0, 1, 1], [3.07768, 7.33708, 2.61803, 0.1363, 0, 1, 1]][n % 4];
    }
    // Each form stays for three seconds, then takes two to become the next one. Gives the form, and how far it is on its way to the next (0 to 1).
    function d12Stage(t) {
        var w = t / 5, n = Math.floor(w), p = Math.max(0, (w - n - 0.6) / 0.4);
        return [n % 4, p * p * (3 - 2 * p)];
    }
    // There are two, a large one and a smaller one. The second is two forms ahead.
    function d12Size(i) {
        return i ? 260 : 340;
    }
    // Where the left upper corner of number i is, on a screen so wide and high. They keep clear of each other: the way from the middle of one to the
    // middle of the other turns to and fro, and gets longer and shorter, but never shorter than both halves and a small gap. The place between them
    // wanders through the room that is left.
    function d12At(i, t, wide, high) {
        var w = wide - 340, h = high - 340, near = 320, k = 0.5 + 0.5 * Math.sin(t * 0.19 + 2.2), way = 0.6 + t * 0.06 + 1.1 * Math.sin(t * 0.083);
        var x = Math.cos(way) * (near + (0.88 * w - near) * k), y = Math.sin(way) * (near + (0.88 * h - near) * k), half = d12Size(i) / 2, side = i ? 0.5 : -0.5;
        return [170 + w / 2 + 0.47 * (w - Math.sqrt(x * x + 900)) * Math.sin(t * 0.11 + 0.6) + side * x - half,
            170 + h / 2 + 0.47 * (h - Math.sqrt(y * y + 900)) * Math.sin(t * 0.157 + 0.4) + side * y - half];
    }
    // Draws it into a square with sides of s. t: seconds. shape: from d12Shape. main, high: two colors of the theme, "#rrggbb".
    function d12(c, s, t, shape, main, high) {
        var stage = d12Stage(t), n = stage[0], p = stage[1], from = d12Form(n), to = d12Form(n + 1), size = s * 0.47, far = [], i, j, k, q, v, x, y, z;
        for (i = 0; i < 3; i++)
            far.push(from[i] * from[3] * (1 - p) + to[i] * to[3] * p);
        // Every point of the shape, turned; then where it is on the screen, a little larger when it is near.
        var ax = t * 0.37, ay = t * 0.53, sx = Math.sin(ax), cx = Math.cos(ax), sy = Math.sin(ay), cy = Math.cos(ay), body = [], turned = [], seen = [];
        function turn(v) {
            var x = v[0] * cy + v[2] * sy, z = v[2] * cy - v[0] * sy;
            return [x, v[1] * cx - z * sx, v[1] * sx + z * cx];
        }
        for (i = 0; i < 62; i++) {
            k = far[i < 12 ? 0 : i < 32 ? 1 : 2];
            v = shape.at[i];
            v = [v[0] * k, v[1] * k, v[2] * k];
            body.push(v);
            v = turn(v);
            turned.push(v);
            k = size / (1 - 0.2 * v[2]);
            seen.push([s / 2 + v[0] * k, s / 2 + v[1] * k]);
        }
        function rgb(tone) {
            return [parseInt(tone.substr(1, 2), 16), parseInt(tone.substr(3, 2), 16), parseInt(tone.substr(5, 2), 16)];
        }
        function mix(a, b, k) {
            return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
        }
        function css(a) {
            return "rgb(" + Math.round(a[0]) + "," + Math.round(a[1]) + "," + Math.round(a[2]) + ")";
        }
        var white = [255, 255, 255], bright = rgb(high), deep = mix(rgb(main), bright, 0.3), pale = mix(bright, white, 0.55), line = css(mix(bright, white, 0.5));
        function lines(front) {
            c.strokeStyle = line;
            for (var i = 0; i < 3; i++) {
                var clear = from[4 + i] * (1 - p) + to[4 + i] * p;
                if (clear < 0.02)
                    continue;
                c.globalAlpha = clear * (front ? 0.95 : 0.3);
                c.lineWidth = s * (front ? 0.007 : 0.0045);
                c.beginPath();
                for (var j = 0; j < shape.lines[i].length; j++) {
                    var l = shape.lines[i][j], z = 0;
                    for (var k = 0; k < l.length; k++)
                        z += turned[l[k]][2];
                    if (z > 0 !== front)
                        continue;
                    c.moveTo(seen[l[0]][0], seen[l[0]][1]);
                    for (k = 1; k < l.length; k++)
                        c.lineTo(seen[l[k]][0], seen[l[k]][1]);
                }
                c.stroke();
            }
        }
        c.save();
        c.lineJoin = "round";
        c.lineCap = "round";
        lines(false);
        // As few sides as the form needs, the far ones first. A side has the color of the way it faces, so that parts of one plane look like one.
        var sides = p > 0 ? [shape.spikes, shape.all, shape.tips, shape.all][n] : [shape.sides, shape.spikes, shape.tips, shape.tips][n], order = [];
        for (i = 0; i < sides.length; i++)
            order.push([turned[sides[i][0]][2] + turned[sides[i][1]][2] + turned[sides[i][2]][2], sides[i]]);
        order.sort(function (a, b) { return a[0] - b[0]; });
        for (i = 0; i < order.length; i++) {
            q = order[i][1];
            v = body[q[0]];
            var a = body[q[1]], b = body[q[2]];
            x = (a[1] - v[1]) * (b[2] - v[2]) - (a[2] - v[2]) * (b[1] - v[1]);
            y = (a[2] - v[2]) * (b[0] - v[0]) - (a[0] - v[0]) * (b[2] - v[2]);
            z = (a[0] - v[0]) * (b[1] - v[1]) - (a[1] - v[1]) * (b[0] - v[0]);
            k = Math.sqrt(x * x + y * y + z * z) || 1;
            k = [x / k, y / k, z / k];
            v = turn(k);
            var tone = 0.5 + 0.5 * Math.sin(k[0] * 5 + k[1] * 3 + k[2] * 4), light = Math.max(0, v[2] * 0.75 - v[1] * 0.55 - v[0] * 0.37), front = v[2] > 0.2 * (v[0] * turned[q[0]][0] + v[1] * turned[q[0]][1] + v[2] * turned[q[0]][2]);
            tone = tone < 0.5 ? mix(deep, bright, tone * 2) : mix(bright, pale, tone * 2 - 1);
            c.globalAlpha = front ? 0.22 + 0.28 * light : 0.14;
            c.fillStyle = css(mix(tone, white, 0.6 * Math.pow(light, 8)));
            c.beginPath();
            c.moveTo(seen[q[0]][0], seen[q[0]][1]);
            for (j = 1; j < q.length; j++)
                c.lineTo(seen[q[j]][0], seen[q[j]][1]);
            c.closePath();
            c.fill();
        }
        lines(true);
        c.restore();
    }
    // End of D12.
    // Flying toasters: from here to the line "End of the flying toasters" the page and the cabinet's menu have the same code; a test compares them.
    // A chrome toaster for two slices, empty, with the wings of a bird, drawn into a square with sides of s. pose: its wings, 0 all the way up to 1 all the
    // way down. It flies to the lower left.
    function toaster(c, s, pose) {
        var deep = 1.5, wide = 0.98, high = 0.98, round = 0.25, foot = 0.13, unit = s * 0.268, i, j, k, p, q, g, a;
        // A place on the screen. x: from its front to its back, y: from the far side to the near one, z: up.
        function at(x, y, z) {
            return [s * 0.4 + ((x - 0.35) * 0.8 + (y - 0.5) * 0.66) * unit, s * 0.735 + ((y - 0.5) * 0.36 - (x - 0.35) * 0.46 - z * 0.98) * unit];
        }
        function path(points) {
            c.beginPath();
            c.moveTo(points[0][0], points[0][1]);
            for (var i = 1; i < points.length; i++)
                c.lineTo(points[i][0], points[i][1]);
        }
        function shape(points, fill, line, thick) {
            path(points);
            c.closePath();
            c.fillStyle = fill;
            c.fill();
            if (line) {
                c.strokeStyle = line;
                c.lineWidth = thick * unit;
                c.stroke();
            }
        }
        function shades(from, to, stops) {
            var g = c.createLinearGradient(from[0], from[1], to[0], to[1]);
            for (var i = 0; i < stops.length; i++)
                g.addColorStop(stops[i][0], stops[i][1]);
            return g;
        }
        // A wing: feathers that spread like a fan, the long ones at its end, and two rows of short ones over them. side: 1 the near wing, -1 the far one.
        function wing(side) {
            var reach = 1.05, down = 0.5 - 0.5 * Math.cos(Math.PI * pose), lift = 1.72 - down * 2.47;
            // A place on the wing. u: along it, v: backwards. The end follows a little later than the rest.
            function on(u, v) {
                var bend = lift + (down - 0.45) * 0.55 * u - 0.12 * u, y = 0, z = 0;
                for (var i = 0; i < 4; i++) {
                    var turn = lift + (bend - lift) * (i + 0.5) / 4;
                    y += Math.cos(turn) * u / 4;
                    z += Math.sin(turn) * u / 4;
                }
                return at(0.42 + v, (side > 0 ? wide + 0.01 : -0.01) + side * y, 0.6 + z - 0.3 * v);
            }
            function feather(u, v, angle, length, thick, fill) {
                // Not unshift: in the cabinet's Qt 5.15 it can lose an entry.
                var left = [], right = [], sx = Math.sin(angle), cx = Math.cos(angle);
                for (var i = 0; i <= 12; i++) {
                    var t = Math.sin(i * Math.PI / 24), w = thick * Math.pow(Math.sin(Math.PI * (0.16 + 0.84 * Math.pow(t, 1.9))), 0.5), bow = 0.09 * length * t * t;
                    left.push(on(u + sx * length * t + cx * w - bow * cx, v + cx * length * t - sx * w + bow * sx));
                    right.push(on(u + sx * length * t - cx * w - bow * cx, v + cx * length * t + sx * w + bow * sx));
                }
                shape(left.concat(right.reverse()), fill, "#5f6f88", 0.022);
            }
            var dim = side < 0;
            for (k = 0; k < 3; k++) {
                var n = [9, 8, 6][k];
                for (i = n - 1; i >= 0; i--) {
                    q = i / (n - 1);
                    feather(reach * (0.06 + 0.8 * q) * [1, 0.97, 0.94][k], 0.05, 0.1 + 1.12 * q * q, [0.46 + 0.36 * q, 0.31 + 0.18 * q, 0.19 + 0.08 * q][k], [0.082, 0.078, 0.072][k],
                        dim ? ["#c3cede", "#d2dbe8", "#dfe6f0"][k] : [i % 2 ? "#e9eff8" : "#dde6f2", "#f4f8fd", "#ffffff"][k]);
                }
            }
            // The front edge of the wing, thick at the body and thin at its end.
            var top = [], under = [];
            for (i = 0; i <= 10; i++) {
                q = i / 10;
                top.push(on(reach * 0.93 * q, -0.05 - 0.05 * Math.sin(Math.PI * q)));
                under.push(on(reach * 0.93 * q, 0.12 - 0.17 * q));
            }
            shape(top.concat(under.reverse()), dim ? "#e3e9f2" : "#ffffff", "#5f6f88", 0.022);
        }
        c.save();
        c.lineJoin = "round";
        c.lineCap = "round";
        wing(-1);
        // The outline of its front, from the near bottom over the top to the far bottom.
        var edge = [[wide, foot]];
        for (i = 0; i <= 8; i++)
            edge.push([wide - round + round * Math.cos(i * Math.PI / 16), high - round + round * Math.sin(i * Math.PI / 16)]);
        for (i = 0; i <= 8; i++)
            edge.push([round - round * Math.sin(i * Math.PI / 16), high - round + round * Math.cos(i * Math.PI / 16)]);
        edge.push([0, foot]);
        // Feet and base.
        for (i = 0; i < 3; i++) {
            p = at([0.12, 0.12, deep - 0.15][i], [0.14, wide - 0.1, wide - 0.1][i], 0);
            c.fillStyle = "#0c0e13";
            c.beginPath();
            c.arc(p[0], p[1] + 0.02 * unit, 0.065 * unit, 0, Math.PI * 2);
            c.fill();
        }
        shape([at(0, 0, 0.03), at(0, wide, 0.03), at(deep, wide, 0.03), at(deep, wide, foot + 0.04), at(0, wide, foot + 0.04), at(0, 0, foot + 0.04)], "#1b1f29", "#0c0e13", 0.03);
        // The side: chrome that mirrors a bright sky, a dark horizon and the ground.
        shape([at(0, wide, foot), at(0, wide, high - round), at(deep, wide, high - round), at(deep, wide, foot)],
            shades(at(0.3, wide, high - round), at(0.52, wide, foot), [[0, "#dfe7f1"], [0.24, "#a9b6c8"], [0.42, "#4d5a70"], [0.5, "#36415a"], [0.56, "#8896ab"], [0.78, "#d3dce8"], [1, "#f6f9fd"]]));
        // The rounded edges and the top, as far as they can be seen: the rest faces away.
        var tones = ["#dfe7f1", "#eef3f9", "#ffffff", "#ffffff", "#e8eef6", "#c9d3e0", "#b4c0d0", "#b9c5d5", "#c3cedc"];
        for (i = 1; i < 13; i++) {
            p = edge[i];
            q = edge[i + 1];
            g = i < 9 ? tones[i - 1] : i === 9 ? shades(at(0, 0.5, high), at(deep, 0.5, high), [[0, "#dbe3ed"], [0.3, "#c0cbd9"], [0.62, "#eef3f9"], [1, "#a7b4c6"]]) : tones[Math.max(0, 18 - i)];
            shape([at(0, p[0], p[1]), at(deep, p[0], p[1]), at(deep, q[0], q[1]), at(0, q[0], q[1])], g, i === 9 ? "" : g, 0.012);
        }
        // Two slots with a red glow, and nothing in them.
        for (i = 0; i < 2; i++) {
            a = i ? 0.55 : 0.28;
            shape([at(0.2, a, high), at(deep - 0.2, a, high), at(deep - 0.2, a + 0.15, high), at(0.2, a + 0.15, high)], "#14161d", "#6c7a90", 0.045);
            shape([at(0.25, a + 0.02, high), at(deep - 0.22, a + 0.02, high), at(deep - 0.22, a + 0.07, high), at(0.25, a + 0.07, high)],
                shades(at(0.2, a, high), at(deep - 0.2, a, high), [[0, "#a3200f"], [0.5, "#ff6a2a"], [1, "#a3200f"]]));
        }
        // Its front with the lever and the knob.
        var front = [];
        for (i = 0; i < edge.length; i++)
            front.push(at(0, edge[i][0], edge[i][1]));
        shape(front, shades(at(0, 0.1, high), at(0, 0.75, foot), [[0, "#f4f7fb"], [0.3, "#c3cddb"], [0.52, "#8a98ad"], [0.6, "#dde5ef"], [1, "#aab6c7"]]), "#39445a", 0.03);
        c.strokeStyle = "#12151c";
        c.lineWidth = 0.06 * unit;
        path([at(0, 0.5, 0.72), at(0, 0.5, 0.3)]);
        c.stroke();
        c.lineWidth = 0.13 * unit;
        path([at(-0.09, 0.36, 0.66), at(-0.09, 0.64, 0.66)]);
        c.stroke();
        c.strokeStyle = "#566176";
        c.lineWidth = 0.035 * unit;
        path([at(-0.1, 0.37, 0.69), at(-0.1, 0.62, 0.69)]);
        c.stroke();
        p = at(-0.03, 0.8, 0.27);
        c.fillStyle = "#12151c";
        c.beginPath();
        c.arc(p[0], p[1], 0.06 * unit, 0, Math.PI * 2);
        c.fill();
        // A dark line round all of it, so that it stands out from a light picture too.
        c.strokeStyle = "#39445a";
        c.lineWidth = 0.03 * unit;
        path([at(0, wide, foot), at(deep, wide, foot), at(deep, wide, high - round)]);
        for (i = 1; i < 14; i++) {
            p = at(deep, edge[i][0], edge[i][1]);
            c.lineTo(p[0], p[1]);
        }
        p = at(0, edge[13][0], edge[13][1]);
        c.lineTo(p[0], p[1]);
        c.stroke();
        // The bright line where the light catches the edge.
        c.strokeStyle = "rgba(255,255,255,0.9)";
        c.lineWidth = 0.04 * unit;
        path([at(0.08, edge[3][0], edge[3][1]), at(deep - 0.1, edge[3][0], edge[3][1])]);
        c.stroke();
        wing(1);
        c.restore();
    }
    // Where a toaster is on its way. p: 0 above the screen to 1 below it; n: a number for this one way; lane: 0 to 1, so that they do not all fly in one place.
    // Gives how far across it is (0 to 1; it starts beyond the right edge when it is more).
    function toasterAt(p, n, lane) {
        return 0.12 + 1.95 * lane + 0.1 * dice(n) - 1.12 * p;
    }
    // Which of its six pictures it shows: the wings go down and up again. beat: ten to a stroke.
    function toasterPose(beat) {
        var n = Math.floor(beat) % 10;
        return n < 6 ? n : 10 - n;
    }
    // End of the flying toasters.
    // ESCHER: from here to the line "End of ESCHER" the page and the cabinet's menu have the same code; a test compares them.
    // Solids that float in space, as in a woodcut: the five Platonic ones and three more, some of them hollow. Each: which one, hollow or not, its size.
    // 0 tetrahedron, 1 cube, 2 octahedron, 3 dodecahedron, 4 icosahedron, 5 star tetrahedron, 6 cuboctahedron, 7 rhombic dodecahedron.
    // The last three are in front of the games.
    function escherList() {
        return [[4, true, 270], [0, false, 96], [1, false, 112], [2, false, 88], [3, false, 146], [4, false, 74], [5, false, 160], [2, true, 200], [6, false, 104], [1, true, 168], [7, false, 66], [0, false, 50], [3, false, 60], [1, false, 42], [2, false, 48]];
    }
    // The sides of a solid, each with its corners, the way it faces and the lines cut into it. All of it is at most 1 from the middle.
    function escherShape(kind, hollow, size) {
        var f = (1 + Math.sqrt(5)) / 2, axes = [], cube = [], ico = [], dode = [], edges = [], a, b, d, i, j, k, sides = [];
        function dot(p, q) {
            return p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
        }
        function cross(p, q) {
            return [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
        }
        function mix(p, q, k) {
            return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k];
        }
        function unit(p) {
            return mix([0, 0, 0], p, 1 / Math.sqrt(dot(p, p)));
        }
        for (a = -1; a < 2; a += 2) {
            axes.push([a, 0, 0], [0, a, 0], [0, 0, a]);
            for (b = -1; b < 2; b += 2) {
                cube.push([a, b, -1], [a, b, 1]);
                edges.push([a, b, 0], [a, 0, b], [0, a, b]);
                ico.push([0, a * f, b], [a * f, b, 0], [a, 0, b * f]);
                dode.push([a, b, -1], [a, b, 1], [0, a / f, b * f], [a / f, b * f, 0], [a * f, 0, b / f]);
            }
        }
        var four = cube.filter(function (p) { return p[0] * p[1] * p[2] > 0; }), other = cube.filter(function (p) { return p[0] * p[1] * p[2] < 0; });
        var far = axes.map(function (p) { return mix([0, 0, 0], p, 2); });
        // The corners, and the ways the sides face.
        var made = [[four, other], [cube, axes], [axes, cube], [dode, ico], [ico, dode], [], [edges, axes.concat(cube)], [cube.concat(far), edges]][kind];
        if (kind === 5)
            for (i = 0; i < 8; i++)
                for (j = 0; j < 3; j++) {
                    a = [0, 0, 0];
                    b = [0, 0, 0];
                    a[j] = cube[i][j];
                    b[(j + 1) % 3] = cube[i][(j + 1) % 3];
                    sides.push(dot(cross(a, b), cube[i]) > 0 ? [cube[i], a, b] : [cube[i], b, a]);
                }
        else
            for (i = 0; i < made[1].length; i++) {
                var n = unit(made[1][i]), top = 0, on, u, v;
                for (j = 0; j < made[0].length; j++)
                    top = Math.max(top, dot(made[0][j], n));
                on = made[0].filter(function (p) { return dot(p, n) > top - 0.001; });
                // Round the side, seen from outside.
                u = unit(mix(on[0], n, 0).map(function (x, k) { return x - n[k] * top; }));
                v = cross(n, u);
                on = on.map(function (p) { return [Math.atan2(dot(p, v), dot(p, u)), p]; });
                on.sort(function (p, q) { return p[0] - q[0]; });
                sides.push(on.map(function (p) { return p[1]; }));
            }
        var reach = 0, gap = (3.4 + size * 0.012) / (size * 0.47), out = [];
        for (i = 0; i < sides.length; i++)
            for (j = 0; j < sides[i].length; j++)
                reach = Math.max(reach, Math.sqrt(dot(sides[i][j], sides[i][j])));
        // One flat piece, with lines beside its first edge.
        function piece(p) {
            var e = unit(mix([0, 0, 0], [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], 1)), n = unit(cross(e, [p[2][0] - p[1][0], p[2][1] - p[1][1], p[2][2] - p[1][2]])), w = cross(n, e), high = p.map(function (q) { return dot(q, w) - dot(p[0], w); }), most = 0, cuts = [], h, i, j;
            for (i = 0; i < p.length; i++)
                most = Math.max(most, high[i]);
            var count = Math.max(1, Math.round(most / gap));
            for (h = 0.5; h < count; h++) {
                var ends = [], at = most * h / count;
                for (i = 0; i < p.length; i++) {
                    j = (i + 1) % p.length;
                    if (high[i] < at !== high[j] < at)
                        ends.push(mix(p[i], p[j], (at - high[i]) / (high[j] - high[i])));
                }
                if (ends.length === 2)
                    cuts.push(ends);
            }
            out.push({ p: p, n: n, e: e, cuts: cuts, gap: most / count });
        }
        for (i = 0; i < sides.length; i++) {
            var p = sides[i].map(function (q) { return mix([0, 0, 0], q, 1 / reach); });
            if (!hollow) {
                piece(p);
                continue;
            }
            // Beams along the edges: their outside, the wall in the opening and their inside.
            var middle = [0, 0, 0], m = p.length, inner;
            for (j = 0; j < m; j++)
                middle = mix(middle, p[j], 1 / (j + 1));
            inner = p.map(function (q) { return mix(q, middle, m === 3 ? 0.4 : 0.26); });
            for (j = 0; j < m; j++) {
                k = (j + 1) % m;
                d = 0.86;
                piece([p[j], p[k], inner[k], inner[j]]);
                piece([inner[j], inner[k], mix([0, 0, 0], inner[k], d), mix([0, 0, 0], inner[j], d)]);
                piece([mix([0, 0, 0], p[k], d), mix([0, 0, 0], p[j], d), mix([0, 0, 0], inner[j], d), mix([0, 0, 0], inner[k], d)]);
            }
        }
        return out;
    }
    // Where solid number i is: 0 to 1 across and down, from just outside one edge to just outside the other. t: seconds.
    function escherAt(i, t) {
        var x = 0.17 + i * 0.6180339887 + t * (dice(i + 400) < 0.5 ? -1 : 1) * (0.006 + 0.008 * dice(i + 420)), y = 0.31 + i * 0.7548776662 + t * (dice(i + 440) < 0.5 ? -1 : 1) * (0.005 + 0.008 * dice(i + 460));
        return [x - Math.floor(x), y - Math.floor(y)];
    }
    // Draws solid number i into a square with sides of s, turned as it is at t seconds.
    function escher(c, s, t, shape, i) {
        var ax = dice(i + 500) * 6.28 + t * (0.13 + 0.17 * dice(i + 520)), ay = dice(i + 540) * 6.28 + t * (0.16 + 0.2 * dice(i + 560)) * (i % 2 ? 1 : -1), sx = Math.sin(ax), cx = Math.cos(ax), sy = Math.sin(ay), cy = Math.cos(ay), r = s * 0.47, seen = [], j, k;
        function turn(v) {
            var z = v[2] * cy - v[0] * sy;
            return [v[0] * cy + v[2] * sy, v[1] * cx - z * sx, v[1] * sx + z * cx];
        }
        for (j = 0; j < shape.length; j++) {
            var n = turn(shape[j].n);
            if (n[2] <= 0.01)
                continue;
            var p = shape[j].p.map(turn), deep = 0;
            for (k = 0; k < p.length; k++)
                deep += p[k][2] / p.length;
            seen.push([deep, p, shape[j], Math.max(0, n[2] * 0.62 - n[0] * 0.42 - n[1] * 0.66), n[2]]);
        }
        seen.sort(function (a, b) { return a[0] - b[0]; });
        c.save();
        c.translate(s / 2, s / 2);
        c.lineJoin = "round";
        c.lineCap = "butt";
        c.strokeStyle = "#11131d";
        c.fillStyle = "#f0e8cd";
        for (j = 0; j < seen.length; j++) {
            var q = seen[j][1], cuts = seen[j][2].cuts, dark = 1.04 - 1.1 * seen[j][3];
            c.beginPath();
            c.moveTo(q[0][0] * r, q[0][1] * r);
            for (k = 1; k < q.length; k++)
                c.lineTo(q[k][0] * r, q[k][1] * r);
            c.closePath();
            c.fill();
            c.lineWidth = Math.max(0.8, s * 0.007);
            c.stroke();
            // The darker the side, the thicker the lines in it. A side in full light has none.
            if (dark < 0.12)
                continue;
            // Lines on a side that is seen at a slant are nearer to each other, so they are thinner.
            var way = turn(seen[j][2].e), slant = seen[j][4] / Math.max(0.05, Math.sqrt(way[0] * way[0] + way[1] * way[1]));
            c.lineWidth = Math.max(0.35, seen[j][2].gap * r * slant * 0.66 * Math.min(1, dark));
            c.beginPath();
            for (k = 0; k < cuts.length; k++) {
                var a = turn(cuts[k][0]), b = turn(cuts[k][1]);
                c.moveTo(a[0] * r, a[1] * r);
                c.lineTo(b[0] * r, b[1] * r);
            }
            c.stroke();
        }
        c.restore();
    }
    // End of ESCHER.
    // Matrix: from here to the line "End of Matrix" the page and the cabinet's menu have the same code; a test compares them.
    // Streams of signs that rain down. The first sign of a stream is the brightest; those left behind it stay where they are, change now and then and fade.
    // The signs are drawn, as the cabinet may not have the letters. Each is its name and its lines on a field of 6 by 8: two digits for a corner, a space
    // where the pen is lifted. Latin and digits, Russian, katakana, simple Chinese and Korean signs, and the signs of search patterns.
    function matrixSigns() {
        var all = ["A083068 1555", "B0008 004051534404 4465674808", "C6150100107185867", "D00406266480800", "E60000868 0454", "F600008 0454", "G61501001071858676434", "H0008 6068 0464",
            "I1050 3038 1858", "J6067581807", "K0008 600468", "L000868", "M0800346068", "N08006860", "O105061675818070110", "P08005061635404", "Q105061675818070110 4668", "R08005061635404 3468",
            "S615010010314546567581807", "T0060 3038", "U000718586760", "V003860", "W0018345860", "X0068 6008", "Y003460 3438", "Z00600868",
            "0105061675818070110 5216", "1123038 1858", "201105061630868", "3006033536467581807", "448400666", "5600003536467581807", "650100107185867655404", "7006028",
            "8105061635414030110 1405071858676554", "964140301105061675818",
            "\u04116000085867655404", "\u0413600008", "\u041408066668 16205056", "\u04163038 0068 6008", "\u041701105061635424 546567581807", "\u041800086068", "\u041902086268 2040",
            "\u041b0817206068", "\u041f08006068", "\u04243038 115162655616050211", "\u042600075750 576768", "\u042700031464 6068", "\u042800086860 3038", "\u042900075750 2027 576768",
            "\u042a0020285867655424", "\u042b00083847453404 6068", "\u042c00085867655404", "\u042d0110506167581807 2464", "\u042e0008 0424 305061675838272130", "\u042f68601001031464 3408",
            "\u30a2016143 333518", "\u30a4503305 3338", "\u30a63032 040262644728", "\u30a81151 3137 0767", "\u30aa0262 404838 4207", "\u30ab02625848 302508", "\u30ad0261 0564 2048",
            "\u30af2004 21615518", "\u30b12004 1262 424528", "\u30b3016168 0767", "\u30b50262 1015 505528", "\u30b71021 0314 084662", "\u30b901514408 4568", "\u30bb036245 20273868",
            "\u30bd0113 605528", "\u30bf2004 21615518 2345", "\u30c15011 0464 313518", "\u30c40113 3143 605528", "\u30c61050 0363 333518", "\u30c82028 2355", "\u30ca0363 303518",
            "\u30cb1151 0767", "\u30cc01514508 1357", "\u30cd3031 025206 3438 4466", "\u30ce604508", "\u30cf2108 4168", "\u30d200071868 0452", "\u30d501615518", "\u30d8052267",
            "\u30db0262 3038 1506 5566", "\u30de016135 2447", "\u30df1051 1354 0768", "\u30e0300767 4568", "\u30e1504508 1256", "\u30e21151 0464 31374868", "\u30e4036245 1038",
            "\u30e6125247 0767", "\u30e8016168 0464 0868", "\u30e91050 03635518", "\u30ea1015 505528", "\u30eb202508 404865", "\u30ec101864", "\u30ed0161680801", "\u30ef0401615528",
            "\u30f30112 084662", "\u30fc0464",
            "\u65e51050581810 1454", "\u67080816105058 1252 1454", "\u59270363 303308 3368", "\u4e2d0262650502 3038", "\u5c7103086863 3038", "\u6c34303827 032307 6244 3368",
            "\u706b303408 3468 0214 6254", "\u4eba303308 3368", "\u67280262 3038 3206 3266", "\u738b0161 0464 0868 3138", "\u75300161680801 3138 0464", "\u65873032 0262 524508 122568",
            "\u59291151 0464 313408 3468",
            "\uac00013107 5058 5464", "\uace0015154 2427 0767", "\ub098010636 5058 5464", "\ub2e431010636 5058 5464", "\ub77c013134040737 5058 5464", "\ub9ac013134040737 5058", "\uc18c3004 3164 3538 0868",
            ".3738", "*3137 1256 5216", "+3137 0464", "?01105061623435 3738", "^033063", "$625111020314546566571706 3038", "(40222648", ")20424628", "[40202848", "]20404828",
            "{50313314353758", "}10313354353718", "|3038", "\\1058", "/5018", "<510457", ">116417", "=0363 0565", "-1454", "_0868", "#2018 5048 0363 0666", "!3035 3738", ":3132 3637", "%6008 1112 5657"];
        var signs = { names: [], lines: {}, words: ("SONIC START PLAYER INSERT COIN GAMEOVER HISCORE LEVEL READY \u0418\u0413PA CTAPT \u041fP\u0418BET KOCMOC \u041fO\u0411E\u0414A \u0417BE\u0417\u0414A \u30bd\u30cb\u30c4\u30af \u30b9\u30bf\u30fc\u30c8 "
            + "\u30d2\u30fc\u30ed\u30fc \u30df\u30e9\u30a4 \u30a2\u30cb\u30e1 \u5927\u738b \u706b\u5c71 \u5929\u6587 \uace0\ub9ac \uc18c\ub9ac \ub098\ub77c ^[A-Z]+$ (.*)? [0-9]{3} \\W+ ^(A|B)*$ <[^>]+> \\S{2} .*? #[0-9A-F]").split(" ") };
        for (var i = 0; i < all.length; i++) {
            var parts = all[i].slice(1).split(" "), lines = [];
            for (var j = 0; j < parts.length; j++) {
                var line = [];
                for (var k = 0; k < parts[j].length; k++)
                    line.push(parseInt(parts[j].charAt(k), 10));
                lines.push(line);
            }
            signs.names.push(all[i].charAt(0));
            signs.lines[all[i].charAt(0)] = lines;
        }
        return signs;
    }
    // The streams, far, nearer and near ones by turns. Each: its place across (0 to 1), the height of a sign, signs a second, signs in all, how clear it is.
    function matrixStreams() {
        var list = [];
        for (var i = 0; i < 34; i++) {
            var far = i % 3;
            list.push([(i + 0.5) / 34, [21, 28, 37][far], [3.4, 4.6, 6][far] + 1.6 * dice(i + 40), Math.round([20, 18, 16][far] - 5 * dice(i + 70)), [0.5, 0.75, 1][far]]);
        }
        return list;
    }
    // Stream i after so many steps on a screen of so many rows: which time it comes down, the row its first sign is in, and its place across.
    function matrixAt(i, one, steps, rows) {
        var span = rows + one[3] + Math.floor(dice(i + 60) * 7), at = steps + Math.floor(dice(i + 20) * span), n = Math.floor(at / span);
        return [n, at - n * span, one[0] + (dice(i * 7 + n % 89) - 0.5) * 0.024];
    }
    // The sign in a row of a stream. Some rows spell a word at first. After a while, turns above 0, it is another sign.
    function matrixSign(signs, seed, row, turns) {
        var block = Math.floor(row / 9), own = seed + block * 3.7;
        if (turns === 0 && dice(own) < 0.75) {
            var word = signs.words[Math.floor(dice(own + 1.3) * signs.words.length)], p = row - block * 9 - Math.floor(dice(own + 2.1) * Math.max(1, 9 - word.length));
            if (p >= 0 && p < word.length)
                return word.charAt(p);
        }
        return signs.names[Math.floor(dice(seed + row * 1.9 + turns * 5.3) * signs.names.length)];
    }
    // One stream on a canvas of its own, 1.2 signs wide and one sign taller than all its signs. s: the height of a sign, clear: how clear it is.
    function matrix(c, signs, one, i, n, head, rows, s, high, clear) {
        var count = one[3], seed = i * 13.7 + (n % 97) * 1.7, pen = Math.max(1, s * 0.075), k = s * 0.092, last = 0, open = false, d, j, m;
        // The streak of light behind the signs.
        var rgb = parseInt(high.substr(1, 2), 16) + "," + parseInt(high.substr(3, 2), 16) + "," + parseInt(high.substr(5, 2), 16) + ",", light = c.createLinearGradient(0, 0, 0, count * s);
        light.addColorStop(0, "rgba(" + rgb + "0)");
        light.addColorStop(1, "rgba(" + rgb + "0.08)");
        c.globalAlpha = clear;
        c.fillStyle = light;
        for (j = 0; j < 3; j++)
            c.fillRect(s * (0.14 + j * 0.13), 0, s * (0.92 - j * 0.26), count * s);
        c.lineCap = "round";
        c.lineJoin = "round";
        function finish() {
            // The first signs glow: the same lines, wide and faint, under the bright ones.
            for (j = open && last > 6 ? 0 : 2; j < 2; j++) {
                c.globalAlpha = clear * [0.14, 0.26][j] * (last === 8 ? 1 : 0.6);
                c.strokeStyle = high;
                c.lineWidth = pen * [6, 3.2][j];
                c.stroke();
            }
            if (open) {
                c.globalAlpha = clear * (last > 6 ? 1 : 0.95 * Math.pow(last / 6, 1.5));
                c.strokeStyle = last === 8 ? blend(high, "#ffffff", 0.88) : last === 7 ? blend(high, "#ffffff", 0.35) : high;
                c.lineWidth = pen * (last === 8 ? 1.25 : 1);
                c.stroke();
            }
            open = false;
        }
        for (d = count - 1; d >= 0; d--) {
            var row = head - d;
            if (row < 0 || row >= rows)
                continue;
            // Signs of the same brightness are drawn in one go.
            var step = d === 0 ? 8 : d < 3 ? 7 : Math.ceil((1 - d / count) * 6);
            if (step !== last) {
                finish();
                c.beginPath();
                last = step;
                open = true;
            }
            var lines = signs.lines[matrixSign(signs, seed, row, Math.floor(d / one[2] * 0.5 + dice(seed + row * 2.3)))] || [], x = s * 0.6 - 3 * k, y = (count - 1 - d) * s + s * 0.13;
            for (j = 0; j < lines.length; j++) {
                c.moveTo(x + lines[j][0] * k, y + lines[j][1] * k);
                for (m = 2; m < lines[j].length; m += 2)
                    c.lineTo(x + lines[j][m] * k, y + lines[j][m + 1] * k);
            }
        }
        finish();
        c.globalAlpha = 1;
    }
    // End of Matrix.
    // Origami: from here to the line "End of Origami" the page and the cabinet's menu have the same code; a test compares them.
    // A crane folded from one sheet of paper, in a square of s by s, flying to the left. pose: 0 is wings up, 1 is wings down. color: its paper.
    // Its folds are flat sides in space. Each point: how far to the front, up, and to the side; the wings turn where they meet the body.
    function crane(c, s, pose, color) {
        // The wings are slower at the top and at the bottom.
        var down = (1 - Math.cos(Math.PI * pose)) / 2, sides = [], up = 1.32 - 1.72 * down, tip = up - 0.36 + 0.5 * down, j, k, m;
        function wing(front, out, way) {
            // Out to 0.42 it turns as one piece, the rest bends after it.
            var near = Math.min(out, 0.42), far = out - near;
            return [front, 0.02 + near * Math.sin(up) + far * Math.sin(tip), way * (0.09 + near * Math.cos(up) + far * Math.cos(tip))];
        }
        for (m = -1; m < 2; m += 2) {
            // The hump, and the two folds under it.
            sides.push([[0, 0.34, 0], [0.21, 0, m * 0.09], [-0.21, 0, m * 0.09]]);
            sides.push([[0.21, 0, m * 0.09], [0, 0, m * 0.1], [-0.02, -0.33, m * 0.13], [0.12, -0.46, 0]]);
            sides.push([[-0.21, 0, m * 0.09], [0, 0, m * 0.1], [-0.02, -0.33, m * 0.13], [-0.24, -0.4, m * 0.04]]);
            // The neck, the head and the tail: folded lengthwise, so each has two sides.
            sides.push([[0.12, -0.46, 0], [0.4, -0.02, 0], [0.76, 0.72, 0], [0.64, 0.64, m * 0.03], [0.17, 0, m * 0.085]]);
            sides.push([[0.76, 0.72, 0], [1.06, 0.44, 0], [0.66, 0.61, m * 0.04]]);
            sides.push([[-0.14, -0.4, 0], [-0.38, -0.02, 0], [-0.86, 0.92, 0], [-0.17, 0.02, m * 0.085]]);
            // A wing has a fold along its middle.
            sides.push([wing(0.21, 0, m), wing(0.27, 0.42, m), wing(0.02, 0.42, m), wing(0, 0, m)]);
            sides.push([wing(-0.21, 0, m), wing(-0.27, 0.42, m), wing(0.02, 0.42, m), wing(0, 0, m)]);
            sides.push([wing(0.27, 0.42, m), wing(-0.04, 1.36, m), wing(0.02, 0.42, m)]);
            sides.push([wing(-0.27, 0.42, m), wing(-0.04, 1.36, m), wing(0.02, 0.42, m)]);
            // The fold stands up a little, so that the light falls on its two sides differently.
            for (j = sides.length - 4; j < sides.length; j++)
                sides[j][2][1] += 0.035;
        }
        // Seen from the front, a little to the side and from above. The nearest sides are drawn last.
        var cy = Math.cos(0.7), sy = Math.sin(0.7), cx = Math.cos(0.36), sx = Math.sin(0.36), seen = [];
        for (j = 0; j < sides.length; j++) {
            var p = [], deep = 0;
            for (k = 0; k < sides[j].length; k++) {
                var q = sides[j][k], z = q[0] * sy + q[2] * cy;
                p.push([q[2] * sy - q[0] * cy, z * sx - q[1] * cx, z * cx + q[1] * sx]);
                deep += p[k][2] / sides[j].length;
            }
            var a = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], b = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
            var n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], size = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) * (n[2] < 0 ? -1 : 1);
            // The light comes from the upper left.
            seen.push([deep, p, (-0.34 * n[0] - 0.6 * n[1] + 0.72 * n[2]) / size]);
        }
        seen.sort(function (a, b) { return a[0] - b[0]; });
        c.save();
        c.translate(s * 0.5, s * 0.615);
        c.scale(s * 0.445, s * 0.445);
        c.lineJoin = "round";
        c.lineWidth = 0.012;
        for (j = 0; j < seen.length; j++) {
            var light = seen[j][2], tone = light > 0.7 ? blend(color, "#ffffff", Math.min(0.42, (light - 0.7) * 1.3)) : blend(color, "#101028", Math.min(0.56, (0.7 - light) * 0.8));
            c.fillStyle = tone;
            c.strokeStyle = blend(tone, "#ffffff", 0.22);
            c.beginPath();
            for (k = 0; k < seen[j][1].length; k++)
                c.lineTo(seen[j][1][k][0], seen[j][1][k][1]);
            c.closePath();
            c.fill();
            c.stroke();
        }
        c.restore();
    }
    // The paper of crane i: the color of the theme for some, bright paper for the others.
    function craneColor(i, high) {
        return [high, "#ef4a32", "#3f97de", "#f4cf35", high, "#dd4aa4", "#8ccb3a", "#f58d33", high, "#8d5bd8", "#f3eee2"][i % 11];
    }
    // Which of its seven pictures it shows: the wings go down and up again. beat: twelve to a stroke.
    function cranePose(beat) {
        var n = Math.floor(beat) % 12;
        return n < 7 ? n : 12 - n;
    }
    // Where it is across the screen: as a toaster, but it sways a little on the air.
    function craneAt(p, n, lane) {
        return toasterAt(p, n, lane) + 0.014 * Math.sin(p * 20 + n);
    }
    // End of Origami.
    // Invaders: from here to the line "End of Invaders" the page and the cabinet's menu have the same code; a test compares them.
    // Four kinds of aliens built of blocks, each in two poses: first its head, the same in both, then its limbs. The left half and the middle; the right is the same.
    function invaderShape(kind, pose) {
        var all = [[[".#....", "..#.##", ".#####", "##.###", "######"], ["#.####", "#..#.#", "..#..."], [".#####", ".#.#.#", "#....."]],
            [["...###", ".#####", "######", "##..##", "######"], ["..##.#", ".#..#.", "#..#.."], [".##..#", "..#..#", ".#...#"]],
            [[".....#", "...###", "..####", ".###..", ".###.#"], [".#####", "#..#.#", "..#..."], ["######", "..#.#.", ".#..#."]],
            [["..#...", "...###", "..##.#", ".#####"], ["#.####", "##.###", "#..#..", "..#..."], ["..####", ".#.###", "##.#..", "#...#."]]];
        var rows = all[kind][0].concat(all[kind][1 + pose]), out = [];
        for (var i = 0; i < rows.length; i++)
            out.push(rows[i] + rows[i].charAt(4) + rows[i].charAt(3) + rows[i].charAt(2) + rows[i].charAt(1) + rows[i].charAt(0));
        return out;
    }
    // One alien, 11 blocks of q wide and 8 high, with a block free around it. side: how far its depth is seen to the right, below 0 to the left.
    function invader(c, q, kind, pose, side, color) {
        var rows = invaderShape(kind, pose), dx = side * q, dy = 0.62 * q, i, j, x, y;
        function full(j, i) {
            return j >= 0 && j < rows.length && i >= 0 && i < 11 && rows[j].charAt(i) === "#";
        }
        function face(ax, ay, bx, by) {
            c.beginPath();
            c.moveTo(ax, ay);
            c.lineTo(bx, by);
            c.lineTo(bx + dx, by + dy);
            c.lineTo(ax + dx, ay + dy);
            c.closePath();
            c.fill();
        }
        // Its depth first: the sides that can be seen, from the front to the back, and the darker ones below.
        for (j = 0; j < rows.length; j++) {
            for (i = 0; i < 11; i++) {
                if (!full(j, i))
                    continue;
                x = (i + 1) * q;
                y = (j + 1) * q;
                c.fillStyle = blend(color, "#000010", 0.5);
                if (side > 0 && !full(j, i + 1))
                    face(x + q, y, x + q, y + q);
                if (side < 0 && !full(j, i - 1))
                    face(x, y, x, y + q);
                c.fillStyle = blend(color, "#000010", 0.68);
                if (!full(j + 1, i))
                    face(x, y + q, x + q, y + q);
            }
        }
        // The front, lighter at the top.
        for (j = 0; j < rows.length; j++) {
            c.fillStyle = blend(color, "#000010", 0.04 + 0.03 * j);
            for (i = 0; i < 11; i++) {
                if (full(j, i))
                    c.fillRect((i + 1) * q, (j + 1) * q, q, q);
            }
        }
    }
    // Where a row of four is after so many ticks. One row moves at a tick, the lowest first: twelve steps to the right, one down, twelve to the left, one down.
    // Gives how far it has gone to the right (0 to 1), how far down it is (0 above the screen, 1 below it) and its pose.
    function invaderAt(row, tick) {
        var n = Math.floor((tick + row) / 4), leg = Math.floor(n / 13), k = (n - leg * 13) / 12;
        return [leg % 2 ? 1 - k : k, (row * 4 + leg) % 16 / 16, n % 2];
    }
    // End of Invaders.
    // Lament: from here to the line "End of Lament" the page and the cabinet's menu have the same code; a test compares them.
    // Metal puzzle boxes. The top and the four sides are pictures, drawn once by lamentFace; a box only turns them, so it costs little.
    // Picture number which, s by s: 0 is the top, sixteen engraved panels around a disc; 1 is a diamond between four quarter circles;
    // 2 is a disc between four cells with a sign in each. The sides are 1 and 2 in turn.
    function lamentFace(c, s, which) {
        var gold = c.createLinearGradient(0, 0, 100, 100), dark = "#120d0a", i, j, k, p;
        // Brushed gold: nearly one color, a little lighter in one corner, without bands of light.
        gold.addColorStop(0, "#e6bd4b");
        gold.addColorStop(0.5, "#deb03c");
        gold.addColorStop(1, "#d3a333");
        function disc(x, y, r, color) {
            c.beginPath();
            c.arc(x, y, r, 0, 2 * Math.PI, false);
            c.fillStyle = color;
            c.fill();
        }
        function path(points, shut) {
            c.beginPath();
            for (var n = 0; n < points.length; n++)
                c.lineTo(points[n][0], points[n][1]);
            if (shut)
                c.closePath();
        }
        function shape(points, color) {
            path(points, true);
            c.fillStyle = color;
            c.fill();
        }
        function line(points, color, width, shut) {
            path(points, shut);
            c.strokeStyle = color;
            c.lineWidth = width;
            c.stroke();
        }
        // A row of dark beads along a line, one every gap.
        function beads(points, gap, size) {
            var left = gap / 2;
            for (var n = 1; n < points.length; n++) {
                var a = points[n - 1], b = points[n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.sqrt(dx * dx + dy * dy);
                for (; left < l; left += gap) {
                    var x = a[0] + dx * left / l, y = a[1] + dy * left / l, h = size / 2 / l;
                    line([[x - dx * h, y - dy * h], [x + dx * h, y + dy * h]], dark, size * 0.8, false);
                }
                left -= l;
            }
        }
        // A metal band with beads in it.
        function band(points) {
            line(points, gold, 2.7, false);
            beads(points, 2.1, 1.05);
        }
        // Marks cut into the metal, like letters nobody can read. spots: x, y, x, y...
        function cuts(spots, seed, size) {
            for (var n = 0; n < spots.length; n += 2) {
                var a = 6.283 * dice(seed + n), l = size * (0.7 + 0.5 * dice(seed + n + 1)), x = Math.cos(a) * l, y = Math.sin(a) * l, bend = dice(seed + n + 40) < 0.5 ? -0.7 : 0.7;
                line([[spots[n] - x, spots[n + 1] - y], [spots[n] + x * 0.4, spots[n + 1] + y * 0.4], [spots[n] + x * 0.5 - y * bend, spots[n + 1] + y * 0.5 + x * bend]], dark, 0.75 + 0.5 * dice(seed + n + 80), false);
            }
        }
        // Part of a circle as points, from angle a to angle b.
        function bow(x, y, r, a, b) {
            var out = [];
            for (var n = 0; n <= 10; n++)
                out.push([x + r * Math.cos(a + (b - a) * n / 10), y + r * Math.sin(a + (b - a) * n / 10)]);
            return out;
        }
        // A stroke of the brush through these points, thick in the middle or where wide says so, on a dark edge.
        function brush(points, wide) {
            var fine = [], n, m;
            for (n = 0; n < points.length - 1; n++) {
                var a = points[Math.max(0, n - 1)], b = points[n], d = points[n + 1], e = points[Math.min(points.length - 1, n + 2)];
                for (m = 0; m < 8; m++) {
                    var t = m / 8, q = [0, 1].map(function (o) {
                        return 0.5 * (2 * b[o] + (d[o] - a[o]) * t + (2 * a[o] - 5 * b[o] + 4 * d[o] - e[o]) * t * t + (3 * b[o] - a[o] - 3 * d[o] + e[o]) * t * t * t);
                    });
                    fine.push([q[0], q[1], wide[n] + (wide[n + 1] - wide[n]) * t]);
                }
            }
            for (m = 0; m < 2; m++) {
                var left = [], right = [];
                for (n = 1; n < fine.length; n++) {
                    var x = fine[n][0] - fine[n - 1][0], y = fine[n][1] - fine[n - 1][1], l = Math.sqrt(x * x + y * y) || 1, w = fine[n][2] / 2 + (m ? 0 : 1.1);
                    left.push([fine[n][0] - y / l * w, fine[n][1] + x / l * w]);
                    right.push([fine[n][0] + y / l * w, fine[n][1] - x / l * w]);
                }
                right.reverse();
                shape(left.concat(right), m ? gold : dark);
            }
        }
        function rim(seed) {
            c.strokeStyle = gold;
            c.lineWidth = 6;
            c.strokeRect(4, 4, 92, 92);
            for (var n = 0; n < 15; n++) {
                for (var m = 0; m < 4; m++) {
                    var a = 8 + n * 6 + 2 * dice(seed + n * 4 + m), b = 2.6 + 2.6 * dice(seed + n * 4 + m + 70), h = 1.7, z = 1.9 * (dice(seed + n + m * 9) - 0.5);
                    p = [[a - h, b + z], [a - 0.3, b - 0.7], [a + h, b - z], [a + 0.4, b + 0.7]];
                    shape(p.map(function (v) { return m === 0 ? v : m === 1 ? [v[0], 100 - v[1]] : m === 2 ? [v[1], v[0]] : [100 - v[1], v[0]]; }), dark);
                }
            }
            for (n = 0; n < 4; n++)
                disc(n % 2 ? 95.8 : 4.2, n > 1 ? 95.8 : 4.2, 3.2, gold);
            c.strokeStyle = dark;
            c.lineWidth = 1;
            c.strokeRect(0.5, 0.5, 99, 99);
        }
        c.save();
        c.scale(s / 100, s / 100);
        c.lineJoin = "round";
        c.fillStyle = dark;
        c.fillRect(0, 0, 100, 100);
        if (which === 0) {
            // Each panel ends where the box can come apart. A place in it: v from the disc outward, w from one edge to the other.
            for (i = 0; i < 16; i++) {
                var mid = (i + 0.5) * Math.PI / 8;
                var at = function (v, w) {
                    var a = mid + w * 0.158, r = 28.5 + v * (48 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) - 28.5);
                    return [50 + r * Math.cos(a), 50 + r * Math.sin(a)];
                };
                // The line down its middle, for its rim.
                var edge = [at(0.05, -0.86), at(0.05, 0.86), at(0.95, 0.9), at(0.95, -0.9), at(0.05, -0.86)];
                line(edge, gold, 2.5, true);
                beads(edge, 2, 0.95);
                var kind = i % 4, to = function (v) { return at(v[0], v[1]); };
                if (kind === 0) {
                    // A flame.
                    shape([[0.12, -0.7], [0.12, 0.7], [0.4, 0.62], [0.36, 0.34], [0.62, 0.42], [0.54, 0.06], [0.8, 0.12], [0.68, -0.22], [0.9, -0.36], [0.78, -0.72]].map(to), gold);
                    line([[0.2, 0.3], [0.38, 0.05], [0.34, -0.2], [0.62, -0.5]].map(to), dark, 0.9, false);
                    line([[0.2, -0.2], [0.4, -0.55]].map(to), dark, 0.9, false);
                } else if (kind === 1) {
                    // Clouds and grapes.
                    for (j = 0; j < 9; j++) {
                        p = at(0.2 + 0.085 * j, (j % 3 - 1) * 0.5 + 0.1);
                        disc(p[0], p[1], 2.5, gold);
                    }
                    for (j = 0; j < 9; j++) {
                        p = at(0.2 + 0.085 * j, (j % 3 - 1) * 0.5 + 0.1);
                        disc(p[0], p[1], j % 2 ? 1.1 : 0.75, dark);
                    }
                } else if (kind === 2) {
                    // A shell with its ribs.
                    shape([[0.14, -0.3], [0.14, 0.4], [0.4, 0.7], [0.62, 0.72], [0.7, 0.4], [0.82, 0.34], [0.8, 0], [0.88, -0.2], [0.72, -0.45], [0.62, -0.74], [0.36, -0.66]].map(to), gold);
                    for (j = 0; j < 4; j++)
                        line([[0.24, -0.15 + j * 0.12], [0.46, -0.45 + j * 0.31], [0.66, -0.42 + j * 0.27]].map(to), dark, 0.95, false);
                } else {
                    // A wing.
                    for (j = 0; j < 5; j++)
                        line([[0.14 + j * 0.13, -0.66], [0.3 + j * 0.13, 0.02], [0.24 + j * 0.15, 0.6 - j * 0.05]].map(to), gold, 1.7, false);
                    line([[0.14, -0.62], [0.72, -0.66]].map(to), gold, 1.8, false);
                }
            }
            disc(50, 50, 23.6, gold);
            // Four rays of marks, smaller toward the middle.
            for (i = 0; i < 4; i++) {
                c.save();
                c.translate(50, 50);
                c.rotate(0.14 + i * Math.PI / 2);
                c.fillStyle = dark;
                for (j = 0; j < 7; j++)
                    c.fillRect(-1.6 + j * 0.2, -22.4 + j * 2, 3.2 - j * 0.4, 1.25);
                shape([[-0.35, -8.4], [0.35, -8.4], [0, -3.5]], dark);
                c.restore();
            }
        } else if (which === 1) {
            for (i = 0; i < 4; i++)
                disc(i % 2 ? 93 : 7, i > 1 ? 93 : 7, 30.4, gold);
            for (i = 0; i < 4; i++)
                disc(i % 2 ? 93 : 7, i > 1 ? 93 : 7, 22.6, dark);
            shape([[50, 6], [94, 50], [50, 94], [6, 50]], gold);
            for (i = 0; i < 4; i++) {
                var sx = i % 2 ? 1 : -1, sy = i > 1 ? 1 : -1, spots = [];
                beads([[50 + sx * 3, 50 + sy * 38.6], [50 + sx * 15, 50 + sy * 26.6]], 1.9, 0.95);
                beads([[50 + sx * 26.6, 50 + sy * 15], [50 + sx * 38.6, 50 + sy * 3]], 1.9, 0.95);
                // The quarter rings between the diamond and the corners.
                for (j = 0; j < 5; j++) {
                    k = 0.1 + j * 0.34;
                    spots.push(50 + sx * (43 - 26.6 * Math.cos(k)), 50 + sy * (43 - 26.6 * Math.sin(k)));
                }
                cuts(spots, 500 + i * 20, 2.3);
            }
            cuts([50, 13, 47, 20, 54, 22, 39, 25, 60, 27, 45, 29, 32, 31, 67, 33, 53, 28, 35, 38, 25, 40, 72, 41, 66, 45, 20, 48, 30, 46, 79, 49, 72, 54, 25, 56, 33, 57, 82, 53, 63, 62, 69, 63, 37, 65, 30, 64, 45, 70, 55, 71, 61, 71, 40, 74, 49, 77, 55, 81, 46, 84, 51, 88], 620, 2.5);
            // The hole, with eight thin rays.
            for (i = 0; i < 8; i++) {
                k = i * Math.PI / 4;
                j = i % 2 ? 16 : 18.5;
                shape([[50 + 9 * Math.sin(k - 0.14), 50 - 9 * Math.cos(k - 0.14)], [50 + j * Math.sin(k), 50 - j * Math.cos(k)], [50 + 9 * Math.sin(k + 0.14), 50 - 9 * Math.cos(k + 0.14)]], dark);
            }
            disc(50, 50, 10, dark);
            rim(700);
        } else {
            // Metal in the corners and in the middle of each edge.
            for (i = 0; i < 4; i++) {
                p = [[50, 5], [95, 50], [50, 95], [5, 50]][i];
                disc(p[0], p[1], 15, gold);
                disc(i % 2 ? 94 : 6, i > 1 ? 94 : 6, 15, gold);
                cuts([p[0], p[1], p[0] + 6, p[1] + 4, p[0] - 6, p[1] + 4, p[0] + 5, p[1] - 6, p[0] - 5, p[1] - 5, p[0], p[1] + 9, p[0] + 9, p[1], p[0] - 9, p[1] - 1, p[0], p[1] - 10], 800 + i * 30, 2.4);
                j = i % 2 ? 90 : 10;
                k = i > 1 ? 90 : 10;
                cuts([j, k, j + 4, k - 3, j - 3, k + 4, j + 3, k + 5, j - 4, k - 4, j + 6, k + 1, j, k - 6], 930 + i * 30, 2.3);
            }
            for (i = 0; i < 4; i++) {
                // A cell and its struts, drawn for the upper left and flipped for the others.
                var flip = function (v) { return [i % 2 ? 100 - v[0] : v[0], i > 1 ? 100 - v[1] : v[1]]; };
                var cell = bow(50, 50, 19, -1.76, -2.95).concat(bow(5, 50, 19, -0.19, -1.24), bow(6, 6, 19, 1.4, 0.17), bow(50, 5, 19, 2.81, 1.76)).map(flip);
                cell.push(cell[0]);
                band([[36.5, 36.5], [28, 28], [28, 11.5]].map(flip));
                band([[28, 28], [11.5, 28]].map(flip));
                if (i % 3 === 0)
                    band([[28, 19], [33, 23.5], [33, 32]].map(flip));
                else
                    band([[19, 28], [23.5, 33], [32, 33]].map(flip));
                band(cell);
            }
            disc(50, 50, 16.6, dark);
            disc(50, 50, 13.8, gold);
            // The four signs.
            brush([[40, 17], [34.5, 21.5], [38, 25], [33, 33], [23.5, 40]], [0.4, 3, 3.4, 2.4, 0.3]);
            brush([[55, 18], [62, 24.5], [72, 22], [84, 27]], [0.4, 2.8, 2.4, 0.4]);
            brush([[69, 12], [68.5, 24], [69, 35], [68, 46]], [2.6, 2.4, 1.8, 0.3]);
            brush([[28.5, 52], [22, 62], [17, 76]], [1, 2.6, 0.4]);
            brush([[28.5, 52], [33, 63], [43.5, 74]], [1, 2.8, 3]);
            brush([[43.5, 74], [34, 74.5], [24, 82]], [2.4, 2.4, 0.3]);
            brush([[64, 58], [75, 61], [81, 70], [76, 77], [70, 77], [69, 82], [74, 84]], [0.4, 2.2, 3.4, 2.8, 2.2, 2.6, 0.6]);
            rim(860);
        }
        c.restore();
    }
    // How far a box is open, t seconds after its start: how high every other part of it has gone up (0 to 1) and how far these are turned (0 to 1).
    // For most of the 160 seconds it is a closed cube. Then the parts go up, turn and come down as a jagged star; later all of it goes back.
    function lamentOpen(t) {
        function part(from, to) {
            var p = Math.max(0, Math.min(1, (t - from) / (to - from)));
            return p * p * (3 - 2 * p);
        }
        t = t - Math.floor(t / 160) * 160;
        return [part(136, 138.6) - part(141, 143) + part(150, 152) - part(154.4, 157), part(138.7, 140.9) - part(152.1, 154.3)];
    }
    // The four boxes: size, where they are at home (0 to 1 across and down). The last one is in front of the games. One opens every 40 seconds.
    function lamentList() {
        return [[300, 0.22, 0.6], [230, 0.72, 0.36], [180, 0.58, 0.8], [120, 0.81, 0.68]];
    }
    // Where box i is after t seconds (0 to 1 across and down), how it is turned, how far it leans to us and to the side, and how far it is open.
    function lamentAt(i, t) {
        var one = lamentList()[i], open = lamentOpen(t + i * 40);
        return [one[1] + 0.13 * Math.sin(t * 0.043 + i * 2.1), one[2] + 0.12 * Math.sin(t * 0.057 + i * 1.3), (i % 2 ? -1 : 1) * t * (0.3 + 0.04 * i) + i, 0.55 + 0.17 * Math.sin(t * 0.13 + i * 1.7), 0.07 * Math.sin(t * 0.17 + i), open[0], open[1]];
    }
    // Draws a box, s wide and 1.64 s high; closed, it is in the lower part. pics: the three pictures, each size by size. at: from lamentAt.
    function lament(c, s, pics, size, at) {
        var u = s / 3.3, sa = Math.sin(at[3]), ca = Math.cos(at[3]), up = at[5] * 2, more = at[6] * Math.PI / 4, i, k;
        // The light on something that faces this way (across, up, to us): below 0 is shade. A wide, weak gleam moves over it as the box turns.
        function shine(x, y, z, w) {
            var light = -0.5 * x + 0.62 * y + 0.6 * z, band = size * (0.5 + 1.5 * x), g;
            c.globalAlpha = Math.max(0, Math.min(0.62, 0.62 - 0.8 * light));
            c.fillStyle = "#050308";
            c.fillRect(w[0], 0, w[1], size);
            g = c.createLinearGradient(band - size, 0, band + size, size * 0.3);
            g.addColorStop(0, "rgba(255, 246, 214, 0)");
            g.addColorStop(0.5, "rgba(255, 246, 214, 0.15)");
            g.addColorStop(1, "rgba(255, 246, 214, 0)");
            c.globalAlpha = Math.max(0, Math.min(1, light * 1.1));
            c.fillStyle = g;
            c.fillRect(w[0], 0, w[1], size);
            c.globalAlpha = 1;
        }
        // What transform(a, b, d, e, x, y) does. Qt 5.15 does that one in the wrong order after a turn, so this is a turn, a scale and a turn.
        function place(a, b, d, e, x, y) {
            var p = (a + e) / 2, q = (a - e) / 2, v = (b + d) / 2, w = (b - d) / 2, big = Math.sqrt(p * p + w * w), small = Math.sqrt(q * q + v * v), one = Math.atan2(v, q), two = Math.atan2(w, p);
            c.translate(x, y);
            c.rotate((two + one) / 2);
            c.scale(big + small, big - small);
            c.rotate((two - one) / 2);
        }
        // A side or a part of it: side 0 to 3, from and to in parts of its width, turned by a, as high as y.
        function wall(side, from, to, a, y) {
            var b = a + side * Math.PI / 2, nx = Math.sin(b), nz = Math.cos(b), w = [from * size, (to - from) * size];
            if (nz <= 0.01)
                return;
            c.save();
            // Its upper left corner, then one step across and one down.
            place(2 * nz * u / size, -2 * nx * sa * u / size, 0, 2 * ca * u / size, (nx - nz) * u, ((nz + nx) * sa - (1 + y) * ca) * u);
            c.drawImage(pics[1 + side % 2], w[0], 0, w[1], size, w[0], 0, w[1], size);
            shine(nx, 0, nz, w);
            c.restore();
        }
        // The point at r and angle b on the ground plan, as high as y.
        function spot(r, b, y) {
            return [r * Math.sin(b) * u, (r * Math.cos(b) * sa - y * ca) * u];
        }
        function flat(points, color) {
            c.fillStyle = color;
            c.beginPath();
            for (var k = 0; k < points.length; k++)
                c.lineTo(points[k][0], points[k][1]);
            c.closePath();
            c.fill();
        }
        // The top, as high as y, turned by a; only what is in the clip.
        function top(a, y) {
            var sn = Math.sin(a), cs = Math.cos(a), f = 2 * u / size;
            place(cs * f, -sn * sa * f, sn * f, cs * sa * f, (-cs - sn) * u, ((sn - cs) * sa - y * ca) * u);
            c.drawImage(pics[0], 0, 0, size, size, 0, 0, size, size);
            shine(0.25 * Math.sin(2 * a), ca, sa, [0, size]);
        }
        function round(y, color) {
            c.beginPath();
            for (var k = 0; k < 24; k++) {
                var p = spot(0.49, k * Math.PI / 12, y);
                c.lineTo(p[0], p[1]);
            }
            c.closePath();
            if (color) {
                c.fillStyle = color;
                c.fill();
            }
        }
        c.save();
        c.translate(s / 2, s * 1.64 - 1.9 * u);
        c.rotate(at[4]);
        if (up < 0.001 && more < 0.001) {
            for (i = 0; i < 4; i++)
                wall(i, 0, 1, at[2], 0);
            top(at[2], 1);
            c.restore();
            return;
        }
        // Open: sixteen parts, the ones farthest from us first. When the moving ones are all the way up, the others are below them.
        var parts = [], lost = up > 1.999;
        for (i = 0; i < 16; i++) {
            var moves = i % 2 === 0, turned = at[2] + (moves ? more : 0), mid = turned + (i + 0.5) * Math.PI / 8;
            parts.push([Math.cos(mid) + (moves && lost ? 10 : 0), i, turned, moves ? up : 0, mid]);
        }
        // The core goes up with the moving parts.
        parts.push([lost ? 10 : 0, -1]);
        parts.sort(function (a, b) { return a[0] - b[0]; });
        if (lost)
            parts.splice(8, 0, [0, -2]);
        for (k = 0; k < parts.length; k++) {
            var one = parts[k], n = one[1], y = one[3];
            if (n === -2) {
                round(1, "#070508");
                continue;
            }
            if (n < 0) {
                flat([spot(0.4, -Math.PI / 2, 1 + up), spot(0.4, Math.PI / 2, 1 + up), spot(0.4, Math.PI / 2, up - 1), spot(0.4, -Math.PI / 2, up - 1)], "#1c1410");
                continue;
            }
            var b0 = one[2] + n * Math.PI / 8, b1 = b0 + Math.PI / 8;
            // How far out its two edges are: 1 in the middle of a side, more between, the most in a corner.
            var r0 = [1, 1.08239, 1.41421, 1.08239][n % 4], r1 = [1.08239, 1.41421, 1.08239, 1][n % 4];
            // Its two cut sides: dark wood, lighter when it faces the light.
            if (Math.sin(b0) > 0.01)
                flat([spot(0.49, b0, 1 + y), spot(r0, b0, 1 + y), spot(r0, b0, y - 1), spot(0.49, b0, y - 1)], blend("#1a120e", "#5a4030", Math.max(0, 0.5 + 0.5 * Math.cos(b0))));
            if (Math.sin(b1) < -0.01)
                flat([spot(0.49, b1, 1 + y), spot(r1, b1, 1 + y), spot(r1, b1, y - 1), spot(0.49, b1, y - 1)], blend("#1a120e", "#5a4030", Math.max(0, 0.5 - 0.5 * Math.cos(b1))));
            // Which side it has a part of, and which part.
            var side = Math.floor((n + 2) / 4) % 4, piece = (n + 2) % 4, edge = [0, 0.29289, 0.5, 0.70711, 1];
            wall(side, edge[piece], edge[piece + 1], one[2], y);
            c.save();
            c.beginPath();
            var ends = [spot(0.47, b0, 1 + y), spot(r0, b0, 1 + y), spot(r1, b1, 1 + y), spot(0.47, b1, 1 + y)];
            for (i = 0; i < 4; i++)
                c.lineTo(ends[i][0], ends[i][1]);
            c.closePath();
            c.clip();
            top(one[2], 1 + y);
            c.restore();
        }
        c.save();
        round(1 + up, "");
        c.clip();
        top(at[2] + more, 1 + up);
        c.restore();
        c.restore();
    }
    // End of Lament.
    // The tile of the highlighted game holds the one set of pieces. They are moved about 30 times a second, not with every picture,
    // so that a border costs the cabinet as little as possible.
    property Item borderTile: null
    Item {
        id: ring
        property bool on: root.motion && root.border !== "" && root.borderTile !== null && root.borderTile.item !== null
        property var game: root.borderTile ? root.borderTile.item : null
        property real time: 0
        property double last: 0
        property string tone: String(root.lookHigh)
        function draw() {
            var list = root.borderParts(root.border, time, width / root.u, height / root.u, tone), u = root.u;
            for (var i = 0; i < pieces.count; i++) {
                var bit = pieces.itemAt(i), p = list[i];
                // Not made yet: the next drawing has it.
                if (!bit)
                    continue;
                bit.visible = p !== undefined;
                if (!p)
                    continue;
                bit.width = p[2] * u;
                bit.height = p[3] * u;
                bit.x = (p[0] - p[2] / 2) * u;
                bit.y = (p[1] - p[3] / 2) * u;
                bit.rotation = p[4];
                bit.opacity = p[6];
                bit.radius = p[7] * u;
                bit.color = p[8] ? "transparent" : p[5];
                bit.border.width = p[8] * u;
                bit.border.color = p[5];
            }
        }
        onGameChanged: time = 0
        parent: root.borderTile || root
        anchors.fill: parent
        visible: on
        Repeater {
            id: pieces
            // As many as the effect has once it is complete.
            model: ring.on ? root.borderParts(root.border, 100, ring.width / root.u, ring.height / root.u, ring.tone).length : 0
            Rectangle { visible: false; antialiasing: true; border.width: 0 }
        }
        Timer {
            interval: 33
            repeat: true
            triggeredOnStart: true
            running: ring.on && !root.away && !root.still
            onRunningChanged: ring.last = Date.now()
            onTriggered: {
                var now = Date.now();
                ring.time += Math.max(0, Math.min(0.1, (now - ring.last) / 1000));
                ring.last = now;
                ring.draw();
            }
        }
    }

    Grid {
        id: tiles
        opacity: root.showing ? 0 : 1
        x: root.leftEdge
        y: (root.band ? 107 : 88) * root.u
        width: root.areaWidth
        height: root.height - root.barHeight - 74 * root.u - y
        columns: root.cols
        transform: Translate { id: slide }

        Repeater {
            model: root.covers ? 0 : root.perPage
            Item {
                id: place
                property int number: root.page * root.perPage + index
                property var item: number < root.gameCount ? root.collection.games.get(number) : null
                property bool chosen: number === root.gameIndex
                onChosenChanged: if (chosen) root.borderTile = place
                Component.onCompleted: if (chosen) root.borderTile = place
                // 1 for the highlighted game, 0 for the others.
                property real near: chosen ? 1 : 0
                Behavior on near { enabled: root.motion; NumberAnimation { duration: 150; easing.type: Easing.OutQuad } }
                opacity: root.dimOthers ? 0.5 + 0.5 * near : 1
                scale: chosen ? 1 + 0.4 * root.zoom : 1
                z: chosen ? 1 : 0
                width: tiles.width / root.cols
                height: tiles.height * root.cols / root.perPage

                Rectangle {
                    anchors.fill: parent
                    anchors.margins: -3 * root.u
                    visible: root.motion && place.chosen && place.item !== null
                    radius: 22 * root.u
                    color: "transparent"
                    opacity: 0.35 + 0.25 * root.bob
                    border.color: root.lookHigh
                    border.width: 7 * root.u
                }
                Rectangle {
                    anchors.fill: parent
                    anchors.margins: (9 - 5 * place.near) * root.u
                    visible: place.item !== null
                    radius: 16 * root.u
                    color: root.lookMain
                    opacity: place.chosen ? 0.95 : 0.72
                    border.color: place.chosen ? root.lookHigh : "#55ffffff"
                    border.width: (place.chosen ? 6 : 1.5) * root.u
                }
                Image {
                    id: logo
                    anchors.centerIn: parent
                    anchors.verticalCenterOffset: place.chosen && root.bounce ? root.bob * 5 * root.u : 0
                    width: parent.width * (0.76 + 0.08 * place.near)
                    height: parent.height * (0.68 + 0.08 * place.near)
                    source: place.item ? place.item.assets.logo : ""
                    sourceSize.width: 512
                    fillMode: Image.PreserveAspectFit
                    asynchronous: true
                }
                Text {
                    anchors.fill: logo
                    visible: place.item !== null && (logo.source == "" || logo.status === Image.Error)
                    text: place.item ? place.item.title : ""
                    color: root.lookMainInk
                    font.pixelSize: 34 * root.tileU
                    font.bold: true
                    wrapMode: Text.WordWrap
                    horizontalAlignment: Text.AlignHCenter
                    verticalAlignment: Text.AlignVCenter
                    fontSizeMode: Text.Fit
                    minimumPixelSize: 14 * root.u
                }
                // The star is drawn, as the cabinet's letters may not have one.
                Loader {
                    anchors { top: parent.top; right: parent.right; margins: 16 * root.u }
                    active: root.starred(place.item)
                    sourceComponent: Component {
                        Canvas {
                            property color tone: root.lookHigh
                            width: 34 * root.tileU
                            height: width
                            onToneChanged: requestPaint()
                            onPaint: {
                                var c = getContext("2d");
                                var r = width / 2;
                                c.reset();
                                c.beginPath();
                                for (var i = 0; i < 10; i++) {
                                    var far = i % 2 ? r * 0.42 : r * 0.9;
                                    c.lineTo(r + far * Math.sin(i * Math.PI / 5), r - far * Math.cos(i * Math.PI / 5));
                                }
                                c.closePath();
                                c.lineWidth = r * 0.2;
                                c.strokeStyle = "#000000";
                                c.stroke();
                                c.fillStyle = tone;
                                c.fill();
                            }
                        }
                    }
                }
            }
        }
    }

    // Fireworks: a spark goes up, then sixteen streaks fly apart, fall a little and fade. In front of the games.
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && root.floating === "fireworks" ? 4 : 0
        Item {
            id: rocket
            property real run: 0
            property real burst: Math.max(0, (run - 0.3) / 0.7)
            property real rise: Math.min(1, run / 0.3)
            property color tone: root.lookHigh
            property real size: 150
            property real fromX: 0.5
            property real fromY: 0.3
            function aim() {
                run = 0;
                fromX = 0.1 + 0.8 * Math.random();
                fromY = 0.14 + 0.46 * Math.random();
                size = 130 + 110 * Math.random();
                tone = [root.lookHigh, "#ff5a7a", "#5fe0ff", "#8dff6a", "#ffffff"][Math.floor(Math.random() * 5)];
            }
            Component.onCompleted: aim()
            x: root.width * fromX
            y: (root.height - root.barHeight) * (1 - (1 - fromY) * (1 - (1 - rise) * (1 - rise)))
            visible: run > 0
            Rectangle { visible: rocket.burst === 0; width: 4 * root.u; height: 22 * root.u; color: rocket.tone }
            Repeater {
                model: 16
                Item {
                    visible: rocket.burst > 0
                    y: rocket.burst * rocket.burst * 70 * root.u
                    rotation: index * 22.5
                    opacity: Math.min(1, 1.6 * (1 - rocket.burst))
                    Rectangle {
                        x: rocket.size * root.u * (1 - Math.pow(1 - rocket.burst, 3)) * (index % 2 ? 1 : 0.6)
                        y: -height / 2
                        width: (8 + 34 * (1 - rocket.burst)) * root.u
                        height: 6 * root.u
                        radius: height / 2
                        color: rocket.tone
                        antialiasing: true
                    }
                }
            }
            SequentialAnimation {
                running: !root.away
                paused: root.resting
                loops: Animation.Infinite
                PauseAnimation { duration: index * 700 }
                NumberAnimation { target: rocket; property: "run"; from: 0; to: 1; duration: 2800 + index * 300 }
                ScriptAction { script: rocket.aim() }
            }
        }
    }

    // ESCHER: the small solids in front of the games.
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && root.floating === "escher" ? [12, 13, 14] : []
        delegate: polyhedron
    }
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && root.floating === "lament" ? [3] : []
        delegate: puzzle
    }

    // Flying toasters: the small ones in front of the games.
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && (root.floating === "toaster" || root.floating === "origami") ? [true, true, true] : []
        delegate: flyer
    }

    // Speed: the streaks in front of the games.
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && root.floating === "speed" ? [true, true, true] : []
        delegate: streak
    }

    // Gem: sparkles in random places, in front of the games. Made to cost as little as possible: no picture, three small stars, and one timer
    // that moves them in steps, about 14 times a second. With the moving background off nothing else keeps moving,
    // so the screen is drawn at each step only, not 60 times a second, and not at all while no star is lit.
    Repeater {
        id: gems
        parent: root.covers ? shelf : root
        model: root.motion && root.floating === "gem" ? 3 : 0
        Item {
            id: gem
            property color tone: "#ffffff"
            // The step it is at. Below 0 it waits.
            property int step: -2 - index * 5
            visible: step >= 0
            width: 110 * root.u
            transformOrigin: Item.TopLeft
            function next() {
                step += 1;
                if (step === 0) {
                    x = root.width * (0.04 + 0.92 * Math.random());
                    y = (root.height - root.barHeight) * (0.05 + 0.9 * Math.random());
                    width = (60 + 90 * Math.random()) * root.u;
                    rotation = Math.random() * 40 - 30;
                    tone = Math.random() < 0.6 ? "#ffffff" : root.lookHigh;
                } else if (step === 11) {
                    step = -1 - Math.floor(Math.random() * 14);
                    return;
                }
                if (step >= 0) {
                    scale = [0.12, 0.34, 0.66, 0.96, 1.08, 1, 0.86, 0.68, 0.48, 0.28, 0.12][step];
                    rotation += 7;
                }
            }
            // Four thin rays that fade to their ends, a longer pair and a shorter one between them, and a bright middle.
            Repeater {
                model: 4
                Rectangle {
                    property bool small: index > 1
                    width: gem.width * (small ? 0.045 : 0.06)
                    height: gem.width * (small ? 0.42 : 1)
                    x: -width / 2
                    y: -height / 2
                    rotation: (index % 2) * 90 + (small ? 45 : 0)
                    gradient: Gradient {
                        GradientStop { position: 0; color: Qt.rgba(gem.tone.r, gem.tone.g, gem.tone.b, 0) }
                        GradientStop { position: 0.5; color: "#ffffff" }
                        GradientStop { position: 1; color: Qt.rgba(gem.tone.r, gem.tone.g, gem.tone.b, 0) }
                    }
                }
            }
            Rectangle { width: gem.width * 0.3; height: width; x: -width / 2; y: x; radius: width / 2; color: Qt.rgba(gem.tone.r, gem.tone.g, gem.tone.b, 0.22) }
            Rectangle { width: gem.width * 0.13; height: width; x: -width / 2; y: x; radius: width / 2; color: "#ffffff" }
        }
    }
    Timer {
        interval: 70
        repeat: true
        running: gems.count > 0 && !root.away && !root.resting
        onTriggered: {
            for (var i = 0; i < gems.count; i++)
                gems.itemAt(i).next();
        }
    }

    // Two D12 wander over the menu in front of the games, which can be seen through them. They are drawn 25 times a second, to cost less.
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && root.floating === "d12" ? 1 : 0
        Item {
            id: dice12
            property var shape: root.d12Shape()
            property real time: 0
            Repeater {
                model: 2
                Canvas {
                    property var at: root.d12At(index, dice12.time, root.width / root.u, (root.height - root.barHeight) / root.u)
                    property real time: dice12.time + index * 10
                    width: Math.round(root.d12Size(index) * root.u)
                    height: width
                    x: at[0] * root.u
                    y: at[1] * root.u
                    onTimeChanged: requestPaint()
                    onPaint: {
                        var c = getContext("2d");
                        c.reset();
                        root.d12(c, width, time, dice12.shape, "" + root.lookMain, "" + root.lookHigh);
                    }
                }
            }
            Timer {
                interval: 40
                repeat: true
                running: !root.away && !root.resting
                onTriggered: dice12.time += 0.04
            }
        }
    }

    // Lightning: now and then a bolt strikes from above, flickers once and fades, with a soft light from the top.
    Repeater {
        parent: root.covers ? shelf : root
        model: root.motion && root.floating === "lightning" ? 1 : 0
        Item {
            id: storm
            property real power: 0
            property int strikes: 0
            // The pieces of the bolt, [from x, from y, length, angle, width]: a crooked line with two branches.
            property var parts: []
            width: root.width
            height: root.height - root.barHeight
            visible: power > 0
            function piece(x, y, nx, ny, thick) {
                return [x, y, Math.sqrt((nx - x) * (nx - x) + (ny - y) * (ny - y)), Math.atan2(ny - y, nx - x) * 180 / Math.PI, thick];
            }
            function strike() {
                var list = [], at = [], step = height / root.u * (0.5 + 0.4 * Math.random()) / 14;
                var x = width / root.u * (0.1 + 0.8 * Math.random()), y = 0;
                for (var i = 0; i < 14; i++) {
                    var nx = x + (Math.random() - 0.5) * 95, ny = y + step;
                    list.push(piece(x, y, nx, ny, 9 - i * 0.4));
                    x = nx;
                    y = ny;
                    at.push([x, y]);
                }
                for (var b = 0; b < 2; b++) {
                    var side = Math.random() < 0.5 ? -1 : 1, from = at[3 + b * 4 + Math.floor(Math.random() * 3)];
                    x = from[0];
                    y = from[1];
                    for (var k = 0; k < 5; k++) {
                        var bx = x + side * (12 + 45 * Math.random()), by = y + step * (0.35 + 0.6 * Math.random());
                        list.push(piece(x, y, bx, by, 4.5 - k * 0.6));
                        x = bx;
                        y = by;
                    }
                }
                parts = list;
                strikes++;
                flicker.restart();
            }
            // How many of these steps until the next strike. It waits with everything else and then goes on where it was.
            property int calm: 0
            SequentialAnimation {
                running: !root.away
                paused: root.resting
                loops: Animation.Infinite
                PauseAnimation { duration: 700 }
                ScriptAction { script: if (--storm.calm < 0) { storm.calm = 1 + Math.floor(6 * Math.random()); storm.strike(); } }
            }
            SequentialAnimation {
                id: flicker
                NumberAnimation { target: storm; property: "power"; from: 0; to: 1; duration: 40 }
                NumberAnimation { target: storm; property: "power"; to: 0.3; duration: 90 }
                NumberAnimation { target: storm; property: "power"; to: 1; duration: 40 }
                NumberAnimation { target: storm; property: "power"; to: 0; duration: 450 }
            }
            Rectangle {
                width: parent.width
                height: parent.height * 0.8
                opacity: storm.power
                gradient: Gradient {
                    GradientStop { position: 0; color: "#42ffffff" }
                    GradientStop { position: 1; color: "#00ffffff" }
                }
            }
            // First the glow, then the bolt itself.
            Repeater {
                model: 48
                Rectangle {
                    property bool glow: index < 24
                    property var part: storm.parts.length === 24 ? storm.parts[index % 24] : [0, 0, 0, 0, 0]
                    height: part[4] * (glow ? 4 : 1) * root.u
                    width: part[2] * root.u + height
                    x: part[0] * root.u - height / 2
                    y: part[1] * root.u - height / 2
                    radius: height / 2
                    transform: Rotation { origin.x: height / 2; origin.y: height / 2; angle: part[3] }
                    color: glow ? root.lookHigh : "#ffffff"
                    opacity: storm.power * (glow ? 0.3 : 1)
                    antialiasing: true
                }
            }
        }
    }

    // The side panel: the highlighted game's picture, or its logo, and what is known about it.
    Item {
        id: side
        visible: root.lookSide && !root.showing
        x: root.width * 0.028
        y: tiles.y + 9 * root.u
        width: root.leftEdge - x - 9 * root.u
        height: tiles.height - 18 * root.u

        Rectangle { anchors.fill: parent; radius: 16 * root.u; color: root.lookMain; opacity: 0.86; border.color: root.lookHigh; border.width: 3 * root.u }
        Item {
            id: sideRoom
            anchors.fill: parent
            anchors.margins: 20 * root.u
            visible: root.game !== null

            Image {
                id: sidePicture
                width: parent.width
                height: source == "" ? 0 : side.height * 0.36
                source: !root.lookSide || !root.game ? "" : root.game.assets.boxFront ? root.game.assets.boxFront : root.game.assets.logo
                sourceSize.width: 480
                fillMode: Image.PreserveAspectFit
                asynchronous: true
            }
            Text {
                id: sideTitle
                anchors { top: sidePicture.bottom; topMargin: sidePicture.height > 0 ? 14 * root.u : 0; left: parent.left; right: parent.right }
                text: root.game ? root.game.title : ""
                color: root.lookHigh
                style: Text.Outline
                styleColor: "#000000"
                font.pixelSize: 28 * root.u
                font.bold: true
                wrapMode: Text.WordWrap
                maximumLineCount: 2
                elide: Text.ElideRight
                horizontalAlignment: Text.AlignHCenter
            }
            Text {
                id: sideAbout
                anchors { top: sideTitle.bottom; topMargin: text === "" ? 0 : 8 * root.u; left: parent.left; right: parent.right }
                height: text === "" ? 0 : implicitHeight
                text: root.info[0] || root.about(root.game)
                color: root.lookMainInk
                font.pixelSize: 18 * root.u
                font.bold: true
                elide: Text.ElideRight
                horizontalAlignment: Text.AlignHCenter
            }
            Text {
                id: sideFacts
                anchors { top: sideAbout.bottom; topMargin: text === "" ? 0 : 6 * root.u; left: parent.left; right: parent.right }
                height: text === "" ? 0 : 22 * root.u
                text: root.facts(root.game)
                color: root.lookHigh
                font.pixelSize: 18 * root.u
                font.bold: true
                elide: Text.ElideRight
                horizontalAlignment: Text.AlignHCenter
            }
            Text {
                anchors { top: sideFacts.bottom; topMargin: 16 * root.u; left: parent.left; right: parent.right; bottom: sidePlayed.top }
                text: root.info[1] || (root.game ? root.game.description : "")
                textFormat: Text.PlainText
                color: root.lookMainInk
                font.pixelSize: 19 * root.u
                font.bold: true
                wrapMode: Text.WordWrap
                elide: Text.ElideRight
            }
            Text {
                id: sidePlayed
                property int times: root.gameStats.length < 1 && root.game && root.game.playCount > 0 ? root.game.playCount : 0
                anchors { bottom: parent.bottom; left: parent.left; right: parent.right }
                height: times > 0 ? implicitHeight + 6 * root.u : 0
                visible: times > 0
                text: times === 1 ? "PLAYED ONCE" : "PLAYED " + times + " TIMES"
                color: root.lookHigh
                style: Text.Outline
                styleColor: "#000000"
                font.pixelSize: 17 * root.u
                font.bold: true
                horizontalAlignment: Text.AlignHCenter
                verticalAlignment: Text.AlignBottom
            }
        }
    }

    // Game stats: a small panel in the free place below the side panel. The signs and values stand as far from each other as there is room.
    Item {
        id: statsPanel
        visible: side.visible && root.gameStats.length > 0 && root.game !== null
        x: side.x
        width: side.width
        height: 62 * root.u
        y: bar.y - 7 * root.u - height
        Rectangle { anchors.fill: parent; radius: 14 * root.u; color: root.lookMain; opacity: 0.86; border.color: root.lookHigh; border.width: 2 * root.u }
        Text {
            visible: root.statsOf === null
            anchors.centerIn: parent
            text: "NOT PLAYED YET"
            color: root.lookHigh
            font.pixelSize: 16 * root.u
            font.bold: true
            font.letterSpacing: 0.6 * root.u
        }
        Row {
            id: statsRow
            visible: root.statsOf !== null
            // Shared out again at every change of a cell: Pegasus loads the menu bit by bit, and the cells come after the row.
            property real room: 0
            anchors.fill: parent
            onWidthChanged: share()
            function share() {
                var all = 0;
                for (var i = 0; i < statCells.count; i++)
                    all += statCells.itemAt(i) ? statCells.itemAt(i).wide : 0;
                room = (width - all) / Math.max(1, statCells.count);
            }
            Repeater {
                id: statCells
                model: root.gameStats
                onItemAdded: statsRow.share()
                Item {
                    property real wide: Math.max(statTop.width, statLow.width)
                    onWideChanged: statsRow.share()
                    width: wide + statsRow.room
                    height: statsRow.height
                    Rectangle { visible: index > 0; width: 1.5 * root.u; height: parent.height * 0.56; anchors.verticalCenter: parent.verticalCenter; color: root.lookHigh; opacity: 0.45 }
                    Row {
                        id: statTop
                        anchors { horizontalCenter: parent.horizontalCenter; top: parent.top; topMargin: 8 * root.u }
                        spacing: 6 * root.u
                        Canvas {
                            property string tone: "" + root.lookHigh
                            width: 22 * root.u
                            height: width
                            anchors.verticalCenter: parent.verticalCenter
                            onToneChanged: requestPaint()
                            onPaint: {
                                var c = getContext("2d");
                                c.clearRect(0, 0, width, height);
                                root.statSign(c, width, modelData, tone);
                            }
                        }
                        Text { text: root.statsOf ? root.statText(modelData, root.statsOf) : ""; color: root.lookMainInk; font.pixelSize: 21 * root.u; font.bold: true }
                    }
                    Text { id: statLow; anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 8 * root.u } text: root.statName(modelData); color: root.lookHigh; font.pixelSize: 13 * root.u; font.bold: true; font.letterSpacing: 0.6 * root.u }
                }
            }
        }
    }

    Text {
        id: title
        visible: !root.showing && !root.covers
        onTextChanged: if (root.motion) titleFade.restart()
        anchors { left: tiles.left; leftMargin: 9 * root.u; right: counter.left; rightMargin: 20 * root.u; verticalCenter: counter.verticalCenter }
        text: root.game ? root.game.title : ""
        elide: Text.ElideRight
        color: root.lookHigh
        style: Text.Outline
        styleColor: "#000000"
        font.pixelSize: 30 * root.u
        font.bold: true
    }
    Text {
        id: counter
        visible: !root.showing && !root.covers
        anchors { right: parent.right; rightMargin: 45 * root.u; verticalCenter: bar.top; verticalCenterOffset: -38 * root.u }
        text: root.gameCount > 0 ? "GAME " + (root.gameIndex + 1) + " / " + root.gameCount + (root.pageCount > 1 ? "   PAGE " + (root.page + 1) + " / " + root.pageCount : "") : "NO GAMES HERE YET"
        color: "#ffffff"
        style: Text.Outline
        styleColor: "#000000"
        font.pixelSize: 26 * root.u
        font.bold: true
    }

    Rectangle {
        id: bar
        visible: !root.covers
        opacity: root.showing ? 0 : 1
        anchors { left: parent.left; right: parent.right; bottom: parent.bottom }
        height: root.barHeight
        color: root.lookBar
        Rectangle { width: parent.width; height: 5 * root.u; color: root.lookHigh }

        Row {
            anchors { horizontalCenter: parent.horizontalCenter; verticalCenter: parent.verticalCenter; verticalCenterOffset: -14 * root.u }
            spacing: 12 * root.u
            Repeater {
                // The last three are for Favorites. The list stays the same, so that the buttons are drawn once and not at each step to another game.
                model: [["red", ""], ["", "PLAY"], ["", ""], ["blue", ""], ["white", "1P"], ["", "CHANGE SYSTEM"], ["", ""], ["orange", ""], ["", "STAR"]]
                Item {
                    property bool round: modelData[0] !== ""
                    visible: index < 6 || root.starring && !root.kiosk && !!root.game
                    width: round ? 50 * root.u : words.implicitWidth + 10 * root.u
                    height: 50 * root.u
                    Canvas {
                        anchors.fill: parent
                        visible: parent.round
                        onPaint: {
                            var c = getContext("2d");
                            c.clearRect(0, 0, width, height);
                            if (parent.round)
                                root.arcadeButton(c, 0, 0, width, modelData[0]);
                        }
                    }
                    Text {
                        id: words
                        anchors.centerIn: parent
                        text: modelData[1] !== "STAR" ? modelData[1] : root.game && root.starred(root.game) ? "REMOVE FROM FAVORITES" : "ADD TO FAVORITES"
                        color: parent.round ? "#111111" : root.lookBarInk
                        font.pixelSize: (parent.round ? 17 : 24) * root.u
                        font.bold: true
                    }
                }
            }
        }
        Text {
            anchors { horizontalCenter: parent.horizontalCenter; verticalCenter: parent.verticalCenter; verticalCenterOffset: 30 * root.u }
            text: "IN A GAME: HOLD 1P FOR THE MENU"
            color: root.lookBarInk
            font.pixelSize: 17 * root.u
            font.bold: true
        }
    }

    // Cover flow: the other layout. The covers stand in one row on a glossy floor, the chosen one larger in the middle. It is only loaded when the
    // look asks for it, so the grid has nothing of it, and the grid's parts are not there while it shows. The manager's preview has the same numbers.
    Loader {
        id: flowRow
        anchors.fill: parent
        active: root.covers
        sourceComponent: Component {
            Item {
                id: flow
                property real u: root.u
                property real wide: root.width / u
                property var menu: root.collection
                property int count: root.gameCount
                property int pick: root.gameIndex
                // With few games the row has two ends: the same cover would be there twice.
                property bool around: count >= 11
                // On a shelf there are as many as the widest screen takes, and only the covers near the middle are read.
                property string sides: root.flowSides
                property int slots: sides === "spines" ? 33 : sides === "turned" ? 11 : 9
                // The shape of every cover that was seen, by its file, and of the last one: a spine at the side is as high as its box will be.
                property var shapes: ({})
                property real usual: 0.75
                // Where the row is, where it goes, and how fast. Beyond the last game it counts on.
                property real at: 0
                property int goal: 0
                property real speed: 0
                property bool moving: false
                property real tick: 0
                property real lastTick: 0
                property string shownMenu: ""
                property int fresh: 0
                property real stand: 1
                // How far from the middle the row is filled. A shelf of spines takes too long for one picture, so it begins with nine games.
                property int reach: 99
                Timer { interval: 16; repeat: true; running: flow.reach < 17; onTriggered: { flow.reach++; flow.put(); } }
                property Item middle: null
                property bool lively: root.motion && !root.away && !root.still
                property color tone: root.bandRow(menu)[1]
                property color line: root.flowGlow && !root.chosen.theme ? tone : root.lookHigh
                property color light: line
                property var told: null
                Behavior on light { ColorAnimation { duration: 300 } }

                function mod(a, n) {
                    return ((a % n) + n) % n;
                }
                function mix(a, b, k, clear) {
                    return Qt.rgba(a.r + (b - a.r) * k, a.g + (b - a.g) * k, a.b + (b - a.b) * k, clear);
                }
                // The color, lighter until it can be read on dark.
                function bright(c) {
                    function part(v) {
                        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
                    }
                    for (var k = 0; k < 1; k += 0.06) {
                        var m = mix(c, 1, k, 1);
                        if (0.2126 * part(m.r) + 0.7152 * part(m.g) + 0.0722 * part(m.b) > 0.3)
                            return m;
                    }
                    return "#ffffff";
                }

                // Another menu: its covers are there at once, and come up together.
                function snap() {
                    var name = menu ? menu.shortName : "";
                    at = goal = pick;
                    speed = 0;
                    moving = false;
                    fresh++;
                    reach = sides === "spines" ? 4 : 99;
                    told = root.game;
                    put();
                    if (name !== shownMenu)
                        rise.restart();
                    shownMenu = name;
                }
                // To the chosen game, the short way.
                function follow() {
                    if (!root.begun || count < 1 || menu === null || menu.shortName !== shownMenu) {
                        Qt.callLater(flow.snap);
                        return;
                    }
                    var way = pick - mod(goal, count);
                    if (!around)
                        way = pick - goal;
                    else if (way > count / 2)
                        way -= count;
                    else if (way < -count / 2)
                        way += count;
                    goal += way;
                    if (Math.abs(goal - at) > 12)
                        at = goal - (goal > at ? 12 : -12);
                    tellRest.restart();
                    if (!moving) {
                        lastTick = tick;
                        moving = true;
                    }
                }
                // Once for all that changes with it: a row of spines takes the cabinet a while.
                onMenuChanged: Qt.callLater(flow.snap)
                onCountChanged: Qt.callLater(flow.snap)
                onPickChanged: follow()
                // The red button while the row still moves: it is for the cover that stands in the middle, not for one on its way there.
                function settle() {
                    var number = Math.round(at);
                    if (!moving || number === goal || count < 1 || !around && (number < 0 || number >= count))
                        return;
                    goal = number;
                    root.gameIndex = mod(number, count);
                    root.remember();
                }
                onWideChanged: put()
                Component.onCompleted: snap()
                // The text below is set once the joystick rests.
                Timer { id: tellRest; interval: 120; onTriggered: flow.told = root.game }

                // A spring without overshoot: quick to start, soft to stop.
                NumberAnimation { target: flow; property: "tick"; from: 0; to: 1; duration: 1000; loops: Animation.Infinite; running: flow.moving }
                onTickChanged: {
                    if (!moving)
                        return;
                    var step = Math.min(0.05, mod(tick - lastTick, 1)) / 5, v = speed, p = at;
                    lastTick = tick;
                    for (var i = 0; i < 5; i++) {
                        v += (169 * (goal - p) - 26 * v) * step;
                        p += v * step;
                    }
                    if (Math.abs(goal - p) < 0.0005 && Math.abs(v) < 0.005) {
                        p = goal;
                        v = 0;
                        moving = false;
                    }
                    speed = v;
                    at = p;
                    put();
                }

                // How much room a box takes that is turned by a: its front and its spine, seen from 1024 away as Qt does it.
                function frontRoom(w, a) {
                    return w * Math.cos(a) / (1 + w * Math.sin(a) / 1024);
                }
                function spineRoom(d, a) {
                    return d * Math.sin(a) / (1 + d * Math.cos(a) / 1024);
                }
                function soft(v) {
                    return v * v * (3 - 2 * v);
                }

                // Puts every cover in its place, one beside the other, each as wide as it is just now. A lying cover stands on its end at the sides, as on a
                // shelf, and turns flat on its way to the middle. With its spine it is a box: a lying one is straight first and then turns flat. A place that leaves at one end comes back at the other, so each step reads one cover.
                function put() {
                    var half = (slots - 1) / 2, first = Math.round(at) - half, boxes = sides !== "covers", row = [], i, s;
                    for (i = 0; i < slots; i++) {
                        s = spots.itemAt(i);
                        if (!s)
                            continue;
                        var number = first + mod(i - first, slots), there = count > 0 && (around || number >= 0 && number < count) && Math.abs(number - at) <= reach;
                        if (there ? s.number !== number || s.fresh !== fresh : reach > 16 && s.game !== null) {
                            s.number = number;
                            s.fresh = fresh;
                            s.game = there ? menu.games.get(mod(number, count)) : null;
                        }
                        s.visible = there;
                        s.close = !boxes || sides === "turned" || Math.abs(number - at) < (s.close ? 9 : 6);
                        if (there)
                            row[number - first] = s;
                    }
                    var x = 0, before = null, mid = 0, low = Math.floor(at), best = null;
                    for (i = 0; i < slots; i++) {
                        s = row[i];
                        if (!s)
                            continue;
                        var k = 1 - Math.min(1, Math.abs(first + i - at)), a = s.ratio, w, h, turn = 0, room, tall, angle = 0, bw, bh, d = 0, near = 0;
                        if (a <= 1) {
                            // On a shelf all boxes are of one height.
                            var z = sides === "spines" ? 297.5 / Math.min(500, 375 / a) * (1 - k) + k : 0.595 + 0.405 * k;
                            w = Math.min(375, 500 * a) * z;
                            h = w / a;
                            room = w;
                            tall = h;
                        } else {
                            var big = Math.min(560, 500 * a), end = 297.5;
                            w = end + (big - end) * k;
                            h = w / a;
                            turn = -90 * (1 - soft(boxes ? Math.max(0, k * 2 - 1) : k));
                            var t = -turn * Math.PI / 180;
                            room = boxes ? w * Math.cos(t) + h * Math.sin(t) : end / a + (big - end / a) * k;
                            tall = w * Math.sin(t) + h * Math.cos(t);
                        }
                        bw = w;
                        bh = h;
                        if (boxes && (a <= 1 || k <= 0.5)) {
                            var from = sides === "spines" ? 90 : 52;
                            angle = a > 1 ? from * (1 - soft(k * 2)) : from + ((sides === "spines" ? 0 : 18) - from) * soft(k);
                            if (a > 1) {
                                bw = h;
                                bh = w;
                            }
                            d = bh * Math.min(0.17, Math.max(0.09, s.thick));
                            var back = spineRoom(d, angle * Math.PI / 180);
                            room = frontRoom(bw, angle * Math.PI / 180) + back;
                            near = back - room / 2;
                            tall = bh;
                        }
                        if (before)
                            x += before.room / 2 + room / 2 + (sides === "spines" ? 2.5 + 17 * (before.k + k) : sides === "turned" ? 9 + 13 * (before.k + k) : 12 + 8 * (before.k + k));
                        s.angle = angle;
                        s.bw = bw;
                        s.bh = bh;
                        s.d = d;
                        s.near = d > 0 ? near : -bw / 2;
                        s.cw = w;
                        s.ch = h;
                        s.k = k;
                        s.w = w * u;
                        s.h = h * u;
                        s.turn = turn;
                        s.tall = tall * u;
                        s.room = room;
                        s.place = x;
                        if (first + i === low)
                            mid = x;
                        else if (first + i === low + 1 && before)
                            mid += (x - before.place) * (at - low);
                        if (!best || k > best.k)
                            best = s;
                        before = s;
                    }
                    for (i = 0; i < slots; i++) {
                        s = row[i];
                        if (s) {
                            s.x = (wide / 2 + s.place - mid) * u;
                            s.y = (580 + 74 * s.k) * u;
                        }
                    }
                    middle = best;
                }

                SequentialAnimation {
                    id: rise
                    PropertyAction { target: flow; property: "stand"; value: 0 }
                    PauseAnimation { duration: 90 }
                    NumberAnimation { target: flow; property: "stand"; to: 1; duration: 260; easing.type: Easing.OutCubic }
                }

                // The card of a game without a cover: its logo, or else its title, below a strip with the system's name.
                Component {
                    id: goldStar
                    Canvas {
                        width: 66
                        height: 66
                        antialiasing: true
                        onPaint: {
                            var c = getContext("2d");
                            c.reset();
                            c.beginPath();
                            for (var i = 0; i < 10; i++) {
                                var far = i % 2 ? 13.9 : 29.7;
                                c.lineTo(33 + far * Math.sin(i * Math.PI / 5), 33 - far * Math.cos(i * Math.PI / 5));
                            }
                            c.closePath();
                            c.lineWidth = 6.6;
                            c.strokeStyle = "#000000";
                            c.stroke();
                            c.fillStyle = "#ffcf33";
                            c.fill();
                        }
                    }
                }
                Component {
                    id: logoCard
                    // A Loader gives its item its own size, so the card of 480 by 640 is inside of that one.
                    Item {
                        id: card
                        property var game: parent ? parent.game : null
                        Item {
                            width: 480
                            height: 640
                            transformOrigin: Item.TopLeft
                            scale: card.width / 480
                            Rectangle {
                                anchors.fill: parent
                                radius: 12
                                gradient: Gradient {
                                    GradientStop { position: 0; color: Qt.rgba(flow.tone.r * 0.45 + 0.022, flow.tone.g * 0.45 + 0.026, flow.tone.b * 0.45 + 0.052, 1) }
                                    GradientStop { position: 1; color: "#07080f" }
                                }
                            }
                            Rectangle { width: 480; height: 40; radius: 12; color: flow.tone }
                            Rectangle { y: 14; width: 480; height: 50; color: flow.tone }
                            Rectangle { y: 64; width: 480; height: 3; color: "#d9ffffff" }
                            Repeater { model: 3; Rectangle { x: 408 + index * 24; y: 7; width: 13; height: 50; rotation: 17; antialiasing: true; color: "#d9ffffff" } }
                            Text {
                                x: 20
                                y: 10
                                width: 360
                                height: 50
                                text: root.bandRow(flow.menu)[0]
                                color: "#ffffff"
                                font { family: "Roboto"; pixelSize: 31; weight: Font.Black }
                                fontSizeMode: Text.HorizontalFit
                                minimumPixelSize: 14
                                elide: Text.ElideRight
                                verticalAlignment: Text.AlignVCenter
                            }
                            Image {
                                id: cardLogo
                                x: 30
                                y: 150
                                width: 420
                                height: 400
                                source: card.game ? card.game.assets.logo || "" : ""
                                sourceSize.width: 512
                                fillMode: Image.PreserveAspectFit
                                asynchronous: true
                            }
                            Text {
                                x: 35
                                y: 120
                                width: 410
                                height: 460
                                visible: cardLogo.source == "" || cardLogo.status === Image.Error
                                text: card.game ? card.game.title : ""
                                color: "#ffffff"
                                font { family: "Roboto"; pixelSize: 62; weight: Font.Black }
                                wrapMode: Text.WordWrap
                                horizontalAlignment: Text.AlignHCenter
                                verticalAlignment: Text.AlignVCenter
                                fontSizeMode: Text.Fit
                                minimumPixelSize: 20
                            }
                            Rectangle { anchors.fill: parent; radius: 12; color: "transparent"; border { width: 5; color: "#8cffffff" } }
                        }
                    }
                }

                Item {
                    y: 60 * (1 - flow.stand) * flow.u
                    width: parent.width
                    height: parent.height
                    opacity: flow.stand
                    Repeater {
                        id: spots
                        model: flow.slots
                        onItemAdded: flow.put()
                        // A place in the row: the point on the floor below the middle of its cover. Everything here is set by put().
                        Item {
                            id: spot
                            property int number: -1000
                            property int fresh: -1
                            property var game: null
                            property string art: game ? game.assets.poster || "" : ""
                            property bool close: true
                            property string poster: close ? art : ""
                            property string spine: game && flow.sides !== "covers" ? game.assets.boxSpine || "" : ""
                            property real k: 0
                            property real w: 0
                            property real h: 0
                            property real turn: 0
                            property real tall: 0
                            property real room: 0
                            property real place: 0
                            // The box, in the same units as in put(): how far it is turned, its front, how thick it is, where its near edge is, and its cover.
                            property real angle: 0
                            property real bw: 0
                            property real bh: 0
                            property real d: 0
                            property real near: 0
                            property real cw: 0
                            property real ch: 0
                            property real thick: 0.12
                            property Item front: null
                            property bool ready: poster !== "" && front !== null && front.status === Image.Ready
                            property bool bare: game !== null && close && (art === "" || front !== null && front.status === Image.Error)
                            property real ratio: ready && front.implicitHeight > 0 ? front.implicitWidth / front.implicitHeight : flow.sides === "covers" || art === "" ? 0.75 : flow.shapes[art] || flow.usual
                            // A box waits for the end of the step: put() also says which covers are read, and their shape comes back here.
                            onRatioChanged: flow.sides === "covers" ? flow.put() : Qt.callLater(flow.put)
                            onThickChanged: Qt.callLater(flow.put)
                            onReadyChanged: {
                                if (!ready || flow.sides === "covers")
                                    return;
                                flow.shapes[art] = ratio;
                                flow.usual = ratio > 1 ? 0.75 : ratio;
                            }
                            z: k
                            scale: 1 + 0.7 * root.zoom * k
                            // First its mirror image on the floor, then the cover itself. Both use the same picture.
                            Repeater {
                                model: 2
                                Item {
                                    property bool up: index === 1
                                    y: up ? -spot.tall / 2 : spot.tall / 2 + 3 * flow.u
                                    opacity: up ? 1 : 0.36
                                    transform: Scale { yScale: index === 1 ? 1 : -1 }
                                    // The box: its front goes back to the right of the near edge, its spine to the left of it.
                                    Item {
                                        scale: flow.u
                                        transformOrigin: Item.TopLeft
                                        Item {
                                            x: spot.near
                                            y: -height / 2
                                            width: spot.bw
                                            height: spot.bh
                                            visible: spot.angle < 89.5
                                            transform: Rotation { origin.y: spot.bh / 2; axis { x: 0; y: 1; z: 0 } angle: spot.angle }
                                            Item {
                                                property var game: spot.game
                                                anchors.centerIn: parent
                                                width: spot.cw
                                                height: spot.ch
                                                rotation: spot.turn
                                                Rectangle { anchors.fill: parent; visible: !spot.ready && !spot.bare; color: "#141824"; border { width: 2; color: "#40ffffff" } }
                                                Image {
                                                    id: picture
                                                    anchors.fill: parent
                                                    source: spot.poster
                                                    sourceSize.height: 500
                                                    asynchronous: true
                                                    antialiasing: true
                                                    Component.onCompleted: if (index === 1) spot.front = picture
                                                }
                                                Loader { property var game: spot.game; width: parent.width; height: parent.height; active: spot.bare; sourceComponent: logoCard }
                                                Rectangle { anchors.fill: parent; visible: index === 1 && spot.k < 1 && spot.d === 0; antialiasing: true; color: "#000000"; opacity: 0.3 * (1 - spot.k) }
                                                // The star of a favorite, at the bottom left of the cover and in its mirror image: on one that turns flat it goes along the edge, and it stays upright. Drawn once for each place: gold is seen on every cover.
                                                Loader {
                                                    property real size: 42 + 24 * spot.k
                                                    property real edge: 8 + 6 * spot.k
                                                    active: root.starring
                                                    opacity: root.starred(spot.game) ? 1 : 0
                                                    x: edge + size / 2 - width / 2
                                                    y: spot.ch - edge - size / 2 - height / 2 + spot.turn / 90 * (spot.ch - 2 * edge - size)
                                                    scale: size / 66
                                                    rotation: -spot.turn
                                                    sourceComponent: goldStar
                                                }
                                            }
                                        }
                                        Loader {
                                            active: flow.sides !== "covers"
                                            visible: spot.d > 0 && spot.angle > 0.5
                                            x: spot.near - spot.d
                                            y: -spot.bh / 2
                                            width: spot.d
                                            height: spot.bh
                                            transform: Rotation { origin { x: spot.d; y: spot.bh / 2 } axis { x: 0; y: 1; z: 0 } angle: spot.angle - 90 }
                                            sourceComponent: Component {
                                                Item {
                                                    // A game whose spine is missing: the color of its system and its title.
                                                    Rectangle {
                                                        anchors.fill: parent
                                                        visible: spot.spine === "" || back.status !== Image.Ready
                                                        antialiasing: true
                                                        color: Qt.darker(flow.tone, 1.5)
                                                        Text {
                                                            anchors.centerIn: parent
                                                            width: parent.height - 24
                                                            rotation: 90
                                                            text: spot.game ? spot.game.title : ""
                                                            color: "#ffffff"
                                                            font { family: "Roboto"; pixelSize: Math.max(8, Math.round(spot.d * 0.55)); weight: Font.Black }
                                                            fontSizeMode: Text.HorizontalFit
                                                            minimumPixelSize: 7
                                                            elide: Text.ElideRight
                                                            horizontalAlignment: Text.AlignHCenter
                                                        }
                                                    }
                                                    Image {
                                                        id: back
                                                        anchors.fill: parent
                                                        source: spot.spine
                                                        asynchronous: true
                                                        antialiasing: true
                                                        onStatusChanged: if (index === 1) spot.thick = status === Image.Ready && implicitHeight > 0 ? implicitWidth / implicitHeight : 0.12
                                                    }
                                                    Rectangle { anchors.fill: parent; antialiasing: true; color: "#000000"; opacity: 0.2 * Math.cos(spot.angle * Math.PI / 180) }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                    // Now and then a gleam runs over the chosen cover.
                    Item {
                        id: gleam
                        property real run: 1
                        visible: run < 1 && !flow.moving && flow.middle !== null && root.zoom === 0
                        x: flow.middle ? flow.middle.x + (flow.middle.d > 0 ? flow.middle.near * flow.u : -width / 2) : 0
                        y: flow.middle ? flow.middle.y - height : 0
                        z: 2
                        width: flow.middle ? flow.middle.d > 0 ? (flow.middle.room / 2 - flow.middle.near) * flow.u : flow.middle.w : 0
                        height: flow.middle ? flow.middle.tall : 0
                        clip: true
                        Rectangle {
                            width: 90 * flow.u
                            height: parent.height * 1.6
                            y: -parent.height * 0.3
                            x: -160 * flow.u + gleam.run * (parent.width + 230 * flow.u)
                            rotation: 16
                            gradient: Gradient {
                                orientation: Gradient.Horizontal
                                GradientStop { position: 0; color: "#00ffffff" }
                                GradientStop { position: 0.5; color: "#4cffffff" }
                                GradientStop { position: 1; color: "#00ffffff" }
                            }
                        }
                        SequentialAnimation {
                            running: root.motion && !root.away
                            paused: running && !flow.lively
                            loops: Animation.Infinite
                            PauseAnimation { duration: 3900 }
                            NumberAnimation { target: gleam; property: "run"; from: 0; to: 1; duration: 1100 }
                        }
                    }
                    // Game stats: a quiet line above the chosen cover, gone while the row moves.
                    Row {
                        id: flowStats
                        property real clear: flow.middle ? Math.max(0, flow.middle.k - 0.85) / 0.15 : 0
                        visible: root.gameStats.length > 0 && root.game !== null && clear > 0
                        opacity: 0.82 * clear * (1 - root.zoom)
                        z: 2
                        x: flow.middle ? flow.middle.x - width / 2 : 0
                        y: flow.middle ? flow.middle.y - flow.middle.tall - 32 * flow.u : 0
                        height: 24 * flow.u
                        spacing: 26 * flow.u
                        Text {
                            visible: root.statsOf === null
                            anchors.verticalCenter: parent.verticalCenter
                            text: "not played yet"
                            color: "#ffffff"
                            style: Text.Outline
                            styleColor: "#60000000"
                            font { family: "Roboto"; pixelSize: 20 * flow.u; weight: Font.Medium }
                        }
                        Repeater {
                            model: root.gameStats
                            Row {
                                visible: root.statsOf !== null
                                anchors.verticalCenter: parent ? parent.verticalCenter : undefined
                                spacing: 7 * flow.u
                                Canvas {
                                    width: 19 * flow.u
                                    height: width
                                    anchors.verticalCenter: parent.verticalCenter
                                    onPaint: {
                                        var c = getContext("2d");
                                        c.clearRect(0, 0, width, height);
                                        root.statSign(c, width, modelData, "#ffffff");
                                    }
                                }
                                Text {
                                    text: root.statsOf ? root.statText(modelData, root.statsOf) + (modelData !== "plays" ? "" : root.statsOf[0] === 1 ? " play" : " plays") : ""
                                    color: "#ffffff"
                                    style: Text.Outline
                                    styleColor: "#60000000"
                                    font { family: "Roboto"; pixelSize: 20 * flow.u; weight: Font.Medium }
                                }
                            }
                        }
                    }
                }

                // The systems: the open one in the middle, its neighbors beside it with an arrow.
                Rectangle {
                    width: parent.width
                    height: 112 * flow.u
                    gradient: Gradient {
                        GradientStop { position: 0; color: "#b2000000" }
                        GradientStop { position: 1; color: "#00000000" }
                    }
                }
                // As in the band: the logo, or its sign with the name beside it, or the name alone; then the icon.
                Item {
                    id: heading
                    property var row: root.bandRow(flow.menu)
                    property bool pictured: row[3] !== ""
                    property real room: flow.width * 0.48
                    property real gap: row[6] ? 0 : 20 * flow.u
                    property real iconWide: headIcon.status === Image.Ready ? headIcon.paintedWidth + gap : 0
                    property real signWide: pictured && headLogo.status !== Image.Error ? headLogo.paintedWidth : 0
                    property real nameFrom: signWide > 0 ? signWide + 18 * flow.u : 0
                    property real nameWide: headName.visible ? nameFrom - signWide + headName.contentWidth : 0
                    x: (flow.width - signWide - nameWide - iconWide) / 2
                    y: 17 * flow.u
                    width: room
                    height: 66 * flow.u
                    opacity: 1 - root.zoom
                    Image {
                        id: headLogo
                        width: heading.row[4] ? 66 * flow.u : heading.room - heading.iconWide
                        height: 66 * flow.u
                        source: heading.row[3]
                        horizontalAlignment: Image.AlignLeft
                        fillMode: Image.PreserveAspectFit
                        mipmap: true
                    }
                    Image {
                        id: headIcon
                        x: heading.signWide + heading.nameWide + heading.gap
                        anchors.verticalCenter: parent.verticalCenter
                        width: 84 * flow.u
                        height: 62 * flow.u
                        source: heading.row[5]
                        horizontalAlignment: Image.AlignLeft
                        fillMode: Image.PreserveAspectFit
                        mipmap: true
                    }
                    Text {
                        id: headName
                        x: heading.nameFrom
                        width: heading.room - heading.iconWide - x
                        height: parent.height
                        visible: !heading.row[6] && (!heading.pictured || heading.row[4] || headLogo.status === Image.Error)
                        text: heading.row[0]
                        textFormat: Text.PlainText
                        color: root.bandInk
                        font { family: root.bandFamily; pixelSize: 52 * flow.u; weight: root.bandOwnFont ? Font.Normal : root.bandFont === "plain" ? Font.Black : Font.Bold }
                        verticalAlignment: Text.AlignVCenter
                        fontSizeMode: Text.HorizontalFit
                        minimumPixelSize: 20 * flow.u
                        elide: Text.ElideRight
                    }
                }
                // The logos and icons of the two neighbors are read before they are needed.
                Repeater {
                    model: root.systemCount > 1 ? 4 : 0
                    Image { visible: false; asynchronous: true; mipmap: true; source: root.bandRow(root.systems[(root.systemIndex + (index < 2 ? 1 : -1) + root.systemCount) % root.systemCount])[index % 2 ? 5 : 3] }
                }
                Repeater {
                    model: 2
                    Item {
                        property int way: index ? 1 : -1
                        visible: root.systemCount > (index ? 1 : 2)
                        opacity: 1 - root.zoom
                        x: flow.width / 2 + way * flow.width * 0.33
                        y: 50 * flow.u
                        Text {
                            id: beside
                            x: -width / 2
                            y: -height / 2
                            width: Math.min(implicitWidth, flow.width * 0.17)
                            elide: Text.ElideRight
                            opacity: 0.7
                            text: root.systemCount > 0 ? root.bandRow(root.systems[(root.systemIndex + parent.way + root.systemCount) % root.systemCount])[0] : ""
                            textFormat: Text.PlainText
                            color: root.bandInk
                            font { family: root.bandFamily; pixelSize: 27 * flow.u; weight: root.bandOwnFont ? Font.Normal : root.bandFont === "plain" ? Font.Black : Font.Bold }
                        }
                        Repeater {
                            model: 2
                            Rectangle {
                                width: 17 * flow.u
                                height: 5 * flow.u
                                radius: height / 2
                                antialiasing: true
                                color: root.bandInk
                                x: beside.parent.way * (beside.width / 2 + 26 * flow.u) - width / 2
                                y: (index ? 4.4 : -6.4) * flow.u - height / 2
                                rotation: (index ? -45 : 45) * beside.parent.way
                            }
                        }
                    }
                }

                // The game: its name, where it stands in the list, and what is known about it.
                Rectangle {
                    y: 756 * flow.u
                    width: parent.width
                    height: 196 * flow.u
                    color: "#101218"
                    Rectangle { width: parent.width; height: 4 * flow.u; color: flow.light }
                    Text {
                        anchors.centerIn: parent
                        visible: root.game === null
                        text: "NO GAMES HERE YET"
                        color: "#ffffff"
                        font { family: "Roboto"; pixelSize: 40 * flow.u; bold: true }
                    }
                    Text {
                        x: 48 * flow.u
                        y: 47 * flow.u - height / 2
                        width: parent.width - 330 * flow.u
                        elide: Text.ElideRight
                        text: root.game ? root.game.title : ""
                        color: "#ffffff"
                        font { family: "Roboto"; pixelSize: 48 * flow.u; bold: true }
                    }
                    Text {
                        anchors { right: parent.right; rightMargin: 48 * flow.u }
                        y: 47 * flow.u - height / 2
                        text: root.game ? (root.gameIndex + 1) + " of " + root.gameCount : ""
                        color: "#ffffff"
                        font { family: "Roboto"; pixelSize: 30 * flow.u; bold: true }
                    }
                    Text {
                        property var info: root.infos[root.infoKey(flow.told)] || ["", ""]
                        x: 48 * flow.u
                        y: 95 * flow.u - height / 2
                        width: parent.width - 96 * flow.u
                        elide: Text.ElideRight
                        visible: root.game !== null
                        opacity: flow.told === root.game ? 1 : 0
                        Behavior on opacity { NumberAnimation { duration: 90 } }
                        text: [info[0] || root.about(flow.told), root.facts(flow.told)].filter(function (t) { return t !== ""; }).join("  \u00b7  ")
                        color: flow.bright(flow.line)
                        font { family: "Roboto"; pixelSize: 25 * flow.u; bold: true }
                    }
                    Text {
                        property var info: root.infos[root.infoKey(flow.told)] || ["", ""]
                        x: 48 * flow.u
                        y: 117 * flow.u
                        width: parent.width - 130 * flow.u
                        visible: root.game !== null
                        opacity: flow.told === root.game ? 1 : 0
                        Behavior on opacity { NumberAnimation { duration: 90 } }
                        text: info[1] || (flow.told ? ("" + (flow.told.description || "")).replace(/\s+/g, " ") : "")
                        color: "#d5d9e4"
                        font { family: "Roboto"; pixelSize: 24 * flow.u }
                        lineHeightMode: Text.FixedHeight
                        lineHeight: 30 * flow.u
                        wrapMode: Text.WordWrap
                        maximumLineCount: 2
                        elide: Text.ElideRight
                        textFormat: Text.PlainText
                    }
                }

                Rectangle {
                    y: 952 * flow.u
                    width: parent.width
                    height: 72 * flow.u
                    color: root.lookBar
                    Row {
                        anchors.centerIn: parent
                        spacing: 12 * flow.u
                        Repeater {
                            // As in the grid: the list stays the same, so that the buttons are drawn once.
                            model: [["red", ""], ["", "PLAY"], ["", ""], ["blue", ""], ["white", "1P"], ["", "CHANGE SYSTEM"], ["", ""], ["orange", ""], ["", "STAR"]]
                            Item {
                                property bool round: modelData[0] !== ""
                                visible: index < 6 || root.starring && !root.kiosk && root.game !== null
                                width: round ? 46 * flow.u : wording.implicitWidth + 10 * flow.u
                                height: 46 * flow.u
                                Canvas {
                                    anchors.fill: parent
                                    visible: parent.round
                                    onPaint: {
                                        var c = getContext("2d");
                                        c.clearRect(0, 0, width, height);
                                        if (parent.round)
                                            root.arcadeButton(c, 0, 0, width, modelData[0]);
                                    }
                                }
                                Text {
                                    id: wording
                                    anchors.centerIn: parent
                                    text: modelData[1] !== "STAR" ? modelData[1] : root.game && root.starred(root.game) ? "REMOVE FROM FAVORITES" : "ADD TO FAVORITES"
                                    color: parent.round ? "#111111" : root.lookBarInk
                                    font { family: "Roboto"; pixelSize: (parent.round ? 16 : 24) * flow.u; bold: true }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    Rectangle { anchors.fill: parent; color: "#ffffff"; visible: opacity > 0; opacity: Math.max(0, root.zoom - 0.6) * 2.1 }

    // CONTROL-CARD

    // Attract mode: when nobody has pressed a button for a while, games of the stick come by one at a time. Between two games only the last
    // line changes, once a second, and the games are never at the same place twice in a row, which is good for the screen.
    property bool attract: false
    property var shown: null
    property string shownMenu: ""
    property bool shownRight: false
    property int shownLast: -1

    function pickShown() {
        var total = 0;
        var menus = [];
        for (var i = 0; i < api.collections.count; i++) {
            var menu = api.collections.get(i);
            if (menu.shortName === "favorites" || menu.shortName.indexOf("menu-") === 0)
                continue;
            menus.push(menu);
            total += menu.games.count;
        }
        if (total < 1)
            return false;
        var n = Math.floor(Math.random() * total);
        if (n === shownLast)
            n = (n + 1) % total;
        shownLast = n;
        for (var k = 0; n >= menus[k].games.count; k++)
            n -= menus[k].games.count;
        shown = menus[k].games.get(n);
        shownMenu = menus[k].name.toUpperCase();
        shownRight = !shownRight;
        return true;
    }

    Timer {
        id: attractTimer
        interval: Math.max(1000, root.attractAfter)
        running: root.attractAfter > 0
        onTriggered: if (!root.away && !root.introShows && !root.settingsOpen && root.pickShown()) root.attract = true
    }

    Loader {
        anchors.fill: parent
        active: root.attract
        sourceComponent: Component {
            Rectangle {
                id: stage
                property string picture: root.shown ? root.shown.assets.screenshot || root.shown.assets.boxFront || "" : ""
                property bool pictured: picture !== ""
                property real side: stage.width * 0.4
                color: root.showing ? "transparent" : Qt.darker(root.lookMain, 2.5)
                opacity: 0
                NumberAnimation on opacity { to: 1; duration: 500 }

                Image {
                    anchors.fill: parent
                    source: root.covers && root.flowLights ? "" : root.lookPicture
                    asynchronous: root.manyLooks
                    visible: !root.showing
                    opacity: 0.45
                    fillMode: Image.PreserveAspectCrop
                    horizontalAlignment: root.lookPictureLeft ? Image.AlignLeft : Image.AlignHCenter
                    verticalAlignment: root.lookPictureLeft ? Image.AlignTop : Image.AlignVCenter
                }
                Item {
                    id: show
                    anchors.fill: parent
                    // Not kept in memory: there can be thousands.
                    Image {
                        x: root.shownRight ? stage.width * 0.54 : stage.width * 0.06
                        y: stage.height * 0.14
                        width: stage.side
                        height: stage.height * 0.58
                        source: stage.picture
                        sourceSize.width: 640
                        fillMode: Image.PreserveAspectFit
                        asynchronous: true
                        cache: false
                    }
                    Item {
                        x: stage.pictured ? stage.width * (root.shownRight ? 0.06 : 0.54) : stage.width * (root.shownRight ? 0.18 : 0.12)
                        width: stage.pictured ? stage.side : stage.width * 0.7
                        height: stage.height
                        Image {
                            id: showLogo
                            y: stage.height * (stage.pictured ? 0.14 : 0.08)
                            width: parent.width
                            height: stage.height * (stage.pictured ? 0.3 : 0.42)
                            source: root.shown ? root.shown.assets.logo : ""
                            sourceSize.width: 512
                            fillMode: Image.PreserveAspectFit
                            asynchronous: true
                            cache: false
                        }
                        Text {
                            anchors.fill: showLogo
                            visible: showLogo.source == "" || showLogo.status === Image.Error
                            text: root.shown ? root.shown.title : ""
                            color: "#ffffff"
                            style: Text.Outline
                            styleColor: "#000000"
                            font.pixelSize: 58 * root.u
                            font.bold: true
                            wrapMode: Text.WordWrap
                            horizontalAlignment: Text.AlignHCenter
                            verticalAlignment: Text.AlignVCenter
                            fontSizeMode: Text.Fit
                            minimumPixelSize: 20 * root.u
                        }
                        Text {
                            id: showMenu
                            y: stage.height * (stage.pictured ? 0.47 : 0.54)
                            width: parent.width
                            text: root.shownMenu
                            color: root.lookHigh
                            style: Text.Outline
                            styleColor: "#000000"
                            font.pixelSize: 30 * root.u
                            font.bold: true
                            elide: Text.ElideRight
                            horizontalAlignment: Text.AlignHCenter
                        }
                        Text {
                            y: stage.height * (stage.pictured ? 0.52 : 0.59)
                            width: parent.width
                            text: root.shown ? [(root.infos[root.infoKey(root.shown)] || [""])[0] || root.about(root.shown), root.facts(root.shown)].filter(function(t) { return t !== ""; }).join("\n") : ""
                            color: "#ffffff"
                            style: Text.Outline
                            styleColor: "#000000"
                            font.pixelSize: 25 * root.u
                            font.bold: true
                            elide: Text.ElideRight
                            horizontalAlignment: Text.AlignHCenter
                        }
                    }
                }
                Text {
                    id: press
                    anchors.horizontalCenter: parent.horizontalCenter
                    y: stage.height * 0.84
                    text: "PRESS ANY BUTTON"
                    color: root.lookHigh
                    style: Text.Outline
                    styleColor: "#000000"
                    font.pixelSize: 40 * root.u
                    font.bold: true
                }
                Timer { interval: 1000; running: true; repeat: true; onTriggered: press.visible = !press.visible }
                Timer { interval: 8000; running: true; repeat: true; onTriggered: nextShown.restart() }
                SequentialAnimation {
                    id: nextShown
                    NumberAnimation { target: show; property: "opacity"; to: 0; duration: 350 }
                    ScriptAction { script: root.pickShown() }
                    PauseAnimation { duration: 350 }
                    NumberAnimation { target: show; property: "opacity"; to: 1; duration: 350 }
                }
            }
        }
    }

    // Music and sounds, as chosen in the manager; without a choice no music and the kit's own sounds.
    // musicMode: "once" (the first song, as the kit does), "loop", "order", "shuffle", "system" (systemSongs: short name -> song) or "off".
    property int songIndex: 0
    property int songErrors: 0
    // Another app, so a game, is in front or about to be.
    property bool away: false
    property bool songRepeats: musicMode === "loop" || musicMode === "system" || songs.length < 2

    function systemSong() {
        var number = collection ? systemSongs[collection.shortName] : 0;
        return number > 0 && number < songs.length ? number : 0;
    }

    function startMusic() {
        if (musicMode === "off" || songs.length < 1)
            return;
        songIndex = musicMode === "system" ? systemSong() : musicMode === "shuffle" ? Math.floor(Math.random() * songs.length) : 0;
        bgm.play();
    }

    function nextSong() {
        if (away || songRepeats || musicMode === "once" || songErrors >= songs.length)
            return;
        songIndex = musicMode === "shuffle" ? (songIndex + 1 + Math.floor(Math.random() * (songs.length - 1))) % songs.length : (songIndex + 1) % songs.length;
        bgm.play();
    }

    function changeSong() {
        if (away || musicMode !== "system" || systemSong() === songIndex)
            return;
        bgm.stop();
        songIndex = systemSong();
        bgm.play();
    }

    Audio {
        id: bgm
        source: root.songs.length > 0 ? root.songs[root.songIndex] : ""
        volume: root.musicVolume
        loops: root.musicMode !== "once" && root.songRepeats ? Audio.Infinite : 1
        onStatusChanged: {
            if (status === Audio.EndOfMedia) {
                root.songErrors = 0;
                songEnd.restart();
            } else if (status === Audio.InvalidMedia) {
                root.songErrors++;
                songEnd.restart();
            }
        }
    }
    Timer { id: songEnd; interval: 300; onTriggered: root.nextSong() }
    // Going quickly past systems does not start each one's song.
    Timer { id: systemRest; interval: 500; onTriggered: root.changeSong() }

    Audio { id: soundMove; source: root.moveSound; volume: root.soundVolume; function again() { seek(0); play(); } }
    Audio { id: soundPlay; source: root.playSound; volume: root.soundVolume; function again() { seek(0); play(); } }
    Audio { id: soundBack; source: root.backSound; volume: root.soundVolume; function again() { seek(0); play(); } }
    Connections {
        target: Qt.application
        function onStateChanged() {
            if (Qt.application.state !== Qt.ApplicationActive) {
                if (placeRest.running)
                    root.rememberNow();
                startCheck.stop();
                root.away = true;
                bgm.stop();
                root.endIntro();
                backRest.stop();
                root.backAt = 0;
                return;
            }
            if (root.statsReady)
                root.menuBack();
            if (root.away)
                root.goOn();
        }
    }

    // The settings menu. What is chosen in it goes over the look from the manager at once, without loading anything again.
    // chosen: motion, effect, border, music and theme, each only when it was chosen; stamp: the look it was chosen for, so a new look from the manager
    // is shown as it is; count: the later of two wins. It is kept in Pegasus's own folder on the stick, the only place there where Android lets
    // it write, and with Pegasus's settings on the cabinet when that does not work. It is written once, when the menu is closed.
    property var chosen: ({})
    property var wrote: ({})
    property bool settingsOpen: false
    property int settingsRow: 0
    property string chosenBefore: ""
    property int savedCount: 0
    property bool begun: false

    function ownFile(name) {
        var here = "" + Qt.resolvedUrl("."), at = here.lastIndexOf("/pegasus-frontend/themes/");
        return at < 0 ? "" : here.slice(0, at) + "/Android/data/org.pegasus_frontend.android/files/" + name;
    }
    function settingsFile() {
        return ownFile("sra-settings.json");
    }

    // Only what fits this look; anything else, or a damaged file, counts as nothing chosen.
    function readChosen(text) {
        try {
            var all = JSON.parse(text), out = {};
            if (!all || all.stamp !== lookStamp || !(all.count > 0))
                return null;
            if (typeof all.motion === "boolean")
                out.motion = all.motion;
            if (typeof all.music === "boolean")
                out.music = all.music;
            if (effects.some(function (e) { return e[0] === all.effect; }))
                out.effect = all.effect;
            if (borders.some(function (e) { return e[0] === all.border; }))
                out.border = all.border;
            if (themes.some(function (e) { return e[0] === all.theme; }))
                out.theme = all.theme;
            return { count: all.count, chosen: out };
        } catch (e) {
            return null;
        }
    }

    // Reads a small file, or writes it when there is a text, and says what was in it.
    function withFile(url, text, done) {
        try {
            var ask = new XMLHttpRequest();
            ask.onreadystatechange = function () {
                if (ask.readyState === XMLHttpRequest.DONE)
                    done(ask.responseText);
            };
            ask.open(text ? "PUT" : "GET", url);
            ask.send(text || undefined);
        } catch (e) {
            done("");
        }
    }

    function recallSettings() {
        wrote = { motion: motion, floating: floating, border: border, musicMode: musicMode, look: plainLook };
        var kept = readChosen(api.memory.has("sraSettings") ? "" + api.memory.get("sraSettings") : ""), url = settingsFile();
        function take(found) {
            if (found && found.count > savedCount) {
                savedCount = found.count;
                chosen = found.chosen;
                wear();
            }
        }
        take(kept);
        if (url === "") {
            begin();
            return;
        }
        beginAnyway.start();
        withFile(url, "", function (text) {
            // Too late when the player has already opened the settings.
            if (!settingsOpen)
                take(readChosen(text));
            begin();
        });
    }
    Timer { id: beginAnyway; interval: 1500; onTriggered: root.begin() }

    function keepSettings() {
        savedCount++;
        var all = { stamp: lookStamp, count: savedCount }, url = settingsFile();
        for (var k in chosen)
            all[k] = chosen[k];
        var text = JSON.stringify(all);
        function onCabinet() {
            api.memory.set("sraSettings", text);
            savedNote.say("SAVED ON THIS CABINET");
        }
        if (url === "") {
            onCabinet();
            return;
        }
        withFile(url, text, function () {
            withFile(url, "", function (now) {
                if (now === text)
                    savedNote.say(url.indexOf("/emulated/") < 0 ? "SAVED ON THE USB" : "SAVED ON THIS CABINET");
                else
                    onCabinet();
            });
        });
    }

    // Puts on what is chosen, and the manager's look for the rest.
    function wear() {
        var on = chosen.music === undefined ? wrote.musicMode !== "off" : chosen.music, mode = !on ? "off" : wrote.musicMode === "off" ? "loop" : wrote.musicMode;
        motion = chosen.motion === undefined ? wrote.motion : chosen.motion;
        floating = chosen.effect === undefined ? wrote.floating : chosen.effect === "none" ? "" : chosen.effect;
        border = chosen.border === undefined ? wrote.border : chosen.border === "none" ? "" : chosen.border;
        var look = wrote.look;
        for (var i = 0; i < themes.length; i++) {
            if (themes[i][0] === chosen.theme)
                look = themes[i][1];
        }
        plainLook = look;
        dress();
        if (mode !== musicMode) {
            musicMode = mode;
            if (mode === "off")
                bgm.stop();
            else if (begun && !away && !introShows)
                startMusic();
        }
    }

    function choice(key, value) {
        var now = {};
        for (var k in chosen)
            now[k] = chosen[k];
        now[key] = value;
        // An effect or a border is only to be seen with the animations on.
        if ((key === "effect" || key === "border") && value !== "none")
            now.motion = true;
        chosen = now;
        wear();
    }

    function openSettings() {
        settingsRow = 0;
        chosenBefore = JSON.stringify(chosen);
        settingsOpen = true;
        sound(soundMove);
    }
    function closeSettings() {
        if (!settingsOpen)
            return;
        settingsOpen = false;
        if (JSON.stringify(chosen) !== chosenBefore)
            keepSettings();
    }

    // The cover flow has no borders, so it leaves this line out.
    function settingsHidden(row) {
        return covers && row === 2;
    }
    property var settingsRows: ["ANIMATIONS", "EFFECT", "BORDER", "MUSIC", "THEME", "BACK TO THE MANAGER'S LOOK", "CLOSE"]
    function settingsValue(row) {
        if (row === 0)
            return motion ? "ON" : "OFF";
        if (row === 1 || row === 2) {
            var list = row === 1 ? effects : borders, now = (row === 1 ? floating : border) || "none";
            for (var i = 0; i < list.length; i++) {
                if (list[i][0] === now)
                    return list[i][1].toUpperCase();
            }
        }
        if (row === 3)
            return songs.length < 1 ? "NO SONGS" : musicMode === "off" ? "OFF" : "ON";
        if (row === 4)
            return chosen.theme ? chosen.theme.toUpperCase() : "FROM THE MANAGER";
        return "";
    }

    // The next one in a list of [name, ...]; before the first theme stands the manager's own look.
    function stepped(list, now, step, free) {
        var names = free ? [undefined] : [];
        for (var i = 0; i < list.length; i++)
            names.push(list[i][0]);
        return names[(Math.max(0, names.indexOf(now)) + step + names.length) % names.length];
    }

    function changeSetting(step) {
        if (settingsRow === 0)
            choice("motion", !motion);
        else if (settingsRow === 1)
            choice("effect", stepped(effects, floating || "none", step, false));
        else if (settingsRow === 2)
            choice("border", stepped(borders, border || "none", step, false));
        else if (settingsRow === 3 && songs.length > 0)
            choice("music", musicMode === "off");
        else if (settingsRow === 4)
            choice("theme", stepped(themes, chosen.theme, step, true));
        else
            return;
        sound(soundMove);
    }

    // Up and down choose a line, left, right and red change it. Orange, blue, 1P and 2P close the menu. Both players can do it: the joystick of
    // player 2 is 1, 2, 3 and 4, and the red button 7.
    function settingsKey(event) {
        var up = event.key === Qt.Key_Up || event.key === Qt.Key_1, down = event.key === Qt.Key_Down || event.key === Qt.Key_2;
        if (up || down) {
            do
                settingsRow = (settingsRow + (down ? 1 : settingsRows.length - 1)) % settingsRows.length;
            while (settingsHidden(settingsRow));
            sound(soundMove);
        } else if (event.key === Qt.Key_Left || event.key === Qt.Key_3) {
            changeSetting(-1);
        } else if (event.key === Qt.Key_Right || event.key === Qt.Key_4) {
            changeSetting(1);
        } else if (event.isAutoRepeat) {
            return;
        } else if (!api.keys.isAccept(event) && event.key !== Qt.Key_7) {
            sound(soundBack);
            closeSettings();
        } else if (settingsRow === 5) {
            chosen = {};
            wear();
            sound(soundMove);
        } else if (settingsRow === 6) {
            sound(soundBack);
            closeSettings();
        } else {
            changeSetting(1);
        }
    }

    Loader {
        anchors.fill: parent
        active: root.settingsOpen
        sourceComponent: Component {
            Item {
                Rectangle { anchors.fill: parent; color: "#000000"; opacity: 0.35 }
                Rectangle {
                    anchors.centerIn: parent
                    width: 780 * root.u
                    height: list.height + 150 * root.u
                    radius: 18 * root.u
                    color: Qt.darker(root.lookMain, 1.7)
                    border { width: 4 * root.u; color: root.lookHigh }
                    Text {
                        anchors { horizontalCenter: parent.horizontalCenter; top: parent.top; topMargin: 20 * root.u }
                        text: "SETTINGS"
                        color: root.lookHigh
                        font.pixelSize: 34 * root.u
                        font.bold: true
                    }
                    Column {
                        id: list
                        anchors { left: parent.left; right: parent.right; top: parent.top; margins: 24 * root.u; topMargin: 78 * root.u }
                        spacing: 8 * root.u
                        Repeater {
                            model: root.settingsRows
                            Rectangle {
                                property bool on: root.settingsRow === index
                                visible: !root.settingsHidden(index)
                                width: list.width
                                height: 58 * root.u
                                radius: 10 * root.u
                                color: on ? root.lookHigh : "#22ffffff"
                                // Dark or light letters, whichever can be read on the highlight.
                                property color ink: !on ? "#ffffff" : 0.3 * color.r + 0.59 * color.g + 0.11 * color.b > 0.5 ? "#111111" : "#ffffff"
                                opacity: (index === 1 || index === 2) && !root.motion && !on ? 0.5 : 1
                                Text {
                                    anchors { left: parent.left; leftMargin: 20 * root.u; verticalCenter: parent.verticalCenter }
                                    text: modelData
                                    color: parent.ink
                                    font.pixelSize: 24 * root.u
                                    font.bold: true
                                }
                                Text {
                                    visible: index < 5
                                    anchors { right: parent.right; rightMargin: 20 * root.u; verticalCenter: parent.verticalCenter }
                                    // Read again when one of these changes.
                                    text: (root.chosen, root.motion, root.floating, root.border, root.musicMode, "\u25c0  " + root.settingsValue(index) + "  \u25b6")
                                    color: parent.ink
                                    font.pixelSize: 24 * root.u
                                }
                            }
                        }
                    }
                    Text {
                        anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 20 * root.u }
                        text: "JOYSTICK: CHOOSE AND CHANGE  \u00b7  ORANGE: CLOSE AND SAVE"
                        color: "#ffffff"
                        font.pixelSize: 17 * root.u
                        font.bold: true
                    }
                }
            }
        }
    }

    // Says for a moment where the choice was kept.
    Rectangle {
        id: savedNote
        function say(words) {
            savedWords.text = words;
            opacity = 1;
            savedRest.restart();
        }
        anchors { horizontalCenter: parent.horizontalCenter; bottom: parent.bottom; bottomMargin: 160 * root.u }
        width: savedWords.width + 48 * root.u
        height: 52 * root.u
        radius: height / 2
        color: "#000000"
        border { width: 2 * root.u; color: root.lookHigh }
        opacity: 0
        visible: opacity > 0
        Behavior on opacity { NumberAnimation { duration: 200 } }
        Text { id: savedWords; anchors.centerIn: parent; color: "#ffffff"; font.pixelSize: 22 * root.u; font.bold: true }
        Timer { id: savedRest; interval: 2500; onTriggered: savedNote.opacity = 0 }
    }

    // The intro video: when the menu starts, but not when it was loaded again after a game. The music waits for its end.
    property bool introShows: introVideo !== ""
    property bool introPlays: false

    function startIntro() {
        var after = introVideo !== "" && api.memory.has("sraInGame") && api.memory.get("sraInGame") === true;
        if (after)
            api.memory.set("sraInGame", false);
        introPlays = introVideo !== "" && !after;
        introShows = introPlays;
        return introPlays;
    }

    function endIntro() {
        if (!introPlays)
            return;
        introPlays = false;
        introShows = false;
        // The control picture waits for the menu, too.
        gameIndexChanged();
        if (!away)
            startMusic();
    }

    Rectangle {
        anchors.fill: parent
        color: "#000000"
        visible: opacity > 0
        opacity: root.introShows ? 1 : 0
        Behavior on opacity { NumberAnimation { duration: 400 } }
    }
    Loader {
        anchors.fill: parent
        active: root.introPlays
        sourceComponent: Component {
            Item {
                Video {
                    id: film
                    anchors.fill: parent
                    source: root.introVideo
                    volume: root.musicVolume
                    fillMode: VideoOutput.PreserveAspectFit
                    autoPlay: true
                    onStatusChanged: if (status === MediaPlayer.EndOfMedia || status === MediaPlayer.InvalidMedia) introOver.start()
                    onErrorChanged: if (error !== MediaPlayer.NoError) introOver.start()
                }
                Rectangle {
                    anchors { left: parent.left; bottom: parent.bottom }
                    height: 6 * root.u
                    width: film.duration > 0 ? parent.width * Math.min(1, film.position / film.duration) : 0
                    color: root.lookHigh
                    Behavior on width { NumberAnimation { duration: 900 } }
                }
                Timer { id: introOver; interval: 1; onTriggered: root.endIntro() }
                // A video that does not start or never says that it ended must not keep the menu away.
                Timer { interval: 7000; running: true; onTriggered: if (film.position < 1) root.endIntro() }
                Timer { interval: 70000; running: true; onTriggered: root.endIntro() }
            }
        }
    }

    Component.onCompleted: {
        if (starring) {
            stars = recorded("sraStars", {});
            made.stars = stars;
            menuVersion++;
        }
        recall();
        // As text: a color itself would change along with the menu.
        plainLook = ["" + lookMain, "" + lookMainInk, "" + lookHigh, "" + lookBar, "" + lookBarInk, lookPicture, lookLeft, lookPictureLeft, lookSide];
        worn = plainLook;
        dress();
        recallStats();
        if (settings)
            recallSettings();
        else
            begin();
    }

    function begin() {
        if (begun)
            return;
        begun = true;
        if (startIntro())
            return;
        // Not over a game, should the menu be loaded again behind one.
        if (musicMode !== "once" && Qt.application.state !== Qt.ApplicationActive)
            away = true;
        else
            startMusic();
    }
}
