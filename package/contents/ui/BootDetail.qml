// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

pragma ComponentBehavior: Bound

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.plasma.components as PlasmaComponents

import "../code/boottime.js" as BootTime

// The detail page of one boot: a back button, the boot at full size and when
// each service started. The running boot's timings are read once startup has
// finished, whether or not this page is open; earlier boots use the copy the
// widget saved for them.
ColumnLayout {
  id: page

  property string bootId
  // Space between the edge and the content, the same as in the list.
  property real inset: 0
  property int enterFocusReason: Qt.TabFocusReason
  property var boots: []
  property var liveReport: null
  property var liveServices: null
  property var savedServices: ({})
  property bool servicesFailed: false
  property string servicesError: ""
  property int sortBy: 0
  property int serviceMinMs: 0
  property var stageColors: []
  property var stageTextColors: []
  property var format: null
  signal back()
  signal servicesRequested()
  signal servicesRetryRequested()

  readonly property var entry: page.boots.find(e => e.id === page.bootId) ?? null
  readonly property bool isRunning: !!entry && entry.id === page.liveReport?.bootId
  // Saved timings for an earlier boot, or null when none were recorded.
  readonly property var stored: page.savedServices[page.bootId] ?? null
  // The waterfall reads a report-shaped object and parsed services, whether
  // they are the live ones or rebuilt from the saved boot.
  readonly property var chartReport: page.isRunning ? page.liveReport : BootTime.reportFromEntry(page.entry)
  readonly property var chartServices: page.isRunning ? page.liveServices : page.stored

  /**
   * Scrolls the detail `ScrollView` to `targetY`, clamped within valid bounds.
   *
   * @param {number} targetY
   * @returns {void}
   */
  function scrollTo(targetY) {
    const flickable = scroller.contentItem as Flickable;
    if (!flickable) {
      return;
    }
    const maxY = Math.max(0, flickable.contentHeight - flickable.height);
    flickable.contentY = Math.max(0, Math.min(targetY, maxY));
  }

  /**
   * Scrolls the detail `ScrollView` vertically by `delta` pixels.
   *
   * @param {number} delta
   * @returns {void}
   */
  function scrollBy(delta) {
    const flickable = scroller.contentItem as Flickable;
    if (!flickable) {
      return;
    }
    scrollTo(flickable.contentY + delta);
  }

  /**
   * Scrolls the detail `ScrollView` just enough to keep a keyboard-focused row visible.
   *
   * @param {Item|null} item
   * @returns {void}
   */
  function ensureItemVisible(item) {
    const flickable = scroller.contentItem as Flickable;
    if (!flickable || !item) {
      return;
    }
    const top = item.mapToItem(flickable.contentItem, 0, 0).y;
    const bottom = top + item.height;
    const margin = Kirigami.Units.largeSpacing;
    if (top - margin < flickable.contentY) {
      scrollTo(top - margin);
    } else if (bottom + margin > flickable.contentY + flickable.height) {
      scrollTo(bottom + margin - flickable.height);
    }
  }

  // The boot left the list (history cleared, for example): go back.
  onEntryChanged: if (!entry) Qt.callLater(page.back)

  Component.onCompleted: {
    if (isRunning) {
      page.servicesRequested();
    }
  }
  QQC2.StackView.onActivated: backButton.forceActiveFocus(page.enterFocusReason)

  // Standard Qt/KDE back keys (Escape, Backspace, Alt+Left / Alt+Right in RTL,
  // Back key) plus keyboard scrolling of the detail view.
  Keys.onPressed: event => {
    if (event.matches(StandardKey.Back) || event.key === Qt.Key_Escape || event.key === Qt.Key_Backspace) {
      page.back();
      event.accepted = true;
    } else if (event.key === Qt.Key_Down) {
      scrollBy(Kirigami.Units.gridUnit * 3);
      event.accepted = true;
    } else if (event.key === Qt.Key_Up) {
      scrollBy(-Kirigami.Units.gridUnit * 3);
      event.accepted = true;
    } else if (event.key === Qt.Key_PageDown) {
      scrollBy(Math.max(Kirigami.Units.gridUnit * 6, scroller.availableHeight * 0.9));
      event.accepted = true;
    } else if (event.key === Qt.Key_PageUp) {
      scrollBy(-Math.max(Kirigami.Units.gridUnit * 6, scroller.availableHeight * 0.9));
      event.accepted = true;
    } else if (event.key === Qt.Key_Home) {
      scrollTo(0);
      event.accepted = true;
    } else if (event.key === Qt.Key_End) {
      scrollTo(Infinity);
      event.accepted = true;
    }
  }

  // The mouse's back button too.
  TapHandler {
    acceptedButtons: Qt.BackButton
    onTapped: page.back()
  }

  spacing: Kirigami.Units.smallSpacing

  RowLayout {
    Layout.fillWidth: true
    spacing: Kirigami.Units.smallSpacing

    PlasmaComponents.ToolButton {
      id: backButton
      icon.name: page.LayoutMirroring.enabled ? "go-next" : "go-previous"
      text: i18nc("@action:button", "Back")
      display: PlasmaComponents.AbstractButton.IconOnly
      onClicked: page.back()
      Keys.onReturnPressed: event => { page.back(); event.accepted = true; }
      Keys.onEnterPressed: event => { page.back(); event.accepted = true; }

      PlasmaComponents.ToolTip.text: text
      PlasmaComponents.ToolTip.visible: hovered
      PlasmaComponents.ToolTip.delay: Kirigami.Units.toolTipDelay
    }

    ColumnLayout {
      Layout.fillWidth: true
      spacing: 0

      Kirigami.Heading {
        Layout.fillWidth: true
        level: 4
        text: page.isRunning ? i18nc("@title", "Current boot") : i18nc("@title", "Previous boot")
        elide: Text.ElideRight
      }
      PlasmaComponents.Label {
        Layout.fillWidth: true
        text: page.entry && page.format ? page.format.formatBootDate(page.entry.epoch) : ""
        font.pointSize: Kirigami.Theme.smallFont.pointSize
        opacity: 0.8
        elide: Text.ElideRight
      }
    }
  }

  Kirigami.Separator {
    Layout.fillWidth: true
  }

  PlasmaComponents.ScrollView {
    id: scroller

    Layout.fillWidth: true
    Layout.fillHeight: true
    contentWidth: availableWidth
    PlasmaComponents.ScrollBar.horizontal.policy: PlasmaComponents.ScrollBar.AlwaysOff

    ColumnLayout {
      x: page.inset
      width: scroller.availableWidth - 2 * page.inset
      spacing: Kirigami.Units.largeSpacing * 2

      BootSummary {
        Layout.fillWidth: true
        Layout.topMargin: Kirigami.Units.smallSpacing
        entry: page.entry
        live: page.isRunning ? page.liveReport : null
        stageColors: page.stageColors
        format: page.format
      }

      // Created only when this page opens: for the running boot while its
      // timings load, and for earlier boots when a saved copy exists.
      Loader {
        Layout.fillWidth: true
        active: !!page.entry && (page.isRunning || !!page.stored)
        asynchronous: true
        sourceComponent: ServiceWaterfall {
          report: page.chartReport
          services: page.chartServices
          failed: page.isRunning && page.servicesFailed
          errorCode: page.isRunning ? page.servicesError : ""
          canRetry: page.isRunning
          sortBy: page.sortBy
          minMs: page.serviceMinMs
          stageColors: page.stageColors
          stageTextColors: page.stageTextColors
          format: page.format
          onRowFocused: item => page.ensureItemVisible(item)
          onScrollBoundaryReached: delta => page.scrollBy(delta)
          onRetryRequested: page.servicesRetryRequested()
        }
      }

      // Boots saved before the widget kept service timings have none.
      ColumnLayout {
        Layout.fillWidth: true
        visible: !!page.entry && !page.isRunning && !page.stored
        spacing: Kirigami.Units.smallSpacing

        Kirigami.Heading {
          Layout.fillWidth: true
          level: 5
          text: i18nc("@title", "Service start times")
          wrapMode: Text.WordWrap
        }
        PlasmaComponents.Label {
          Layout.fillWidth: true
          text: i18n("Service start times were not saved for this boot.")
          wrapMode: Text.WordWrap
          opacity: 0.8
        }
      }
    }
  }
}
