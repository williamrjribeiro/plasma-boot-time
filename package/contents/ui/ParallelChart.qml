// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents
import org.kde.plasma.plasmoid

import "../code/boottime.js" as BootTime

// Which services ran at the same time during startup.
//
// A timeline packed into lanes, flame-graph style: the bottom lane is the
// critical chain, the units that one after another held up the login screen,
// in the color of their boot stage. Every other service is a gray block in
// the lowest free lane above it, so the height of the stack shows how much
// ran in parallel. A thin stage strip under the lanes uses the same colors
// and the same time scale as the main bar.
ColumnLayout {
  id: chart

  property var report: null
  property var parallel: null

  readonly property bool untilLogin: Plasmoid.configuration.parallelRange === 0
                                     && report !== null && report.marks.login !== null
  readonly property real endMs: !report ? 0
    : untilLogin ? report.marks.login
    : (report.marks.finish || report.marks.login || 0)
  readonly property int laneHeight: Math.ceil(smallMetrics.height) + 4
  readonly property int gap: 2
  // Blocks closer than this many pixels would touch, so they get separate lanes.
  readonly property real gapMs: plot.width > 0 ? endMs * 3 / plot.width : 0
  readonly property var timeline: parallel && endMs > 0
    ? BootTime.buildTimeline(parallel, { endMs: endMs, minMs: Plasmoid.configuration.parallelMinMs, gapMs: gapMs })
    : { bars: [], lanes: 0 }
  // The axis counts from power on, like the headline, so the numbers match.
  readonly property real offsetMs: report ? report.segments[0].ms + report.segments[1].ms : 0
  readonly property var criticalStages: {
    const keys = [];
    for (const b of timeline.bars) {
      const key = b.critical ? BootTime.stageAt(b.startMs, report.marks) : "";
      if (key && keys.indexOf(key) < 0) {
        keys.push(key);
      }
    }
    return keys.sort((a, b) => BootTime.STAGES.indexOf(a) - BootTime.STAGES.indexOf(b));
  }
  readonly property var slowCritical: BootTime.longest(timeline.bars, true, 3)
  readonly property int parallelCount: timeline.bars.filter(b => !b.critical).length
  readonly property color quietColor: Qt.rgba(Kirigami.Theme.textColor.r, Kirigami.Theme.textColor.g,
                                              Kirigami.Theme.textColor.b, 0.25)
  // Kernel, early boot, system startup, after login: the stages this chart spans.
  readonly property var stripParts: {
    if (!report) {
      return [];
    }
    const segs = report.segments.map(s => ({ key: s.key, ms: s.ms }));
    for (const s of segs) {
      if (s.key === "firmware" || s.key === "loader" || (untilLogin && s.key === "after")) {
        s.ms = 0;
      }
    }
    return BootTime.visibleSegments(segs);
  }

  spacing: Kirigami.Units.smallSpacing

  FontMetrics {
    id: smallMetrics
    font: Kirigami.Theme.smallFont
  }

  Kirigami.Heading {
    level: 5
    text: i18nc("@title", "Services starting in parallel")
    Layout.fillWidth: true
    wrapMode: Text.WordWrap
  }

  PlasmaComponents.Label {
    Layout.fillWidth: true
    visible: !chart.parallel
    text: root.parallelFailed ? i18n("Service timings are not available.") : i18n("Reading service timings…")
    font.pointSize: Kirigami.Theme.smallFont.pointSize
    opacity: 0.8
    wrapMode: Text.WordWrap
  }

  // The lanes. Lane 0 sits at the bottom, next to the stage strip.
  Item {
    id: plot

    Layout.fillWidth: true
    Layout.preferredHeight: chart.timeline.lanes * (chart.laneHeight + chart.gap)
    visible: chart.timeline.lanes > 0

    Accessible.role: Accessible.Chart
    Accessible.name: chart.accessibleSummary()

    function xOf(ms) {
      return chart.endMs > 0 ? width * Math.min(ms, chart.endMs) / chart.endMs : 0;
    }

    Repeater {
      model: chart.timeline.bars

      Rectangle {
        id: block

        required property var modelData
        readonly property color fill: modelData.critical
          ? root.stageColors[BootTime.STAGES.indexOf(BootTime.stageAt(modelData.startMs, chart.report.marks))]
          : chart.quietColor

        x: plot.xOf(modelData.startMs)
        // A 2px surface gap at the end keeps neighbours apart; tiny units stay visible.
        width: Math.max(2, plot.xOf(modelData.endMs) - x - chart.gap)
        y: (chart.timeline.lanes - 1 - modelData.lane) * (chart.laneHeight + chart.gap)
        height: chart.laneHeight
        radius: Math.min(3, width / 2)
        color: fill

        PlasmaComponents.Label {
          anchors.fill: parent
          anchors.leftMargin: 3
          anchors.rightMargin: 3
          verticalAlignment: Text.AlignVCenter
          text: block.modelData.label
          font.pointSize: Kirigami.Theme.smallFont.pointSize
          color: block.modelData.critical
            ? BootTime.readableOn(block.fill, Kirigami.Theme.textColor, Kirigami.Theme.backgroundColor)
            : Kirigami.Theme.textColor
          // Names are shown only where they fit whole; the tooltip has the rest.
          visible: implicitWidth <= width
        }

        HoverHandler {
          id: hover
        }

        QQC2.ToolTip.visible: hover.hovered
        QQC2.ToolTip.delay: Kirigami.Units.toolTipDelay
        QQC2.ToolTip.text: i18nc("@info:tooltip unit name, start time, duration",
                                 "%1\nStarted at %2, took %3",
                                 modelData.name, root.seconds(chart.offsetMs + modelData.startMs), root.duration(modelData.ms))
      }
    }

    // Login screen marker, when the chart runs past it.
    Rectangle {
      visible: !chart.untilLogin && !!chart.report && chart.report.marks.login !== null
      x: plot.xOf(chart.report ? chart.report.marks.login || 0 : 0)
      width: 1
      height: plot.height + chart.gap + stageStrip.height
      color: Kirigami.Theme.textColor
      opacity: 0.6
    }
  }

  StageBar {
    id: stageStrip

    Layout.fillWidth: true
    visible: plot.visible
    parts: chart.stripParts
    colors: root.stageColors
    scaleMs: chart.endMs
    barHeight: 4
    blockRadius: 2
    Accessible.ignored: true
  }

  // Time axis: start, login screen (when shown) and end.
  Item {
    Layout.fillWidth: true
    Layout.preferredHeight: smallMetrics.height
    visible: plot.visible

    PlasmaComponents.Label {
      anchors.left: parent.left
      text: root.seconds(chart.offsetMs)
      font.pointSize: Kirigami.Theme.smallFont.pointSize
      opacity: 0.8
    }
    PlasmaComponents.Label {
      id: loginTick
      readonly property real at: chart.report && chart.report.marks.login !== null
        ? plot.xOf(chart.report.marks.login) : 0
      visible: !chart.untilLogin && at > 0
      x: Math.max(0, Math.min(parent.width - width - endTick.width - Kirigami.Units.smallSpacing, at - width / 2))
      text: i18nc("@label time axis mark", "Login screen")
      font.pointSize: Kirigami.Theme.smallFont.pointSize
    }
    PlasmaComponents.Label {
      id: endTick
      anchors.right: parent.right
      text: chart.untilLogin
        ? i18nc("@label time axis end", "Login screen %1", root.seconds(chart.offsetMs + chart.endMs))
        : root.seconds(chart.offsetMs + chart.endMs)
      font.pointSize: Kirigami.Theme.smallFont.pointSize
      opacity: 0.8
    }
  }

  // Legend. Color is never the only cue: each swatch is named.
  Flow {
    Layout.fillWidth: true
    visible: plot.visible
    spacing: Kirigami.Units.largeSpacing

    RowLayout {
      spacing: Kirigami.Units.smallSpacing
      Row {
        spacing: 1
        Repeater {
          // The critical chain wears its stage colors: show the ones in use.
          model: chart.criticalStages
          Rectangle {
            required property string modelData
            width: Kirigami.Units.gridUnit * 0.3
            height: Kirigami.Units.gridUnit * 0.6
            radius: 1
            color: root.stageColors[BootTime.STAGES.indexOf(modelData)]
          }
        }
      }
      PlasmaComponents.Label {
        text: chart.report && chart.report.marks.login !== null
          ? i18nc("@label legend", "Held up the login screen")
          : i18nc("@label legend", "Held up startup")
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
        text: i18ncp("@label legend", "Ran alongside (%1 service)", "Ran alongside (%1 services)",
                     chart.parallelCount)
      }
    }
  }

  // The slowest links of the chain, as text: the names rarely fit on the blocks.
  PlasmaComponents.Label {
    Layout.fillWidth: true
    visible: plot.visible && chart.slowCritical.length > 0
    text: i18nc("@info followed by a list of the slowest services and their durations",
                "Slowest links: %1",
                chart.slowCritical.map(b => i18nc("@item unit name and duration", "%1 %2", b.label, root.duration(b.ms)))
                  .join(", "))
    font.pointSize: Kirigami.Theme.smallFont.pointSize
    wrapMode: Text.WordWrap
    opacity: 0.8
  }

  function accessibleSummary() {
    const chain = timeline.bars.filter(b => b.critical)
      .map(b => i18nc("@item unit name and duration", "%1 %2", b.label, root.duration(b.ms)));
    return i18np("Held up the boot, in order: %2. %1 other service ran alongside.",
                 "Held up the boot, in order: %2. %1 other services ran alongside.",
                 parallelCount, chain.join(", "));
  }
}
