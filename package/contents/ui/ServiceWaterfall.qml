// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents
import org.kde.plasma.plasmoid

import "../code/boottime.js" as BootTime

// When each service started and how long it took, as a waterfall like the
// Network tab of browser developer tools: one row per service (slowest
// first, or in the order they started), its name on the left, its duration
// on the right and a bar on a shared time axis in between. Bars that overlap
// on the time axis ran in parallel. Shown on a boot's detail page, with the
// live timings for the running boot or the saved ones for an earlier boot.
// Bars never use a stage color: services on the critical chain (the ones that
// held up the login screen) have solid text-colored bars and bold names, while
// the rest have faded bars. Stage colors are reserved for the service names.
ColumnLayout {
  id: chart

  property var report: null
  property var services: null

  readonly property bool hasLogin: report !== null && report.marks.login !== null
                                  && report.marks.login !== undefined
  // Stages a service can start in, for the colored-name legend.
  readonly property var unitStages: hasLogin ? ["initrd", "system", "after"] : ["initrd", "system"]
  readonly property bool untilLogin: Plasmoid.configuration.serviceRange === 0
                                     && report !== null && report.marks.login !== null
  readonly property real endMs: !report ? 0
    : untilLogin ? report.marks.login
    : (report.marks.finish || report.marks.login || 0)
  readonly property var rows: services && endMs > 0
    ? BootTime.buildWaterfall(services, { endMs: endMs, minMs: Plasmoid.configuration.serviceMinMs,
                                       sortBy: root.sortBy })
    : []
  // Times on the axis count from power on, like the headline. Monotonic
  // times count from the kernel start, so firmware and bootloader are added.
  readonly property real offsetMs: report ? report.segments[0].ms + report.segments[1].ms : 0
  // The axis starts a little before the earliest service, not at the kernel start.
  readonly property real fromMs: rows.length > 0
    ? Math.floor(Math.min.apply(null, rows.map(r => r.startMs)) / 100) * 100 : 0
  readonly property real spanMs: Math.max(1, endMs - fromMs)
  readonly property real loginMs: report && report.marks.login !== null ? report.marks.login : -1

  readonly property int rowHeight: Math.ceil(smallMetrics.height) + 4
  readonly property real rowWidth: width
  readonly property real nameWidth: Math.min(rowWidth * 0.38, Kirigami.Units.gridUnit * 12)
  readonly property real timeWidth: timeMetrics.width + Kirigami.Units.smallSpacing
  readonly property real plotX: nameWidth + Kirigami.Units.smallSpacing
  readonly property real plotWidth: Math.max(1, rowWidth - plotX - timeWidth - Kirigami.Units.smallSpacing)
  readonly property var ticks: BootTime.axisTicks(offsetMs + fromMs, offsetMs + endMs, plotWidth,
                                                  Kirigami.Units.gridUnit * 2.5)

  // Solid bars for units on the critical chain; faded bars for the rest.
  readonly property color criticalColor: Kirigami.Theme.textColor
  readonly property color quietColor: Qt.rgba(Kirigami.Theme.textColor.r, Kirigami.Theme.textColor.g,
                                              Kirigami.Theme.textColor.b, 0.35)
  readonly property color lineColor: Qt.rgba(Kirigami.Theme.textColor.r, Kirigami.Theme.textColor.g,
                                             Kirigami.Theme.textColor.b, 0.1)

  // x of a moment on the plot (ms since the kernel started).
  function xOf(ms) {
    return plotX + plotWidth * (Math.min(Math.max(ms, fromMs), endMs) - fromMs) / spanMs;
  }

  // Text color for a service, from the stage it started in.
  function stageTextColor(startMs) {
    return BootTime.stageColor(root.stageTextColors, BootTime.unitStage(startMs, chart.report))
           || Kirigami.Theme.textColor;
  }

  spacing: Kirigami.Units.smallSpacing

  FontMetrics {
    id: smallMetrics
    font: Kirigami.Theme.smallFont
  }
  TextMetrics {
    id: timeMetrics
    font: Kirigami.Theme.smallFont
    text: root.duration(888)
  }

  Kirigami.Heading {
    level: 5
    text: i18nc("@title", "Service start times")
    Layout.fillWidth: true
    wrapMode: Text.WordWrap
  }

  PlasmaComponents.Label {
    Layout.fillWidth: true
    visible: !chart.services
    text: chart.report && !chart.report.finished ? i18n("Service start times appear once startup has finished.")
      : root.servicesFailed ? i18n("Service timings are not available.")
      : i18n("Reading service timings…")
    font.pointSize: Kirigami.Theme.smallFont.pointSize
    opacity: 0.8
    wrapMode: Text.WordWrap
  }

  // Column headers, with the time axis over the bars.
  Item {
    Layout.fillWidth: true
    Layout.preferredHeight: smallMetrics.height
    visible: chart.rows.length > 0

    PlasmaComponents.Label {
      width: chart.nameWidth
      text: i18nc("@title:column", "Service")
      font.pointSize: Kirigami.Theme.smallFont.pointSize
      font.weight: Font.DemiBold
      elide: Text.ElideRight
    }
    Repeater {
      model: chart.ticks

      PlasmaComponents.Label {
        required property real modelData
        readonly property real at: chart.xOf(modelData - chart.offsetMs)
        x: Math.max(chart.plotX, Math.min(chart.plotX + chart.plotWidth - width, at - width / 2))
        text: i18nc("@label time axis, seconds since power on", "%1 s",
                    Number(modelData / 1000).toLocaleString(Qt.locale(), "f", modelData % 1000 === 0 ? 0 : 1))
        font.pointSize: Kirigami.Theme.smallFont.pointSize
        opacity: 0.8
      }
    }
    PlasmaComponents.Label {
      x: chart.rowWidth - width
      text: i18nc("@title:column duration", "Time")
      font.pointSize: Kirigami.Theme.smallFont.pointSize
      font.weight: Font.DemiBold
    }
  }

  // All rows; the detail page scrolls when they do not fit.
  Item {
    Layout.fillWidth: true
    Layout.preferredHeight: chart.rows.length * chart.rowHeight
    visible: chart.rows.length > 0

    Item {
      anchors.fill: parent

      // Grid lines at each tick.
      Repeater {
        model: chart.ticks

        Rectangle {
          required property real modelData
          x: Math.round(chart.xOf(modelData - chart.offsetMs))
          width: 1
          height: parent.height
          color: chart.lineColor
        }
      }

      Repeater {
        model: chart.rows

        Item {
          id: row

          required property var modelData
          required property int index
          readonly property string stage: BootTime.unitStage(modelData.startMs, chart.report)
          readonly property color textColor: chart.stageTextColor(modelData.startMs)

          y: index * chart.rowHeight
          width: parent.width
          height: chart.rowHeight

          Accessible.role: Accessible.ListItem
          Accessible.name: (modelData.critical
            ? i18nc("@info accessible row: unit, stage, start, duration", "%1, %2, started at %3, took %4, held up the login screen",
                    modelData.label, root.stageNames[row.stage], root.seconds(chart.offsetMs + modelData.startMs), root.duration(modelData.ms))
            : i18nc("@info accessible row: unit, stage, start, duration", "%1, %2, started at %3, took %4",
                    modelData.label, root.stageNames[row.stage], root.seconds(chart.offsetMs + modelData.startMs), root.duration(modelData.ms)))

          // Zebra stripes help the eye follow a row from name to bar.
          Rectangle {
            anchors.fill: parent
            visible: row.index % 2 === 1
            color: Qt.rgba(Kirigami.Theme.textColor.r, Kirigami.Theme.textColor.g, Kirigami.Theme.textColor.b, 0.05)
          }

          PlasmaComponents.Label {
            width: chart.nameWidth
            height: parent.height
            verticalAlignment: Text.AlignVCenter
            text: row.modelData.label
            color: row.textColor
            font.pointSize: Kirigami.Theme.smallFont.pointSize
            font.weight: row.modelData.critical ? Font.DemiBold : Font.Normal
            elide: Text.ElideRight
          }

          Rectangle {
            id: bar
            readonly property color fill: row.modelData.critical ? chart.criticalColor : chart.quietColor
            // A service still starting at the edge of the chart fades out
            // instead of ending, so its bar doesn't look finished.
            readonly property real fadeWidth: row.modelData.clipped ? Math.min(width, Kirigami.Units.gridUnit) : 0

            x: chart.xOf(row.modelData.startMs)
            width: Math.max(2, chart.xOf(row.modelData.endMs) - x)
            height: Math.round(chart.rowHeight * 0.5)
            anchors.verticalCenter: parent.verticalCenter
            radius: Math.min(2, width / 2)
            color: fadeWidth > 0 ? "transparent" : fill

            Rectangle {
              visible: bar.fadeWidth > 0
              width: parent.width - bar.fadeWidth
              height: parent.height
              radius: parent.radius
              color: bar.fill
            }
            Rectangle {
              visible: bar.fadeWidth > 0
              x: parent.width - bar.fadeWidth
              width: bar.fadeWidth
              height: parent.height
              gradient: Gradient {
                orientation: Gradient.Horizontal
                GradientStop { position: 0; color: bar.fill }
                GradientStop { position: 1; color: Qt.rgba(bar.fill.r, bar.fill.g, bar.fill.b, 0) }
              }
            }
          }

          PlasmaComponents.Label {
            anchors.right: parent.right
            height: parent.height
            verticalAlignment: Text.AlignVCenter
            text: root.duration(row.modelData.ms)
            color: row.textColor
            font.pointSize: Kirigami.Theme.smallFont.pointSize
            font.features: { "tnum": 1 }
          }

          HoverHandler {
            id: hover
          }

          QQC2.ToolTip.visible: hover.hovered
          QQC2.ToolTip.delay: Kirigami.Units.toolTipDelay
          QQC2.ToolTip.text: i18nc("@info:tooltip unit name, boot stage, start time, duration",
                                   "%1\n%2\nStarted at %3, took %4",
                                   modelData.name, root.stageNames[row.stage],
                                   root.seconds(chart.offsetMs + modelData.startMs),
                                   root.duration(modelData.ms))
        }
      }

      // Login screen marker, when the chart runs past it.
      Rectangle {
        visible: !chart.untilLogin && chart.loginMs > chart.fromMs
        x: Math.round(chart.xOf(chart.loginMs))
        width: 2
        height: parent.height
        color: Kirigami.Theme.textColor
        opacity: 0.7
      }
    }
  }

  // Legend. Color is never the only cue: each swatch is named.
  Flow {
    Layout.fillWidth: true
    visible: chart.rows.length > 0
    spacing: Kirigami.Units.largeSpacing

    RowLayout {
      spacing: Kirigami.Units.smallSpacing
      Rectangle {
        Layout.preferredWidth: Kirigami.Units.gridUnit * 0.6
        Layout.preferredHeight: Kirigami.Units.gridUnit * 0.6
        radius: 2
        color: chart.criticalColor
      }
      PlasmaComponents.Label {
        text: chart.loginMs >= 0
          ? i18nc("@label legend", "Held up the login screen")
          : i18nc("@label legend", "Held up startup")
        font.pointSize: Kirigami.Theme.smallFont.pointSize
      }
    }
    RowLayout {
      spacing: Kirigami.Units.smallSpacing
      Rectangle {
        Layout.preferredWidth: Kirigami.Units.gridUnit * 0.6
        Layout.preferredHeight: Kirigami.Units.gridUnit * 0.6
        radius: 2
        color: chart.quietColor
      }
      PlasmaComponents.Label {
        text: i18nc("@label legend", "Ran in parallel")
        font.pointSize: Kirigami.Theme.smallFont.pointSize
      }
    }
    RowLayout {
      visible: !chart.untilLogin && chart.loginMs > chart.fromMs
      spacing: Kirigami.Units.smallSpacing
      Rectangle {
        Layout.preferredWidth: 2
        Layout.preferredHeight: Kirigami.Units.gridUnit * 0.8
        color: Kirigami.Theme.textColor
        opacity: 0.7
      }
      PlasmaComponents.Label {
        text: i18nc("@label legend: the vertical line marks this moment", "Login screen (%1)",
                    root.seconds(chart.offsetMs + chart.loginMs))
        font.pointSize: Kirigami.Theme.smallFont.pointSize
      }
    }
  }

  // Service names have the color of the stage they started in.
  Flow {
    Layout.fillWidth: true
    visible: chart.rows.length > 0
    spacing: Kirigami.Units.largeSpacing

    PlasmaComponents.Label {
      text: i18nc("@label legend: colored service names", "Service names are colored by boot stage:")
      font.pointSize: Kirigami.Theme.smallFont.pointSize
      opacity: 0.8
    }
    Repeater {
      model: chart.unitStages

      PlasmaComponents.Label {
        required property string modelData
        text: root.stageNames[modelData]
        color: BootTime.stageColor(root.stageTextColors, modelData)
        font.pointSize: Kirigami.Theme.smallFont.pointSize
      }
    }
  }

  PlasmaComponents.Label {
    Layout.fillWidth: true
    visible: chart.rows.length > 0 && Plasmoid.configuration.serviceMinMs > 0
    text: i18n("Services shorter than %1 are hidden unless they held up the boot.",
               root.duration(Plasmoid.configuration.serviceMinMs))
    font.pointSize: Kirigami.Theme.smallFont.pointSize
    wrapMode: Text.WordWrap
    opacity: 0.7
  }
}
