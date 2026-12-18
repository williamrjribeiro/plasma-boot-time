// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents
import org.kde.plasma.extras as PlasmaExtras

import "../code/boottime.js" as BootTime

// The list page: up to five boots, newest first. The newest is shown at full
// size; older ones as one thin bar each, all on one scale so their lengths
// compare. Every bar shows the stages up to the login screen, slowest first,
// with the same segments and colors as the detail page. Choosing a boot opens
// its detail page.
ColumnLayout {
  id: list

  property var boots: []
  property var liveReport: null
  property bool failed: false
  property var stageColors: []
  property var format: null
  // Emitted with the boot ID of the chosen boot.
  signal opened(string bootId)

  readonly property var latest: list.boots.length > 0 ? list.boots[0] : null
  readonly property var older: list.boots.slice(1)
  readonly property bool latestIsRunning: !!latest && !!list.liveReport && latest.id === list.liveReport.bootId
  // One scale for the older bars, covering the stages up to the login screen
  // (or startup finished without one), like the newest bar and the detail page.
  readonly property real olderScale: BootTime.maxBarMs(older)
  // Space between the edge and the content of each row; the detail page uses
  // the same, so the content does not jump during the slide.
  readonly property real inset: Kirigami.Units.smallSpacing * 2
  // Index of the boot whose page was last opened, to give it focus back.
  property int lastOpened: -1

  function open(index, bootId) {
    lastOpened = index;
    opened(bootId);
  }

  // Back from a detail page: keyboard users continue where they were.
  QQC2.StackView.onActivated: {
    const item = lastOpened === 0 ? latestDelegate : olderRepeater.itemAt(lastOpened - 1);
    if (item) {
      item.forceActiveFocus();
    }
  }

  spacing: Kirigami.Units.smallSpacing

  PlasmaExtras.PlaceholderMessage {
    Layout.fillWidth: true
    Layout.margins: Kirigami.Units.largeSpacing
    visible: !list.latest
    iconName: list.failed ? "dialog-warning" : "chronometer"
    text: list.failed ? i18n("Boot times are not available") : i18n("Reading boot times…")
    explanation: list.failed ? i18n("systemd did not report any boot timestamps.") : ""
  }

  // The newest boot, at full size for emphasis.
  PlasmaComponents.ItemDelegate {
    id: latestDelegate

    Layout.fillWidth: true
    visible: !!list.latest
    hoverEnabled: true
    leftPadding: list.inset
    rightPadding: list.inset

    Accessible.name: !list.latest || !list.format ? ""
      : (list.latestIsRunning
          ? i18nc("@info accessible", "Current boot, %1", list.format.formatBootDate(list.latest.epoch))
          : i18nc("@info accessible", "Latest boot, %1", list.format.formatBootDate(list.latest.epoch)))
        + ". " + list.format.accessibleSummary(summary.parts)
    Accessible.description: i18nc("@info accessible", "Opens the details of this boot")

    onClicked: list.open(0, list.latest.id)
    Keys.onReturnPressed: clicked()
    Keys.onEnterPressed: clicked()

    contentItem: ColumnLayout {
      spacing: Kirigami.Units.smallSpacing

      RowLayout {
        Layout.fillWidth: true
        spacing: Kirigami.Units.smallSpacing

        PlasmaComponents.Label {
          text: list.latestIsRunning ? i18nc("@title", "Current boot") : i18nc("@title", "Latest boot")
          font.weight: Font.DemiBold
        }
        PlasmaComponents.Label {
          Layout.fillWidth: true
          text: list.latest && list.format ? list.format.formatBootDate(list.latest.epoch) : ""
          opacity: 0.8
          elide: Text.ElideRight
        }
        // A quiet chevron: it shows the row opens, without competing with the data colors.
        Kirigami.Icon {
          Layout.preferredWidth: Kirigami.Units.iconSizes.small
          Layout.preferredHeight: Kirigami.Units.iconSizes.small
          source: list.LayoutMirroring.enabled ? "go-previous-symbolic" : "go-next-symbolic"
          isMask: true
          color: Kirigami.Theme.textColor
          opacity: 0.6
        }
      }

      BootSummary {
        id: summary
        Layout.fillWidth: true
        entry: list.latest
        live: list.latestIsRunning ? list.liveReport : null
        stageColors: list.stageColors
        format: list.format
      }
    }
  }

  Kirigami.Heading {
    Layout.fillWidth: true
    Layout.topMargin: Kirigami.Units.largeSpacing
    Layout.leftMargin: list.inset
    Layout.rightMargin: list.inset
    visible: list.older.length > 0
    level: 5
    text: i18nc("@title", "Previous boots")
  }

  // Older boots: one row each, the same stages as the newest bar and the
  // detail page (up to the login screen). The number on the right is the time
  // to the login screen.
  Repeater {
    id: olderRepeater
    model: list.older

    delegate: PlasmaComponents.ItemDelegate {
      id: row

      required property var modelData
      required property int index
      readonly property var parts: BootTime.barParts(modelData)

      Layout.fillWidth: true
      hoverEnabled: true
      leftPadding: list.inset
      rightPadding: list.inset

      Accessible.name: !list.format ? ""
        : i18nc("@info accessible: boot date, time to login screen, stages",
                "%1, %2 to the login screen. %3", list.format.formatBootDate(modelData.epoch),
                list.format.seconds(BootTime.entryLoginMs(modelData)), list.format.accessibleSummary(parts))
      Accessible.description: i18nc("@info accessible", "Opens the details of this boot")

      onClicked: list.open(index + 1, modelData.id)
      Keys.onReturnPressed: clicked()
      Keys.onEnterPressed: clicked()

      contentItem: RowLayout {
        spacing: Kirigami.Units.smallSpacing

        PlasmaComponents.Label {
          text: list.format ? list.format.formatBootDate(row.modelData.epoch) : ""
          font.pointSize: Kirigami.Theme.smallFont.pointSize
          opacity: 0.8
        }
        StageBar {
          Layout.fillWidth: true
          Layout.alignment: Qt.AlignVCenter
          parts: row.parts
          colors: list.stageColors
          scaleMs: list.olderScale
          barHeight: 8
          blockRadius: 2
          Accessible.ignored: true
        }
        PlasmaComponents.Label {
          text: list.format ? list.format.seconds(BootTime.entryLoginMs(row.modelData)) : ""
          font.pointSize: Kirigami.Theme.smallFont.pointSize
          // Tabular figures keep the column of numbers aligned.
          font.features: { "tnum": 1 }
        }
        // A quiet chevron: it shows the row opens, without competing with the data colors.
        Kirigami.Icon {
          Layout.preferredWidth: Kirigami.Units.iconSizes.small
          Layout.preferredHeight: Kirigami.Units.iconSizes.small
          source: row.LayoutMirroring.enabled ? "go-previous-symbolic" : "go-next-symbolic"
          isMask: true
          color: Kirigami.Theme.textColor
          opacity: 0.6
        }
      }
    }
  }

  // Keeps the list packed at the top when the widget is taller than needed.
  Item {
    Layout.fillHeight: true
  }
}
