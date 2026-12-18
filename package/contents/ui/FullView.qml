// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

pragma ComponentBehavior: Bound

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

  property var boots: []
  property var report: null
  property bool failed: false
  property string bootError: ""
  property var services: null
  property bool servicesFailed: false
  property string servicesError: ""
  property var savedServices: ({})
  property int sortBy: 0
  property int serviceMinMs: 0
  property var stageColors: []
  property var stageTextColors: []
  property bool inPanel: false
  property bool expanded: false
  property bool exporting: false
  property var format: null
  signal servicesRequested()
  signal servicesRetryRequested()
  signal copyReportRequested()
  signal refreshRequested()

  readonly property BootList listPage: BootList {
    boots: stack.boots
    liveReport: stack.report
    failed: stack.failed
    errorCode: stack.bootError
    stageColors: stack.stageColors
    format: stack.format
    onRetryRequested: stack.refreshRequested()
    onOpened: (bootId, focusReason) => stack.push(detailPage, {
      bootId: bootId,
      enterFocusReason: focusReason
    })
  }
  // Slide distance and direction: detail pages come in from the right, or
  // from the left in right-to-left languages.
  readonly property real enterX: mirrored ? -width : width
  readonly property real parallaxX: -enterX * 0.3
  readonly property int slideDuration: Kirigami.Units.longDuration * 1.5

  // Mirror bars and legends for right-to-left languages.
  LayoutMirroring.enabled: Qt.application.layoutDirection === Qt.RightToLeft
  LayoutMirroring.childrenInherit: true

  // Occupy only the height the visible boots need, growing automatically as
  // history entries appear or when font size, DPI, or width wrapping changes.
  // In a panel popup, expand on detail pages so the waterfall has room and
  // shrink back to the compact list height when returning.
  readonly property real listHeight: Math.ceil(listPage.implicitHeight)
  readonly property real detailHeight: Math.max(listHeight, Kirigami.Units.gridUnit * 24)

  implicitWidth: Kirigami.Units.gridUnit * 22
  implicitHeight: stack.inPanel && stack.depth > 1 ? detailHeight : listHeight

  Layout.minimumWidth: Kirigami.Units.gridUnit * 16
  Layout.preferredWidth: implicitWidth
  Layout.minimumHeight: listHeight
  Layout.preferredHeight: implicitHeight

  focus: true
  clip: true
  initialItem: listPage

  Component.onCompleted: listPage.focusCurrent(Qt.OtherFocusReason)

  // Standard Qt/KDE shortcuts for the widget view (no text fields to conflict with).
  Shortcut {
    sequences: [StandardKey.Copy]
    enabled: stack.visible && stack.report !== null && !stack.exporting
    onActivated: stack.copyReportRequested()
  }

  Shortcut {
    sequences: [StandardKey.Refresh]
    enabled: stack.visible
    onActivated: stack.refreshRequested()
  }

  // A panel popup opens on the list again next time, ready for keyboard input.
  onExpandedChanged: {
    if (!expanded && stack.depth > 1) {
      stack.pop(null, QQC2.StackView.Immediate);
    } else if (expanded && stack.depth === 1) {
      listPage.focusCurrent(Qt.TabFocusReason);
    }
  }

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
      boots: stack.boots
      liveReport: stack.report
      liveServices: stack.services
      savedServices: stack.savedServices
      servicesFailed: stack.servicesFailed
      servicesError: stack.servicesError
      sortBy: stack.sortBy
      serviceMinMs: stack.serviceMinMs
      stageColors: stack.stageColors
      stageTextColors: stack.stageTextColors
      format: stack.format
      onServicesRequested: stack.servicesRequested()
      onServicesRetryRequested: stack.servicesRetryRequested()
      onBack: {
        if (stack.depth > 1 && !stack.busy) {
          stack.pop();
        }
      }
    }
  }
}
