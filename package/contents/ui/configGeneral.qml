// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kcmutils as KCM
import org.kde.kirigami as Kirigami

KCM.SimpleKCM {
  property alias cfg_showHistory: showHistory.checked
  property alias cfg_historySize: historySize.value
  property alias cfg_showParallel: showParallel.checked
  property alias cfg_parallelRange: parallelRange.currentIndex
  property alias cfg_parallelMinMs: parallelMinMs.value
  property string cfg_history

  Kirigami.FormLayout {
    QQC2.CheckBox {
      id: showParallel
      Kirigami.FormData.label: i18nc("@label:checkbox group", "Services:")
      text: i18nc("@option:check", "Show services starting in parallel")
    }

    QQC2.ComboBox {
      id: parallelRange
      Kirigami.FormData.label: i18nc("@label:listbox", "Time span:")
      enabled: showParallel.checked
      model: [
        i18nc("@item:inlistbox time span of the parallel chart", "Until the login screen"),
        i18nc("@item:inlistbox time span of the parallel chart", "Until all services finished")
      ]
    }

    QQC2.SpinBox {
      id: parallelMinMs
      Kirigami.FormData.label: i18nc("@label:spinbox", "Hide services shorter than:")
      enabled: showParallel.checked
      from: 0
      to: 2000
      stepSize: 10
      textFromValue: (value, locale) => i18nc("@item:valuesuffix milliseconds", "%1 ms", value)
      valueFromText: (text, locale) => parseInt(text) || 0
    }

    QQC2.Label {
      Layout.fillWidth: true
      enabled: showParallel.checked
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
