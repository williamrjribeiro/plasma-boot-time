// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents

import "../code/boottime.js" as BootTime

// When each boot stage and service started and how long it took, as a
// waterfall like the Network tab of browser developer tools: one row per
// item, its name on the left, its duration on the right and a bar on a shared
// time axis in between. The boot stages come first (Firmware through System
// startup, up to the login screen), then the services across the whole boot
// (slowest first, or in start order). Bars that overlap on the time axis ran
// in parallel. A vertical line marks the login screen: service bars crossing
// it were still starting at login, and bars starting to its right began after
// login. Shown on a boot's detail page, with the live timings for the running
// boot or the saved ones for an earlier boot.
// Bars never use a stage color: services on the critical path (the chain that
// set when the boot target was reached) have solid text-colored bars and bold
// names, while the rest have faded bars. Stage colors are for service names.
ColumnLayout {
  id: chart

  property var report: null
  property var services: null
  property bool failed: false
  property string errorCode: ""
  property bool canRetry: false
  property int sortBy: 0
  property int minMs: 0
  property var stageColors: []
  property var stageTextColors: []
  property var format: null
  // Emitted when keyboard focus moves to a stage or service row so the parent
  // scroll view can keep it in view, or when pressing Up/Down at the chart edges.
  signal rowFocused(Item item)
  signal scrollBoundaryReached(real delta)
  signal retryRequested()

  // One row per boot stage before the login screen, in boot order, above the
  // service rows. After login screen is shown by the service bars instead.
  readonly property var stages: report ? BootTime.stageRows(report) : []
  readonly property real axisEndMs: report?.marks?.finish || report?.marks?.login || 0
  readonly property var rows: services && axisEndMs > 0
    ? BootTime.buildWaterfall(services, { endMs: axisEndMs, minMs: chart.minMs, sortBy: chart.sortBy })
    : []
  // Domain bounds for the shared timeline (kernel clock + power-on offset).
  readonly property var axis: BootTime.waterfallAxis(report, stages, rows)
  readonly property bool loaded: services !== null && stages.length > 0 && format !== null
  readonly property int totalRowCount: stages.length + rows.length
  // Active row index for roving keyboard focus across stages + services.
  property int focusedIndex: 0

  onTotalRowCountChanged: {
    if (totalRowCount > 0 && focusedIndex >= totalRowCount) {
      focusedIndex = totalRowCount - 1;
    } else if (totalRowCount === 0) {
      focusedIndex = 0;
    }
  }

  /**
   * Returns the stage or service row item at `flatIndex` across both repeaters.
   *
   * @param {number} flatIndex
   * @returns {Item|null}
   */
  function rowItemAt(flatIndex) {
    if (flatIndex < 0) {
      return null;
    }
    if (flatIndex < stageRepeater.count) {
      return stageRepeater.itemAt(flatIndex);
    }
    const serviceIndex = flatIndex - stageRepeater.count;
    return serviceIndex < serviceRepeater.count ? serviceRepeater.itemAt(serviceIndex) : null;
  }

  /**
   * Moves roving keyboard focus to `nextIndex` (clamped across stages and services).
   *
   * @param {number} nextIndex
   * @returns {void}
   */
  function moveFocus(nextIndex) {
    if (chart.totalRowCount <= 0) {
      return;
    }
    chart.focusedIndex = Math.max(0, Math.min(nextIndex, chart.totalRowCount - 1));
    if (rowsArea.activeFocus) {
      const target = rowItemAt(chart.focusedIndex);
      if (target) {
        target.forceActiveFocus(Qt.TabFocusReason);
      }
    }
  }

  readonly property int rowHeight: Math.ceil(smallMetrics.height) + 4
  // Height of the small "Services" header between the stage and service rows.
  readonly property real groupHeaderHeight: Math.ceil(smallMetrics.height) + Kirigami.Units.smallSpacing * 2
  readonly property real servicesY: stages.length * rowHeight
  readonly property real contentHeight: stages.length * rowHeight
    + (rows.length > 0 ? groupHeaderHeight + rows.length * rowHeight : 0)
  readonly property real rowWidth: width
  readonly property real nameWidth: Math.min(rowWidth * 0.38, Kirigami.Units.gridUnit * 12)
  readonly property real timeWidth: timeMetrics.width + Kirigami.Units.smallSpacing
  readonly property real plotX: nameWidth + Kirigami.Units.smallSpacing
  readonly property real plotWidth: Math.max(1, rowWidth - plotX - timeWidth - Kirigami.Units.smallSpacing)
  readonly property var ticks: BootTime.axisTicks(axis.offsetMs + axis.fromMs, axis.offsetMs + axis.endMs,
                                                  plotWidth, Kirigami.Units.gridUnit * 2.5)

  // Solid bars for units on the critical chain; faded bars for the rest.
  readonly property color criticalColor: Kirigami.Theme.textColor
  readonly property color quietColor: Qt.rgba(Kirigami.Theme.textColor.r, Kirigami.Theme.textColor.g,
                                              Kirigami.Theme.textColor.b, 0.35)
  readonly property color lineColor: Qt.rgba(Kirigami.Theme.textColor.r, Kirigami.Theme.textColor.g,
                                             Kirigami.Theme.textColor.b, 0.1)
  readonly property color zebraColor: Qt.rgba(Kirigami.Theme.textColor.r, Kirigami.Theme.textColor.g,
                                              Kirigami.Theme.textColor.b, 0.05)
  readonly property color focusFillColor: Qt.rgba(Kirigami.Theme.focusColor.r, Kirigami.Theme.focusColor.g,
                                                  Kirigami.Theme.focusColor.b, 0.12)

  /**
   * Projects a kernel-clock timestamp in milliseconds to an X coordinate on the plot.
   *
   * @param {number} ms
   * @returns {number}
   */
  function xOf(ms) {
    return plotX + plotWidth * BootTime.axisFraction(ms, axis.fromMs, axis.endMs);
  }

  /**
   * Returns the stage-colored text color for a service based on its start timestamp.
   *
   * @param {number} startMs
   * @returns {color}
   */
  function stageTextColor(startMs) {
    return BootTime.stageColor(chart.stageTextColors, BootTime.unitStage(startMs, chart.report))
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
    text: chart.format?.duration(888) ?? "888 ms"
  }

  Kirigami.Heading {
    level: 5
    text: i18nc("@title", "Service start times")
    Layout.fillWidth: true
    wrapMode: Text.WordWrap
  }

  PlasmaComponents.Label {
    Layout.fillWidth: true
    visible: !chart.loaded
    text: chart.report && !chart.report.finished
      ? i18n("Service start times appear once startup has finished. If this persists, run “systemctl list-jobs” to check for waiting units.")
      : chart.failed && chart.format ? chart.format.servicesErrorExplanation(chart.errorCode)
      : chart.services ? i18n("Service timings are not available.")
      : i18n("Reading service timings…")
    font.pointSize: Kirigami.Theme.smallFont.pointSize
    opacity: 0.8
    wrapMode: Text.WordWrap
  }

  PlasmaComponents.Button {
    visible: !chart.loaded && chart.failed && chart.canRetry
    icon.name: "view-refresh"
    text: i18nc("@action:button", "Retry")
    onClicked: chart.retryRequested()
    Keys.onReturnPressed: event => { chart.retryRequested(); event.accepted = true; }
    Keys.onEnterPressed: event => { chart.retryRequested(); event.accepted = true; }
  }

  // Column headers, with the time axis over the bars.
  Item {
    Layout.fillWidth: true
    Layout.preferredHeight: smallMetrics.height
    visible: chart.loaded

    PlasmaComponents.Label {
      width: chart.nameWidth
      text: i18nc("@title:column", "Boot stages")
      font.pointSize: Kirigami.Theme.smallFont.pointSize
      font.weight: Font.DemiBold
      elide: Text.ElideRight
    }
    Repeater {
      model: chart.ticks

      PlasmaComponents.Label {
        required property real modelData
        readonly property real at: chart.xOf(modelData - chart.axis.offsetMs)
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

  // All rows; the detail page scrolls when they do not fit. One Tab stop enters
  // the chart, and Up/Down/PageUp/PageDown/Home/End move roving focus across
  // the boot stages and service rows (showing each row's tooltip and screen
  // reader text without trapping Tab across dozens of rows).
  FocusScope {
    id: rowsArea

    Layout.fillWidth: true
    Layout.preferredHeight: chart.contentHeight
    visible: chart.loaded
    activeFocusOnTab: chart.loaded && chart.totalRowCount > 0

    Accessible.role: Accessible.List
    Accessible.name: i18nc("@title", "Service start times")

    Keys.onPressed: event => {
      if (event.key === Qt.Key_Up) {
        if (chart.focusedIndex > 0) {
          chart.moveFocus(chart.focusedIndex - 1);
        } else {
          chart.scrollBoundaryReached(-Kirigami.Units.gridUnit * 3);
        }
        event.accepted = true;
      } else if (event.key === Qt.Key_Down) {
        if (chart.focusedIndex + 1 < chart.totalRowCount) {
          chart.moveFocus(chart.focusedIndex + 1);
        } else {
          chart.scrollBoundaryReached(Kirigami.Units.gridUnit * 3);
        }
        event.accepted = true;
      } else if (event.key === Qt.Key_PageUp) {
        if (chart.focusedIndex > 0) {
          chart.moveFocus(chart.focusedIndex - 10);
        } else {
          chart.scrollBoundaryReached(-Kirigami.Units.gridUnit * 9);
        }
        event.accepted = true;
      } else if (event.key === Qt.Key_PageDown) {
        if (chart.focusedIndex + 1 < chart.totalRowCount) {
          chart.moveFocus(chart.focusedIndex + 10);
        } else {
          chart.scrollBoundaryReached(Kirigami.Units.gridUnit * 9);
        }
        event.accepted = true;
      } else if (event.key === Qt.Key_Home) {
        chart.moveFocus(0);
        chart.scrollBoundaryReached(-Kirigami.Units.gridUnit * 9);
        event.accepted = true;
      } else if (event.key === Qt.Key_End) {
        chart.moveFocus(chart.totalRowCount - 1);
        event.accepted = true;
      }
    }

    Item {
      anchors.fill: parent

      // Grid lines at each tick.
      Repeater {
        model: chart.ticks

        Rectangle {
          required property real modelData
          x: Math.round(chart.xOf(modelData - chart.axis.offsetMs))
          width: 1
          height: parent.height
          color: chart.lineColor
        }
      }

      // Boot stages: one bar each, in the stage's color, across the whole boot.
      Repeater {
        id: stageRepeater
        model: chart.loaded ? chart.stages : []

        Item {
          id: stageRow

          required property var modelData
          required property int index
          readonly property color textColor: BootTime.stageColor(chart.stageTextColors, modelData.key)
          readonly property bool keyboardFocused: stageRow.activeFocus

          focus: chart.focusedIndex === index
          onActiveFocusChanged: if (activeFocus) chart.rowFocused(stageRow)

          y: index * chart.rowHeight
          width: parent.width
          height: chart.rowHeight

          Accessible.role: Accessible.ListItem
          Accessible.name: i18nc("@info accessible row: boot stage, start, duration",
                                 "%1, started at %2, took %3", chart.format.stageNames[modelData.key],
                                 chart.format.seconds(chart.axis.offsetMs + modelData.startMs),
                                 chart.format.duration(modelData.ms))

          // Zebra stripes, like the service rows below.
          Rectangle {
            anchors.fill: parent
            visible: stageRow.index % 2 === 1 && !stageRow.keyboardFocused
            color: chart.zebraColor
          }

          // Keyboard focus highlight and border.
          Rectangle {
            anchors.fill: parent
            visible: stageRow.keyboardFocused
            radius: 2
            color: chart.focusFillColor
            border.width: 1
            border.color: Kirigami.Theme.focusColor
          }

          PlasmaComponents.Label {
            width: chart.nameWidth
            height: parent.height
            verticalAlignment: Text.AlignVCenter
            text: chart.format.stageNames[stageRow.modelData.key]
            color: stageRow.textColor
            font.pointSize: Kirigami.Theme.smallFont.pointSize
            font.weight: Font.DemiBold
            elide: Text.ElideRight
          }

          Rectangle {
            x: chart.xOf(stageRow.modelData.startMs)
            width: Math.max(2, chart.xOf(stageRow.modelData.endMs) - x)
            height: Math.round(chart.rowHeight * 0.5)
            anchors.verticalCenter: parent.verticalCenter
            radius: Math.min(2, width / 2)
            color: BootTime.stageColor(chart.stageColors, stageRow.modelData.key)
          }

          PlasmaComponents.Label {
            anchors.right: parent.right
            height: parent.height
            verticalAlignment: Text.AlignVCenter
            text: chart.format.duration(stageRow.modelData.ms)
            color: stageRow.textColor
            font.pointSize: Kirigami.Theme.smallFont.pointSize
            font.weight: Font.DemiBold
            font.features: { "tnum": 1 }
          }

          HoverHandler {
            id: stageHover
          }

          QQC2.ToolTip.visible: stageHover.hovered || stageRow.keyboardFocused
          QQC2.ToolTip.delay: stageRow.keyboardFocused ? 0 : Kirigami.Units.toolTipDelay
          QQC2.ToolTip.text: i18nc("@info:tooltip boot stage, start time, duration",
                                   "%1\nStarted at %2, took %3", chart.format.stageNames[stageRow.modelData.key],
                                   chart.format.seconds(chart.axis.offsetMs + stageRow.modelData.startMs),
                                   chart.format.duration(stageRow.modelData.ms))
        }
      }

      // Header between the stage rows and the service rows.
      PlasmaComponents.Label {
        visible: chart.rows.length > 0
        x: 0
        y: chart.servicesY + Kirigami.Units.smallSpacing
        text: i18nc("@title:column", "Services")
        font.pointSize: Kirigami.Theme.smallFont.pointSize
        font.weight: Font.DemiBold
        opacity: 0.85
      }

      Repeater {
        id: serviceRepeater
        model: chart.loaded ? chart.rows : []

        Item {
          id: row

          required property var modelData
          required property int index
          readonly property int flatIndex: chart.stages.length + index
          readonly property string stage: BootTime.unitStage(modelData.startMs, chart.report)
          readonly property color textColor: chart.stageTextColor(modelData.startMs)
          readonly property bool keyboardFocused: row.activeFocus

          focus: chart.focusedIndex === flatIndex
          onActiveFocusChanged: if (activeFocus) chart.rowFocused(row)

          y: chart.servicesY + chart.groupHeaderHeight + index * chart.rowHeight
          width: parent.width
          height: chart.rowHeight

          Accessible.role: Accessible.ListItem
          Accessible.name: (modelData.critical
            ? i18nc("@info accessible row: unit, stage, start, duration", "%1, %2, started at %3, took %4, on the critical path",
                    modelData.label, chart.format.stageNames[row.stage],
                    chart.format.seconds(chart.axis.offsetMs + modelData.startMs),
                    chart.format.duration(modelData.ms))
            : i18nc("@info accessible row: unit, stage, start, duration", "%1, %2, started at %3, took %4",
                    modelData.label, chart.format.stageNames[row.stage],
                    chart.format.seconds(chart.axis.offsetMs + modelData.startMs),
                    chart.format.duration(modelData.ms)))

          // Zebra stripes help the eye follow a row from name to bar.
          Rectangle {
            anchors.fill: parent
            visible: row.index % 2 === 1 && !row.keyboardFocused
            color: chart.zebraColor
          }

          // Keyboard focus highlight and border.
          Rectangle {
            anchors.fill: parent
            visible: row.keyboardFocused
            radius: 2
            color: chart.focusFillColor
            border.width: 1
            border.color: Kirigami.Theme.focusColor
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
            text: chart.format.duration(row.modelData.ms)
            color: row.textColor
            font.pointSize: Kirigami.Theme.smallFont.pointSize
            font.features: { "tnum": 1 }
          }

          HoverHandler {
            id: hover
          }

          QQC2.ToolTip.visible: hover.hovered || row.keyboardFocused
          QQC2.ToolTip.delay: row.keyboardFocused ? 0 : Kirigami.Units.toolTipDelay
          QQC2.ToolTip.text: i18nc("@info:tooltip unit name, boot stage, start time, duration",
                                   "%1\n%2\nStarted at %3, took %4",
                                   modelData.name, chart.format.stageNames[row.stage],
                                   chart.format.seconds(chart.axis.offsetMs + modelData.startMs),
                                   chart.format.duration(modelData.ms))
        }
      }

      // Login screen marker: services crossing it were still starting when
      // the login screen appeared; services starting to its right began later.
      Rectangle {
        visible: chart.axis.showLoginMarker
        x: Math.round(chart.xOf(chart.axis.loginMs))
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
    visible: chart.loaded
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
        text: i18nc("@label legend", "On the critical path")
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
      visible: chart.axis.showLoginMarker
      spacing: Kirigami.Units.smallSpacing
      Rectangle {
        Layout.preferredWidth: 2
        Layout.preferredHeight: Kirigami.Units.gridUnit * 0.8
        color: Kirigami.Theme.textColor
        opacity: 0.7
      }
      PlasmaComponents.Label {
        text: chart.format && chart.axis.showLoginMarker
          ? i18nc("@label legend: the vertical line marks this moment", "Login screen (%1)",
                  chart.format.seconds(chart.axis.offsetMs + chart.axis.loginMs))
          : ""
        font.pointSize: Kirigami.Theme.smallFont.pointSize
      }
    }
  }

  // Service names have the color of the stage they started in.
  Flow {
    Layout.fillWidth: true
    visible: chart.loaded
    spacing: Kirigami.Units.largeSpacing

    PlasmaComponents.Label {
      text: i18nc("@label legend: colored service names", "Service names are colored by boot stage:")
      font.pointSize: Kirigami.Theme.smallFont.pointSize
      opacity: 0.8
    }
    Repeater {
      model: chart.loaded ? chart.axis.unitStages : []

      PlasmaComponents.Label {
        required property string modelData
        text: chart.format ? chart.format.stageNames[modelData] : ""
        color: BootTime.stageColor(chart.stageTextColors, modelData) || Kirigami.Theme.textColor
        font.pointSize: Kirigami.Theme.smallFont.pointSize
      }
    }
  }

  PlasmaComponents.Label {
    Layout.fillWidth: true
    visible: chart.loaded && chart.rows.length === 0
    text: chart.format && chart.minMs > 0 && (chart.services?.units?.length ?? 0) > 0
      ? i18n("All services finished in under %1. Lower the threshold in widget settings to show them.",
             chart.format.duration(chart.minMs))
      : i18n("No service timings were recorded for this boot.")
    font.pointSize: Kirigami.Theme.smallFont.pointSize
    wrapMode: Text.WordWrap
    opacity: 0.8
  }

  PlasmaComponents.Label {
    Layout.fillWidth: true
    visible: chart.rows.length > 0 && chart.minMs > 0
    text: chart.format ? i18n("Services shorter than %1 are hidden unless they are on the critical path.",
                              chart.format.duration(chart.minMs)) : ""
    font.pointSize: Kirigami.Theme.smallFont.pointSize
    wrapMode: Text.WordWrap
    opacity: 0.7
  }
}
