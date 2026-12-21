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
    // look end

    // Step 4 of the manager reads these two lines to show the same pages.
    property int cols: 3
    property int perPage: 9

    property int systemCount: api.collections.count
    property int systemIndex: 0
    property int gameIndex: 0
    property int collectionIndex: systemIndex
    property var collection: systemCount > 0 ? api.collections.get(systemIndex) : null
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
    Loader { id: infoFile; active: root.lookSide; source: "sra-info.qml" }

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

    function remember() {
        if (!collection)
            return;
        api.memory.set("sraSystem", collection.shortName);
        api.memory.set("sraGame", gameIndex);
    }

    function findSystem(name) {
        for (var i = 0; i < systemCount; i++)
            if (api.collections.get(i).shortName === name)
                return i;
        return -1;
    }

    function recall() {
        var last = api.memory.has("sraSystem") ? findSystem(api.memory.get("sraSystem")) : -1;
        var place = last >= 0 && api.memory.has("sraGame") ? api.memory.get("sraGame") : 0;
        systemIndex = last >= 0 ? last : Math.max(0, findSystem("megadrive"));
        gameIndex = Math.max(0, Math.min(place, gameCount - 1));
    }

    function choose(index) {
        soundMove.again();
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
        var other = (page + step + pageCount) % pageCount;
        choose(Math.min(other * perPage + row + (step > 0 ? 0 : cols - 1), gameCount - 1));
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
        soundMove.again();
        gameIndex = 0;
        systemIndex = (systemIndex + step + systemCount) % systemCount;
        remember();
    }

    function systemName(step) {
        return systemCount > 0 ? api.collections.get((systemIndex + step + systemCount) % systemCount).name.toUpperCase() : "";
    }

    function play() {
        if (!game || startDelay.running)
            return;
        remember();
        starting = game;
        bgm.stop();
        soundPlay.again();
        startDelay.start();
    }

    // Time for the sound before the game takes over.
    Timer { id: startDelay; interval: 400; onTriggered: root.starting.launch() }

    Keys.onPressed: {
        // CONTROL-CARD-KEY
        if (api.keys.isAccept(event)) {
            if (!event.isAutoRepeat)
                play();
        } else if (api.keys.isCancel(event)) {
            soundBack.again();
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

    Image {
        anchors.fill: parent
        source: root.lookPicture
        fillMode: Image.PreserveAspectCrop
        horizontalAlignment: root.lookPictureLeft ? Image.AlignLeft : Image.AlignHCenter
        verticalAlignment: root.lookPictureLeft ? Image.AlignTop : Image.AlignVCenter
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

        Repeater {
            model: root.perPage
            Item {
                id: place
                property int number: root.page * root.perPage + index
                property var item: number < root.gameCount ? root.collection.games.get(number) : null
                property bool chosen: number === root.gameIndex
                width: tiles.width / root.cols
                height: tiles.height * root.cols / root.perPage

                Rectangle {
                    anchors.fill: parent
                    anchors.margins: (place.chosen ? 4 : 9) * root.u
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
                    width: parent.width * (place.chosen ? 0.84 : 0.76)
                    height: parent.height * (place.chosen ? 0.76 : 0.68)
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
                anchors { top: sideAbout.bottom; topMargin: 16 * root.u; left: parent.left; right: parent.right; bottom: sidePlayed.top }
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
            text: "IN A GAME: HOLD 1P FOR THE MENU"
            color: root.lookBarInk
            font.pixelSize: 17 * root.u
            font.bold: true
        }
    }

    // CONTROL-CARD

    // The kit's own music and sounds.
    Audio { id: bgm; source: "assets/menu_bg_music.mp3"; volume: 0.6 }
    Audio { id: soundMove; source: "assets/navigation.wav"; function again() { seek(0); play(); } }
    Audio { id: soundPlay; source: "assets/accept.wav"; function again() { seek(0); play(); } }
    Audio { id: soundBack; source: "assets/back.wav"; function again() { seek(0); play(); } }
    Connections {
        target: Qt.application
        function onStateChanged() {
            if (Qt.application.state !== Qt.ApplicationActive)
                bgm.stop();
        }
    }

    Component.onCompleted: {
        recall();
        bgm.play();
    }
}
