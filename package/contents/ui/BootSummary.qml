// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents

import "../code/boottime.js" as BootTime

// One boot at full size: the headline time, the stage bar (slowest stage
// first) and its legend. Used by the newest boot in the list and by the
// detail page.
ColumnLayout {
  id: summary

  // A history entry: { id, epoch, loginMs, ms: [6 numbers] }.
  property var entry: null
  // The computeReport() result when this is the running boot, else null.
  property var live: null
  property var stageColors: []
  property var format: null

  // The bar stops at the login screen; the note below still reports when
  // every service finished starting.
  readonly property var parts: BootTime.barParts(entry)
  readonly property bool hasLogin: !!entry && entry.loginMs !== null && entry.loginMs !== undefined
  readonly property bool finished: !live || live.finished

  spacing: Kirigami.Units.largeSpacing

  // Headline: the number people care about most.
  ColumnLayout {
    spacing: 0
    Layout.fillWidth: true

    PlasmaComponents.Label {
      Layout.fillWidth: true
      text: !summary.entry || !summary.format ? ""
        : summary.hasLogin ? summary.format.seconds(summary.entry.loginMs)
        : summary.finished ? summary.format.seconds(BootTime.entryTotalMs(summary.entry))
        : "…"
      font.pointSize: Kirigami.Theme.defaultFont.pointSize * 2.6
      font.weight: Font.DemiBold
      elide: Text.ElideRight
    }

    PlasmaComponents.Label {
      Layout.fillWidth: true
      text: summary.hasLogin ? i18n("from power on to the login screen") : i18n("from power on until startup finished")
      wrapMode: Text.WordWrap
      opacity: 0.8
    }
  }

  StageBar {
    Layout.fillWidth: true
    visible: summary.parts.length > 0
    parts: summary.parts
    colors: summary.stageColors
    barHeight: 28
    Accessible.name: summary.format ? summary.format.accessibleSummary(summary.parts) : ""
  }

  // Legend: stage names in bar order, each with its duration. Identity never
  // relies on color alone: every swatch has its name next to it.
  Flow {
    Layout.fillWidth: true
    visible: summary.parts.length > 0
    spacing: Kirigami.Units.largeSpacing

    Repeater {
      model: summary.parts

      RowLayout {
        id: legendItem
        required property var modelData
        spacing: Kirigami.Units.smallSpacing

        Rectangle {
          Layout.preferredWidth: Kirigami.Units.gridUnit * 0.6
          Layout.preferredHeight: Kirigami.Units.gridUnit * 0.6
          radius: 2
          color: BootTime.stageColor(summary.stageColors, legendItem.modelData.key)
        }
        PlasmaComponents.Label {
          text: summary.format ? i18nc("@label stage name and its duration, e.g. Kernel 0.9 s", "%1 %2",
                                       summary.format.stageNames[legendItem.modelData.key],
                                       summary.format.seconds(legendItem.modelData.ms)) : ""
        }
      }
    }
  }

  PlasmaComponents.Label {
    Layout.fillWidth: true
    visible: !summary.finished
    text: i18n("Some services are still starting…")
    wrapMode: Text.WordWrap
    opacity: 0.8
  }

  PlasmaComponents.Label {
    Layout.fillWidth: true
    visible: summary.finished && summary.hasLogin
    text: summary.entry && summary.format ? i18n("All services finished starting after %1.",
                                                 summary.format.seconds(BootTime.entryTotalMs(summary.entry))) : ""
    wrapMode: Text.WordWrap
    opacity: 0.8
  }
}
