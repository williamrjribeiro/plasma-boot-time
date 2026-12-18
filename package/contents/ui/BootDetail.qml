// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents

import "../code/boottime.js" as BootTime

// The detail page of one boot: a back button, the boot at full size and,
// for the running boot, when each service started. Service timings are read
// only when this page opens for the running boot (systemd keeps them only
// until the next restart, so older boots have none).
ColumnLayout {
  id: page

  property string bootId
  // Space between the edge and the content, the same as in the list.
  property real inset: 0
  signal back()

  readonly property var entry: root.boots.find(e => e.id === bootId) || null
  readonly property bool isRunning: !!entry && !!root.report && entry.id === root.report.bootId

  // The boot left the list (history cleared, for example): go back.
  onEntryChanged: if (!entry) Qt.callLater(page.back)

  Component.onCompleted: {
    if (isRunning) {
      root.requestServices();
    }
  }
  QQC2.StackView.onActivated: backButton.forceActiveFocus()

  // Escape, Backspace and Alt+Left go back, like in a browser.
  Keys.onPressed: event => {
    if (event.key === Qt.Key_Escape || event.key === Qt.Key_Backspace || event.key === Qt.Key_Back
        || (event.key === Qt.Key_Left && (event.modifiers & Qt.AltModifier))) {
      page.back();
      event.accepted = true;
    }
  }

  // The mouse's back button too.
  TapHandler {
    acceptedButtons: Qt.BackButton
    onTapped: page.back()
  }

  spacing: Kirigami.Units.smallSpacing

  RowLayout {
    Layout.fillWidth: true
    spacing: Kirigami.Units.smallSpacing

    PlasmaComponents.ToolButton {
      id: backButton
      icon.name: page.LayoutMirroring.enabled ? "go-next" : "go-previous"
      text: i18nc("@action:button", "Back")
      display: PlasmaComponents.AbstractButton.IconOnly
      onClicked: page.back()

      PlasmaComponents.ToolTip.text: text
      PlasmaComponents.ToolTip.visible: hovered
      PlasmaComponents.ToolTip.delay: Kirigami.Units.toolTipDelay
    }

    ColumnLayout {
      Layout.fillWidth: true
      spacing: 0

      Kirigami.Heading {
        Layout.fillWidth: true
        level: 4
        text: page.isRunning ? i18nc("@title", "Current boot") : i18nc("@title", "Previous boot")
        elide: Text.ElideRight
      }
      PlasmaComponents.Label {
        Layout.fillWidth: true
        text: page.entry ? root.formatBootDate(page.entry.epoch) : ""
        font.pointSize: Kirigami.Theme.smallFont.pointSize
        opacity: 0.8
        elide: Text.ElideRight
      }
    }
  }

  Kirigami.Separator {
    Layout.fillWidth: true
  }

  PlasmaComponents.ScrollView {
    id: scroller

    Layout.fillWidth: true
    Layout.fillHeight: true
    contentWidth: availableWidth
    PlasmaComponents.ScrollBar.horizontal.policy: PlasmaComponents.ScrollBar.AlwaysOff

    ColumnLayout {
      x: page.inset
      width: scroller.availableWidth - 2 * page.inset
      spacing: Kirigami.Units.largeSpacing * 2

      BootSummary {
        Layout.fillWidth: true
        Layout.topMargin: Kirigami.Units.smallSpacing
        entry: page.entry
        live: page.isRunning ? root.report : null
      }

      // Created only for the running boot, once the page is open.
      Loader {
        Layout.fillWidth: true
        active: page.isRunning
        asynchronous: true
        sourceComponent: ServiceWaterfall {
          report: root.report
          services: root.services
        }
      }

      PlasmaComponents.Label {
        Layout.fillWidth: true
        visible: !!page.entry && !page.isRunning
        text: i18n("Service start times are only available for the current boot: systemd forgets them when the computer restarts.")
        wrapMode: Text.WordWrap
        opacity: 0.8
      }
    }
  }
}
