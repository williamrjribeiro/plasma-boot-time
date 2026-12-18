// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents

// List -> detail navigation. The list of boots is the first page; choosing
// a boot slides its detail page in from the trailing edge, and going back
// slides it out again. Animations follow Plasma's animation speed setting
// (none when animations are turned off).
PlasmaComponents.StackView {
  id: stack

  readonly property Item listPage: BootList {
    onOpened: bootId => stack.push(detailPage, { bootId: bootId })
  }
  // Slide distance and direction: detail pages come in from the right, or
  // from the left in right-to-left languages.
  readonly property real enterX: mirrored ? -width : width
  readonly property real parallaxX: -enterX * 0.3
  readonly property int slideDuration: Kirigami.Units.longDuration * 1.5

  // Mirror bars and legends for right-to-left languages.
  LayoutMirroring.enabled: Qt.application.layoutDirection === Qt.RightToLeft
  LayoutMirroring.childrenInherit: true

  // The list always fits; detail pages scroll inside the same space.
  Layout.minimumWidth: Kirigami.Units.gridUnit * 16
  Layout.preferredWidth: Kirigami.Units.gridUnit * 22
  Layout.minimumHeight: listPage.implicitHeight
  Layout.preferredHeight: Math.max(listPage.implicitHeight, Kirigami.Units.gridUnit * 26)

  clip: true
  initialItem: listPage

  pushEnter: Transition {
    NumberAnimation { property: "x"; from: stack.enterX; to: 0; duration: stack.slideDuration; easing.type: Easing.OutCubic }
  }
  pushExit: Transition {
    NumberAnimation { property: "x"; from: 0; to: stack.parallaxX; duration: stack.slideDuration; easing.type: Easing.OutCubic }
    NumberAnimation { property: "opacity"; from: 1; to: 0; duration: stack.slideDuration; easing.type: Easing.OutCubic }
  }
  popEnter: Transition {
    NumberAnimation { property: "x"; from: stack.parallaxX; to: 0; duration: stack.slideDuration; easing.type: Easing.OutCubic }
    NumberAnimation { property: "opacity"; from: 0; to: 1; duration: stack.slideDuration; easing.type: Easing.OutCubic }
  }
  popExit: Transition {
    NumberAnimation { property: "x"; from: 0; to: stack.enterX; duration: stack.slideDuration; easing.type: Easing.OutCubic }
  }

  Component {
    id: detailPage

    BootDetail {
      inset: stack.listPage.inset
      onBack: {
        if (stack.depth > 1 && !stack.busy) {
          stack.pop();
        }
      }
    }
  }

  // A panel popup opens on the list again next time.
  Connections {
    target: root
    function onExpandedChanged() {
      if (!root.expanded && stack.depth > 1) {
        stack.pop(null, QQC2.StackView.Immediate);
      }
    }
  }
}
