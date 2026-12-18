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

  property var report: null
  property var format: null
  property string accessibleName: ""
  property string accessibleDescription: ""
  signal toggled()

  readonly property bool vertical: Plasmoid.formFactor === PlasmaCore.Types.Vertical
  readonly property string valueText: {
    if (!compact.report || !compact.format) {
      return "–";
    }
    if (compact.report.loginMs !== null) {
      return compact.format.seconds(compact.report.loginMs);
    }
    return compact.report.totalMs !== null ? compact.format.seconds(compact.report.totalMs) : "…";
  }

  Layout.minimumWidth: vertical ? Kirigami.Units.iconSizes.small : layout.implicitWidth
  Layout.preferredWidth: Layout.minimumWidth

  hoverEnabled: true
  onClicked: compact.toggled()

  Accessible.role: Accessible.Button
  Accessible.name: compact.accessibleName
  Accessible.description: compact.accessibleDescription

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
