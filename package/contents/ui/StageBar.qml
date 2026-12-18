// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

pragma ComponentBehavior: Bound

import QtQuick
import org.kde.kirigami as Kirigami

import "../code/boottime.js" as BootTime

// A horizontal bar split into one block per boot stage. Block widths are
// proportional to each stage's duration. Several bars can share one scale
// (scaleMs) so their lengths compare. Purely visual: no hover, no clicks.
Item {
  id: bar

  // [{ key, ms, slot }] from BootTime.visibleSegments()
  property var parts: []
  property var colors: []
  // Duration that spans the full width; defaults to this bar's own total.
  property real scaleMs: totalMs
  property real barHeight: Kirigami.Units.gridUnit * 1.5
  property real blockRadius: 4

  readonly property real totalMs: BootTime.sumMs(parts)
  readonly property int gap: 2

  implicitHeight: barHeight
  Accessible.role: Accessible.Chart
  Accessible.ignored: false

  Row {
    id: row

    readonly property real usableWidth: bar.scaleMs > 0
      ? Math.max(0, bar.width * Math.min(1, bar.totalMs / bar.scaleMs) - bar.gap * Math.max(0, bar.parts.length - 1))
      : 0

    width: bar.width
    height: bar.barHeight
    spacing: bar.gap

    Repeater {
      model: bar.parts

      Rectangle {
        required property var modelData

        width: bar.totalMs > 0 ? row.usableWidth * modelData.ms / bar.totalMs : 0
        height: bar.barHeight
        radius: Math.min(bar.blockRadius, width / 2)
        color: BootTime.stageColor(bar.colors, modelData.key)
      }
    }
  }
}
