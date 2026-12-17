// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents
import org.kde.plasma.extras as PlasmaExtras
import org.kde.plasma.plasmoid

import "../code/boottime.js" as BootTime

ColumnLayout {
  id: full

  readonly property var report: root.report
  // Every chart follows the "Sort by" setting: bars left to right, rows top to bottom.
  readonly property var parts: report ? BootTime.sortParts(BootTime.visibleSegments(report.segments), root.sortBy) : []
  readonly property bool showHistory: Plasmoid.configuration.showHistory && root.history.length > 1
  readonly property real historyScale: {
    let max = 0;
    for (const entry of root.history) {
      max = Math.max(max, BootTime.sumMs(BootTime.loginSegments(entry)));
    }
    return max;
  }

  // Mirror bars and legends for right-to-left languages.
  LayoutMirroring.enabled: Qt.application.layoutDirection === Qt.RightToLeft
  LayoutMirroring.childrenInherit: true

  spacing: Kirigami.Units.largeSpacing
  Layout.minimumWidth: Kirigami.Units.gridUnit * 16
  Layout.preferredWidth: Kirigami.Units.gridUnit * 22
  Layout.minimumHeight: implicitHeight
  Layout.preferredHeight: implicitHeight

  PlasmaExtras.PlaceholderMessage {
    Layout.fillWidth: true
    Layout.margins: Kirigami.Units.largeSpacing
    visible: !full.report
    iconName: root.failed ? "dialog-warning" : "chronometer"
    text: root.failed ? i18n("Boot times are not available") : i18n("Reading boot times…")
    explanation: root.failed ? i18n("systemd did not report any boot timestamps.") : ""
  }

  // Headline: the number people care about most.
  ColumnLayout {
    visible: !!full.report
    spacing: 0
    Layout.fillWidth: true

    PlasmaComponents.Label {
      Layout.fillWidth: true
      text: !full.report ? ""
        : full.report.loginMs !== null ? root.seconds(full.report.loginMs)
        : full.report.totalMs !== null ? root.seconds(full.report.totalMs)
        : "…"
      font.pointSize: Kirigami.Theme.defaultFont.pointSize * 2.6
      font.weight: Font.DemiBold
      elide: Text.ElideRight
    }

    PlasmaComponents.Label {
      Layout.fillWidth: true
      text: !full.report ? ""
        : full.report.loginMs !== null ? i18n("from power on to the login screen")
        : i18n("from power on until startup finished")
      wrapMode: Text.WordWrap
      opacity: 0.8
    }
  }

  StageBar {
    Layout.fillWidth: true
    visible: full.parts.length > 0
    parts: full.parts
    colors: root.stageColors
    barHeight: 28
    Accessible.name: full.report ? full.accessibleSummary(full.parts) : ""
  }

  // Legend: stage names in bar order, each with its duration. Identity never
  // relies on color alone: every swatch has its name next to it.
  Flow {
    Layout.fillWidth: true
    visible: full.parts.length > 0
    spacing: Kirigami.Units.largeSpacing

    Repeater {
      model: full.parts

      RowLayout {
        required property var modelData
        spacing: Kirigami.Units.smallSpacing

        Rectangle {
          Layout.preferredWidth: Kirigami.Units.gridUnit * 0.6
          Layout.preferredHeight: Kirigami.Units.gridUnit * 0.6
          radius: 2
          color: root.stageColors[modelData.slot]
        }
        PlasmaComponents.Label {
          text: i18nc("@label stage name and its duration, e.g. Kernel 0.9 s", "%1 %2",
                      root.stageNames[modelData.key], root.seconds(modelData.ms))
        }
      }
    }
  }

  PlasmaComponents.Label {
    Layout.fillWidth: true
    visible: !!full.report && !full.report.finished
    text: i18n("Some services are still starting…")
    wrapMode: Text.WordWrap
    opacity: 0.8
  }

  PlasmaComponents.Label {
    Layout.fillWidth: true
    visible: !!full.report && full.report.finished && full.report.loginMs !== null
    text: full.report && full.report.totalMs !== null
      ? i18n("All services finished starting after %1.", root.seconds(full.report.totalMs))
      : ""
    wrapMode: Text.WordWrap
    opacity: 0.8
  }

  ServiceWaterfall {
    Layout.fillWidth: true
    Layout.topMargin: Kirigami.Units.smallSpacing
    visible: Plasmoid.configuration.showServices && !!full.report && full.report.finished
    report: full.report
    services: root.services
  }

  // History: one thin bar per boot, all on one scale.
  ColumnLayout {
    visible: full.showHistory
    spacing: Kirigami.Units.smallSpacing
    Layout.fillWidth: true
    Layout.topMargin: Kirigami.Units.smallSpacing

    Kirigami.Heading {
      level: 5
      text: root.sortBy === BootTime.SORT_DATE
        ? i18ncp("@title history sorted by date", "Time to login screen, last boot",
                 "Time to login screen, last %1 boots, newest first", root.history.length)
        : i18ncp("@title history sorted by duration", "Time to login screen, last boot",
                 "Time to login screen, last %1 boots, slowest first", root.history.length)
      Layout.fillWidth: true
      wrapMode: Text.WordWrap
    }

    GridLayout {
      columns: 3
      columnSpacing: Kirigami.Units.smallSpacing
      rowSpacing: Kirigami.Units.smallSpacing
      Layout.fillWidth: true

      Repeater {
        model: full.showHistory ? root.history : []

        delegate: PlasmaComponents.Label {
          required property var modelData
          required property int index
          Layout.row: index
          Layout.column: 0
          text: full.formatBootDate(modelData.epoch)
          font.pointSize: Kirigami.Theme.smallFont.pointSize
          opacity: full.report && modelData.id === full.report.bootId ? 1 : 0.8
        }
      }
      Repeater {
        model: full.showHistory ? root.history : []

        delegate: StageBar {
          required property var modelData
          required property int index
          Layout.row: index
          Layout.column: 1
          Layout.fillWidth: true
          Layout.alignment: Qt.AlignVCenter
          parts: BootTime.sortParts(BootTime.visibleSegments(BootTime.loginSegments(modelData)), root.sortBy)
          colors: root.stageColors
          scaleMs: full.historyScale
          barHeight: 8
          blockRadius: 2
          Accessible.name: full.formatBootDate(modelData.epoch) + ": " + full.accessibleSummary(parts)
        }
      }
      Repeater {
        model: full.showHistory ? root.history : []

        delegate: PlasmaComponents.Label {
          required property var modelData
          required property int index
          Layout.row: index
          Layout.column: 2
          Layout.alignment: Qt.AlignRight
          text: root.seconds(BootTime.entryLoginMs(modelData))
          font.pointSize: Kirigami.Theme.smallFont.pointSize
          // Tabular figures keep the column of numbers aligned.
          font.features: { "tnum": 1 }
        }
      }
    }
  }

  // Keeps everything packed at the top when the widget is taller than needed.
  Item {
    Layout.fillHeight: true
  }

  function formatBootDate(epoch) {
    if (!epoch) {
      return "";
    }
    return Qt.formatDateTime(new Date(epoch * 1000), Qt.locale().dateTimeFormat(Locale.ShortFormat));
  }

  // Screen readers get every stage as text, since the bar itself is only shapes.
  function accessibleSummary(parts) {
    const items = parts.map(p => i18nc("@info:tooltip stage name and duration", "%1: %2",
                                       root.stageNames[p.key], root.seconds(p.ms)));
    return items.join(", ");
  }
}
