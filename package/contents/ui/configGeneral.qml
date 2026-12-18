// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Controls as QQC2
import QtQuick.Layouts
import org.kde.kcmutils as KCM
import org.kde.kirigami as Kirigami

KCM.SimpleKCM {
  id: page

  property alias cfg_historySize: historySize.value
  property alias cfg_sortBy: sortBy.currentIndex
  property alias cfg_serviceMinMs: serviceMinMs.value
  property string cfg_history
  property string cfg_serviceHistory
  readonly property bool hasSavedData: (cfg_history !== "" && cfg_history !== "[]")
                                       || (cfg_serviceHistory !== "" && cfg_serviceHistory !== "{}")

  Kirigami.FormLayout {
    QQC2.SpinBox {
      id: historySize
      focus: true
      editable: true
      Kirigami.FormData.label: i18nc("@label:spinbox", "Boots in the list:")
      from: 1
      to: 5
    }

    QQC2.Button {
      icon.name: "edit-clear-history"
      text: i18nc("@action:button", "Clear History")
      enabled: page.hasSavedData
      onClicked: {
        page.cfg_history = "[]";
        page.cfg_serviceHistory = "{}";
        // Button disables right after clearing; keep keyboard focus in the form.
        historySize.forceActiveFocus(Qt.TabFocusReason);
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

    // Order: 0 = duration (slowest first); 1 = date (the order they started).
    QQC2.ComboBox {
      id: sortBy
      Kirigami.FormData.label: i18nc("@label:listbox", "Sort by:")
      model: [
        i18nc("@item:inlistbox sort services by", "Duration, slowest first"),
        i18nc("@item:inlistbox sort services by", "Date, in the order they started")
      ]
    }

    QQC2.SpinBox {
      id: serviceMinMs
      editable: true
      Kirigami.FormData.label: i18nc("@label:spinbox", "Hide services shorter than:")
      from: 0
      to: 2000
      stepSize: 10
      // Accept digits with an optional localized unit suffix so keyboard editing
      // updates the value immediately under org.kde.desktop's SpinBox style.
      validator: RegularExpressionValidator {
        regularExpression: /^\s*\d*(\s*[^\d\s]+)?\s*$/
      }
      textFromValue: (value, locale) => i18nc("@item:valuesuffix milliseconds", "%1 ms",
                                              Number(value).toLocaleString(locale, "f", 0))
      valueFromText: (text, locale) => {
        const digits = String(text).replace(/[^\d]/g, "");
        return digits.length > 0 ? parseInt(digits, 10) : 0;
      }

      // PageUp/PageDown jump in 100 ms steps across the 0..2000 ms range.
      Keys.onPressed: event => {
        if (event.key === Qt.Key_PageUp || event.key === Qt.Key_PageDown) {
          const step = event.key === Qt.Key_PageUp ? 100 : -100;
          const next = Math.max(serviceMinMs.from, Math.min(serviceMinMs.to, serviceMinMs.value + step));
          if (next !== serviceMinMs.value) {
            serviceMinMs.value = next;
            serviceMinMs.valueModified();
          }
          event.accepted = true;
        }
      }
    }

    QQC2.Label {
      Layout.fillWidth: true
      text: i18n("Services on the critical path are always shown.")
      font: Kirigami.Theme.smallFont
      wrapMode: Text.WordWrap
    }
  }
}
