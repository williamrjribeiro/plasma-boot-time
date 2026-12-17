// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kcmutils as KCM
import org.kde.kirigami as Kirigami

KCM.SimpleKCM {
  property alias cfg_sortBy: sortBy.currentIndex
  property alias cfg_showHistory: showHistory.checked
  property alias cfg_historySize: historySize.value
  property alias cfg_showServices: showServices.checked
  property alias cfg_serviceRange: serviceRange.currentIndex
  property alias cfg_serviceMinMs: serviceMinMs.value
  property string cfg_history

  Kirigami.FormLayout {
    // Order matches BootTime.SORT_DURATION (0) and BootTime.SORT_DATE (1).
    QQC2.ComboBox {
      id: sortBy
      Kirigami.FormData.label: i18nc("@label:listbox", "Sort by:")
      model: [
        i18nc("@item:inlistbox sort charts by", "Duration"),
        i18nc("@item:inlistbox sort charts by", "Date")
      ]
    }

    QQC2.Label {
      Layout.fillWidth: true
      text: sortBy.currentIndex === 1
        ? i18n("Stages and services in the order they started, the newest boot first.")
        : i18n("The slowest stages, services and boots first.")
      font: Kirigami.Theme.smallFont
      wrapMode: Text.WordWrap
    }

    Kirigami.Separator {
      Kirigami.FormData.isSection: true
    }

    QQC2.CheckBox {
      id: showServices
      Kirigami.FormData.label: i18nc("@label:checkbox group", "Services:")
      text: i18nc("@option:check", "Show service start times")
    }

    QQC2.ComboBox {
      id: serviceRange
      Kirigami.FormData.label: i18nc("@label:listbox", "Time span:")
      enabled: showServices.checked
      model: [
        i18nc("@item:inlistbox time span of the service chart", "Until the login screen"),
        i18nc("@item:inlistbox time span of the service chart", "Until all services finished")
      ]
    }

    QQC2.SpinBox {
      id: serviceMinMs
      Kirigami.FormData.label: i18nc("@label:spinbox", "Hide services shorter than:")
      enabled: showServices.checked
      from: 0
      to: 2000
      stepSize: 10
      textFromValue: (value, locale) => i18nc("@item:valuesuffix milliseconds", "%1 ms", value)
      valueFromText: (text, locale) => parseInt(text) || 0
    }

    QQC2.Label {
      Layout.fillWidth: true
      enabled: showServices.checked
      text: i18n("Services that held up the boot are always shown.")
      font: Kirigami.Theme.smallFont
      wrapMode: Text.WordWrap
    }

    Kirigami.Separator {
      Kirigami.FormData.isSection: true
    }

    QQC2.CheckBox {
      id: showHistory
      Kirigami.FormData.label: i18nc("@label:checkbox group", "History:")
      text: i18nc("@option:check", "Show previous boots")
    }

    QQC2.SpinBox {
      id: historySize
      Kirigami.FormData.label: i18nc("@label:spinbox", "Boots to show:")
      enabled: showHistory.checked
      from: 2
      to: 30
    }

    QQC2.Button {
      icon.name: "edit-clear-history"
      text: i18nc("@action:button", "Clear History")
      enabled: cfg_history !== "" && cfg_history !== "[]"
      onClicked: cfg_history = "[]"
    }
  }
}
