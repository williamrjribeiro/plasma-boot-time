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
  property string errorCode: ""
  property var stageColors: []
  property var format: null
  // Emitted with the boot ID of the chosen boot and the Qt.FocusReason used.
  signal opened(string bootId, int focusReason)
  signal retryRequested()

  readonly property var latest: list.boots.length > 0 ? list.boots[0] : null
  readonly property var older: list.boots.slice(1)
  readonly property int rowCount: (latest ? 1 : 0) + older.length
  readonly property bool latestIsRunning: !!latest && !!list.liveReport && latest.id === list.liveReport.bootId
  // One scale for the older bars, covering the stages up to the login screen
  // (or startup finished without one), like the newest bar and the detail page.
  readonly property real olderScale: BootTime.maxBarMs(older)
  // Space between the edge and the content of each row; the detail page uses
  // the same, so the content does not jump during the slide.
  readonly property real inset: Kirigami.Units.smallSpacing * 2
  // Index and focus reason of the boot whose page was last opened, to give it
  // focus back cleanly on return.
  property int lastOpened: -1
  property int lastOpenFocusReason: Qt.TabFocusReason

  /**
   * Returns the list delegate item at `index` (`0` for the latest boot, `1+` for older boots).
   *
   * @param {number} index
   * @returns {Item|null}
   */
  function rowItemAt(index) {
    if (index === 0) {
      return list.latest ? latestDelegate : null;
    }
    if (index > 0 && index - 1 < olderRepeater.count) {
      return olderRepeater.itemAt(index - 1);
    }
    return null;
  }

  /**
   * Focuses the boot row at `index` (clamped to valid rows) with the given Qt focus reason.
   *
   * @param {number} index
   * @param {number} [reason=Qt.TabFocusReason]
   * @returns {void}
   */
  function focusRow(index, reason = Qt.TabFocusReason) {
    if (list.rowCount <= 0) {
      return;
    }
    const target = rowItemAt(Math.max(0, Math.min(index, list.rowCount - 1)));
    target?.forceActiveFocus(reason);
  }

  /**
   * Focuses the last opened boot row, or the newest boot if none was opened yet.
   *
   * @param {number} [reason=Qt.TabFocusReason]
   * @returns {void}
   */
  function focusCurrent(reason = Qt.TabFocusReason) {
    focusRow(lastOpened >= 0 ? lastOpened : 0, reason);
  }

  /**
   * Remembers the opened boot index and emits `opened` to push its detail page.
   *
   * @param {number} index
   * @param {string} bootId
   * @param {number} [focusReason=Qt.OtherFocusReason]
   * @returns {void}
   */
  function open(index, bootId, focusReason = Qt.OtherFocusReason) {
    lastOpened = index;
    lastOpenFocusReason = focusReason;
    opened(bootId, focusReason);
  }

  /**
   * Handles Qt/KDE list navigation keys (`Up`, `Down`, `Home`, `End`, `Return`,
   * `Enter`, and the forward arrow key) on a boot row.
   *
   * @param {number} rowIndex
   * @param {string} bootId
   * @param {KeyEvent} event
   * @returns {void}
   */
  function handleRowKey(rowIndex, bootId, event) {
    const forwardKey = list.LayoutMirroring.enabled ? Qt.Key_Left : Qt.Key_Right;
    if (event.key === Qt.Key_Return || event.key === Qt.Key_Enter || event.key === forwardKey) {
      open(rowIndex, bootId, Qt.TabFocusReason);
      event.accepted = true;
    } else if (event.key === Qt.Key_Up) {
      if (rowIndex > 0) {
        focusRow(rowIndex - 1, Qt.TabFocusReason);
        event.accepted = true;
      }
    } else if (event.key === Qt.Key_Down) {
      if (rowIndex + 1 < list.rowCount) {
        focusRow(rowIndex + 1, Qt.TabFocusReason);
        event.accepted = true;
      }
    } else if (event.key === Qt.Key_Home) {
      focusRow(0, Qt.TabFocusReason);
      event.accepted = true;
    } else if (event.key === Qt.Key_End) {
      focusRow(list.rowCount - 1, Qt.TabFocusReason);
      event.accepted = true;
    }
  }

  // Back from a detail page: keyboard users continue where they were.
  QQC2.StackView.onActivated: {
    if (lastOpened >= 0) {
      focusCurrent(lastOpenFocusReason);
    }
  }

  spacing: Kirigami.Units.smallSpacing

  Kirigami.Action {
    id: retryAction
    icon.name: "view-refresh"
    text: i18nc("@action:button", "Retry")
    onTriggered: list.retryRequested()
  }

  PlasmaExtras.PlaceholderMessage {
    Layout.fillWidth: true
    Layout.margins: Kirigami.Units.largeSpacing
    visible: !list.latest
    iconName: list.failed ? "dialog-warning" : "chronometer"
    text: list.failed ? i18n("Boot times are not available") : i18n("Reading boot times…")
    explanation: list.failed && list.format ? list.format.bootErrorExplanation(list.errorCode) : ""
    helpfulAction: list.failed ? retryAction : null
  }

  // The newest boot, at full size for emphasis.
  PlasmaComponents.ItemDelegate {
    id: latestDelegate

    Layout.fillWidth: true
    visible: !!list.latest
    focusPolicy: Qt.StrongFocus
    highlighted: visualFocus
    hoverEnabled: true
    leftPadding: list.inset
    rightPadding: list.inset

    Accessible.name: !list.latest || !list.format ? ""
      : (list.latestIsRunning
          ? i18nc("@info accessible", "Current boot, %1", list.format.formatBootDate(list.latest.epoch))
          : i18nc("@info accessible", "Latest boot, %1", list.format.formatBootDate(list.latest.epoch)))
        + ". " + list.format.accessibleSummary(summary.parts)
    Accessible.description: i18nc("@info accessible", "Opens the details of this boot")
    Accessible.onPressAction: clicked()

    onClicked: list.open(0, list.latest.id, visualFocus ? Qt.TabFocusReason : Qt.OtherFocusReason)
    Keys.onPressed: event => list.handleRowKey(0, list.latest.id, event)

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
      focusPolicy: Qt.StrongFocus
      highlighted: visualFocus
      hoverEnabled: true
      leftPadding: list.inset
      rightPadding: list.inset

      Accessible.name: !list.format ? ""
        : i18nc("@info accessible: boot date, time to login screen, stages",
                "%1, %2 to the login screen. %3", list.format.formatBootDate(modelData.epoch),
                list.format.seconds(BootTime.entryLoginMs(modelData)), list.format.accessibleSummary(parts))
      Accessible.description: i18nc("@info accessible", "Opens the details of this boot")
      Accessible.onPressAction: clicked()

      onClicked: list.open(index + 1, modelData.id, visualFocus ? Qt.TabFocusReason : Qt.OtherFocusReason)
      Keys.onPressed: event => list.handleRowKey(index + 1, modelData.id, event)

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
          barHeight: Math.max(6, Math.round(Kirigami.Units.gridUnit * 0.45))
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
