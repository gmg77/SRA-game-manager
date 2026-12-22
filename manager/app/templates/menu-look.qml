// SonicRetroARCH menu look: written by the game manager (step 4, Menu look). Change it there: this file is replaced each time.
// look: {}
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
    property string musicMode: "once"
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
    property string floating: ""
    property string introVideo: ""
    property int attractAfter: 0
    property bool recents: false
    property bool starring: false
    property var systemLooks: ({})
    // look end

    // Step 4 of the manager reads these two lines to show the same pages.
    property int cols: 3
    property int perPage: 9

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

    // Sizes: made for 1280 x 1024 and scaled to the screen. The manager's preview uses the same numbers.
    property real u: Math.max(0.1, Math.min(width / 1280, height / 1024))
    property real barHeight: height * 0.13
    property real leftEdge: width * lookLeft
    property real areaWidth: width - leftEdge - 36 * u

    // The side panel's texts, in a file of their own: "folder/file" -> [maker and year, text]. Without it the menu list's own words are shown.
    property var infos: infoFile.item ? infoFile.item.games : ({})
    property var info: infos[infoKey(game)] || ["", ""]
    property bool infoWanted: lookSide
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
        for (var i = 0; i < old.length && list.length < perPage; i++) {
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
    property bool manyLooks: Object.keys(systemLooks).length > 0
    onCollectionChanged: dress()
    function dress() {
        var look = (collection && systemLooks[collection.shortName]) || plainLook;
        if (plainLook.length < 1 || look === worn)
            return;
        worn = look;
        lookMain = look[0];
        lookMainInk = look[1];
        lookHigh = look[2];
        lookBar = look[3];
        lookBarInk = look[4];
        lookLeft = look[6];
        lookSide = look[8];
        if (look[5] == lookPicture)
            return;
        // The old picture stays below until the new one is there.
        if (pictureFront.status === Image.Ready && pictureFront.opacity === 1)
            pictureBelow.source = lookPicture;
        pictureBelow.atLeft = lookPictureLeft;
        pictureFront.opacity = 0;
        lookPictureLeft = look[7];
        lookPicture = look[5];
        if (pictureFront.status === Image.Ready)
            pictureIn.restart();
    }

    function remember() {
        if (!collection)
            return;
        api.memory.set("sraSystem", collection.shortName);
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
    function goAcross(step) {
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
    function goDown(step) {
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
        if (motion)
            namePop.restart();
    }

    function systemName(step) {
        return systemCount > 0 ? systems[(systemIndex + step + systemCount) % systemCount].name.toUpperCase() : "";
    }

    function play() {
        if (!game || startDelay.running)
            return;
        remember();
        recordPlay();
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
    }

    // Time for the sound before the game takes over.
    Timer { id: startDelay; interval: 400; onTriggered: root.starting.launch() }

    // Animations, as chosen in the manager. floating: "rings", "embers", "stars", "snow", "fireworks", "lightning", "gem" or none.
    // Everything that keeps moving stops while a game is in front.
    // It pauses while something covers the menu (a control picture, the intro) and when no button was pressed for a while,
    // so that a menu nobody uses is not drawn again and again.
    property bool idle: false
    property int idleAfter: 120000
    property bool resting: motion && !away && (cardShown || idle || introShows || attract)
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
        if (!motion)
            return;
        slide.x = step * 90 * u;
        slideIn.restart();
    }

    SequentialAnimation {
        // Gem keeps the rest of the menu still, see there.
        running: root.motion && !root.away && root.floating !== "gem"
        paused: running && root.resting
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
        // CONTROL-CARD-KEY
        if (api.keys.isAccept(event)) {
            if (!event.isAutoRepeat)
                play();
        } else if (starring && game && (api.keys.isCancel(event) || api.keys.isDetails(event) || api.keys.isFilters(event))) {
            // Which button of the cabinet sends which of these is not known; none of them did anything before.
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

    Rectangle { anchors.fill: parent; color: Qt.darker(root.lookMain, 2.5) }

    Item {
        id: backdrop
        width: root.width
        height: root.height
        scale: root.motion && root.drift ? 1.07 : 1
        SequentialAnimation {
            running: root.motion && root.drift && !root.away
            paused: root.drift && root.resting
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
            source: root.lookPicture
            asynchronous: root.manyLooks
            onStatusChanged: if (root.manyLooks && status !== Image.Loading) pictureIn.restart()
            fillMode: Image.PreserveAspectCrop
            horizontalAlignment: root.lookPictureLeft ? Image.AlignLeft : Image.AlignHCenter
            verticalAlignment: root.lookPictureLeft ? Image.AlignTop : Image.AlignVCenter
        }
    }

    SequentialAnimation {
        id: pictureIn
        NumberAnimation { target: pictureFront; property: "opacity"; to: 1; duration: 240 }
        ScriptAction { script: pictureBelow.source = "" }
    }

    // Rings and embers go up, snowflakes come down, stars twinkle where they are.
    Repeater {
        model: root.motion && root.floating !== "" && root.floating !== "fireworks" && root.floating !== "lightning" && root.floating !== "gem" ? 14 : 0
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

    // The systems: the open one in the middle, its neighbors beside it.
    Item {
        id: top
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

    Grid {
        id: tiles
        x: root.leftEdge
        y: 88 * root.u
        width: root.areaWidth
        height: root.height - root.barHeight - 74 * root.u - y
        columns: root.cols
        transform: Translate { id: slide }

        Repeater {
            model: root.perPage
            Item {
                id: place
                property int number: root.page * root.perPage + index
                property var item: number < root.gameCount ? root.collection.games.get(number) : null
                property bool chosen: number === root.gameIndex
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
                    anchors.verticalCenterOffset: place.chosen ? root.bob * 5 * root.u : 0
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
                    font.pixelSize: 34 * root.u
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
                            width: 34 * root.u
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

    // Gem: sparkles in random places, in front of the games. Made to cost as little as possible: no picture, three small stars, and one timer
    // that moves them in steps, about 14 times a second. With the moving background off nothing else keeps moving,
    // so the screen is drawn at each step only, not 60 times a second, and not at all while no star is lit.
    Repeater {
        id: gems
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

    // Lightning: now and then a bolt strikes from above, flickers once and fades, with a soft light from the top.
    Repeater {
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
        visible: root.lookSide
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
                property int times: root.game && root.game.playCount > 0 ? root.game.playCount : 0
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

    Text {
        id: title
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
        anchors { right: parent.right; rightMargin: 45 * root.u; verticalCenter: bar.top; verticalCenterOffset: -38 * root.u }
        text: root.gameCount > 0 ? "GAME " + (root.gameIndex + 1) + " / " + root.gameCount + (root.pageCount > 1 ? "   PAGE " + (root.page + 1) + " / " + root.pageCount : "") : "NO GAMES HERE YET"
        color: "#ffffff"
        style: Text.Outline
        styleColor: "#000000"
        font.pixelSize: 18 * root.u
        font.bold: true
    }

    Rectangle {
        id: bar
        anchors { left: parent.left; right: parent.right; bottom: parent.bottom }
        height: root.barHeight
        color: root.lookBar
        Rectangle { width: parent.width; height: 5 * root.u; color: root.lookHigh }

        Row {
            anchors { horizontalCenter: parent.horizontalCenter; verticalCenter: parent.verticalCenter; verticalCenterOffset: -14 * root.u }
            spacing: 12 * root.u
            Repeater {
                model: [["#e2231a", ""], ["", "PLAY"], ["", ""], ["#007dc5", ""], ["#ffffff", "1P"], ["", "CHANGE SYSTEM"]]
                Item {
                    property bool round: modelData[0] !== ""
                    width: round ? 38 * root.u : words.implicitWidth + 10 * root.u
                    height: 38 * root.u
                    Rectangle {
                        anchors.fill: parent
                        visible: parent.round
                        radius: height / 2
                        color: parent.round ? modelData[0] : "transparent"
                        border.color: "#ffffff"
                        border.width: 3 * root.u
                    }
                    Text {
                        id: words
                        anchors.centerIn: parent
                        text: modelData[1]
                        color: parent.round ? "#111111" : root.lookBarInk
                        font.pixelSize: (parent.round ? 16 : 24) * root.u
                        font.bold: true
                    }
                }
            }
        }
        Text {
            anchors { horizontalCenter: parent.horizontalCenter; verticalCenter: parent.verticalCenter; verticalCenterOffset: 30 * root.u }
            text: "IN A GAME: HOLD 1P FOR THE MENU" + (root.starring ? "   \u00b7   THIRD BUTTON: " + (root.starred(root.game) ? "OUT OF" : "ADD TO") + " FAVORITES" : "")
            color: root.lookBarInk
            font.pixelSize: 17 * root.u
            font.bold: true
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
        onTriggered: if (!root.away && !root.introShows && root.pickShown()) root.attract = true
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
                color: Qt.darker(root.lookMain, 2.5)
                opacity: 0
                NumberAnimation on opacity { to: 1; duration: 500 }

                Image {
                    anchors.fill: parent
                    source: root.lookPicture
                    asynchronous: root.manyLooks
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

    // Music and sounds, as chosen in the manager; without a choice the kit's own.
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
                root.away = true;
                bgm.stop();
                root.endIntro();
            } else if (root.away) {
                root.away = false;
                root.zoom = 0;
                if (root.introVideo !== "")
                    api.memory.set("sraInGame", false);
                // The kit's music plays only when the menu starts.
                if (root.musicMode !== "once")
                    root.startMusic();
            }
        }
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
        if (startIntro())
            return;
        // Not over a game, should the menu be loaded again behind one.
        if (musicMode !== "once" && Qt.application.state !== Qt.ApplicationActive)
            away = true;
        else
            startMusic();
    }
}
