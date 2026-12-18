// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kcmutils as KCM
import org.kde.kirigami as Kirigami

KCM.SimpleKCM {
  property alias cfg_historySize: historySize.value
  property alias cfg_sortBy: sortBy.currentIndex
  property alias cfg_serviceRange: serviceRange.currentIndex
  property alias cfg_serviceMinMs: serviceMinMs.value
  property string cfg_history
  property string cfg_serviceHistory
  readonly property bool hasSavedData: (cfg_history !== "" && cfg_history !== "[]")
                                       || (cfg_serviceHistory !== "" && cfg_serviceHistory !== "{}")

  Kirigami.FormLayout {
    QQC2.SpinBox {
      id: historySize
      Kirigami.FormData.label: i18nc("@label:spinbox", "Boots in the list:")
      from: 1
      to: 5
    }

    QQC2.Button {
      icon.name: "edit-clear-history"
      text: i18nc("@action:button", "Clear History")
      enabled: hasSavedData
      onClicked: {
        cfg_history = "[]";
        cfg_serviceHistory = "{}";
      }
    }

    Kirigami.Separator {
      Kirigami.FormData.isSection: true
      Kirigami.FormData.label: i18nc("@title:group", "Service Start Times")
    }

    QQC2.Label {
      Layout.fillWidth: true
      text: i18n("Shown in every boot's details. Service start times are saved for the last five boots.")
      font: Kirigami.Theme.smallFont
      wrapMode: Text.WordWrap
    }

    // Order matches BootTime.SORT_DURATION (0) and BootTime.SORT_DATE (1).
    QQC2.ComboBox {
      id: sortBy
      Kirigami.FormData.label: i18nc("@label:listbox", "Sort by:")
      model: [
        i18nc("@item:inlistbox sort services by", "Duration, slowest first"),
        i18nc("@item:inlistbox sort services by", "Date, in the order they started")
      ]
    }

    QQC2.ComboBox {
      id: serviceRange
      Kirigami.FormData.label: i18nc("@label:listbox", "Time span:")
      model: [
        i18nc("@item:inlistbox time span of the service chart", "Until the login screen"),
        i18nc("@item:inlistbox time span of the service chart", "Until all services finished")
      ]
    }

    QQC2.SpinBox {
      id: serviceMinMs
      Kirigami.FormData.label: i18nc("@label:spinbox", "Hide services shorter than:")
      from: 0
      to: 2000
      stepSize: 10
      textFromValue: (value, locale) => i18nc("@item:valuesuffix milliseconds", "%1 ms", value)
      valueFromText: (text, locale) => parseInt(text) || 0
    }

    QQC2.Label {
      Layout.fillWidth: true
      text: i18n("Services that held up the boot are always shown.")
      font: Kirigami.Theme.smallFont
      wrapMode: Text.WordWrap
    }
  }
}
