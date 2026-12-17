// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Controls as QQC2
import org.kde.kcmutils as KCM
import org.kde.kirigami as Kirigami

KCM.SimpleKCM {
  property alias cfg_showHistory: showHistory.checked
  property alias cfg_historySize: historySize.value
  property string cfg_history

  Kirigami.FormLayout {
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
