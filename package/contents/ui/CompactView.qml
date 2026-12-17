// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents
import org.kde.plasma.core as PlasmaCore
import org.kde.plasma.plasmoid

// Panel view: icon plus the login-screen time. Clicking opens the full chart.
MouseArea {
  id: compact

  readonly property bool vertical: Plasmoid.formFactor === PlasmaCore.Types.Vertical
  readonly property string valueText: {
    if (!root.report) {
      return "–";
    }
    if (root.report.loginMs !== null) {
      return root.seconds(root.report.loginMs);
    }
    return root.report.totalMs !== null ? root.seconds(root.report.totalMs) : "…";
  }

  Layout.minimumWidth: vertical ? Kirigami.Units.iconSizes.small : layout.implicitWidth
  Layout.preferredWidth: Layout.minimumWidth

  hoverEnabled: true
  onClicked: root.expanded = !root.expanded

  Accessible.role: Accessible.Button
  Accessible.name: root.toolTipMainText
  Accessible.description: root.toolTipSubText

  RowLayout {
    id: layout
    anchors.fill: parent
    spacing: Kirigami.Units.smallSpacing

    Kirigami.Icon {
      Layout.fillHeight: true
      Layout.preferredWidth: height
      source: Plasmoid.icon
      active: compact.containsMouse
    }
    PlasmaComponents.Label {
      visible: !compact.vertical
      text: compact.valueText
      Layout.fillHeight: true
      verticalAlignment: Text.AlignVCenter
    }
  }
}
