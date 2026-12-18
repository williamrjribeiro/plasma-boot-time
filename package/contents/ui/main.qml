// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
import org.kde.kquickcontrolsaddons as KQuickControlsAddons
import org.kde.notification
import org.kde.plasma.core as PlasmaCore
import org.kde.plasma.plasmoid
import org.kde.plasma.plasma5support as Plasma5Support

import "../code/boottime.js" as BootTime

PlasmoidItem {
  id: root

  // Latest report from BootTime.computeReport(), or null before the first read.
  property var report: null
  property bool failed: false
  property int retries: 0
  // Parsed per-service timings (BootTime.parseServices) of the running boot.
  // Read lazily: only once the current boot's detail page asks for them and
  // startup has finished. Kept until the widget restarts.
  property var services: null
  property bool servicesFailed: false
  property int servicesRetries: 0
  property bool servicesRequested: false
  // True while "Copy Boot Report" reads the system details and unit timings.
  property bool exporting: false
  // Order of the service chart: BootTime.SORT_DURATION or BootTime.SORT_DATE.
  readonly property int sortBy: Plasmoid.configuration.sortBy
  // The boots in the list, newest first: the running boot and up to four
  // previous ones (as many as the settings ask for, five at most).
  readonly property var boots: BootTime.listBoots(BootTime.parseHistory(Plasmoid.configuration.history),
                                                  report, Plasmoid.configuration.historySize)

  // Chart colors follow the active Plasma theme: a separate validated set
  // for light and dark backgrounds. All text uses the theme's own colors.
  readonly property bool darkTheme: BootTime.isDark(Kirigami.Theme.backgroundColor.r,
                                                    Kirigami.Theme.backgroundColor.g,
                                                    Kirigami.Theme.backgroundColor.b)
  readonly property var stageColors: darkTheme ? BootTime.PALETTE_DARK : BootTime.PALETTE_LIGHT

  readonly property var stageNames: ({
    firmware: i18nc("@label boot stage: time spent in the UEFI/BIOS", "Firmware"),
    loader: i18nc("@label boot stage: time spent in GRUB or systemd-boot", "Bootloader"),
    kernel: i18nc("@label boot stage", "Kernel"),
    initrd: i18nc("@label boot stage: the initramfs", "Early boot"),
    system: i18nc("@label boot stage: services started until the login screen", "System startup"),
    after: i18nc("@label boot stage: services still starting after the login screen appeared",
                 "After login screen")
  })

  function formatBootDate(epoch) {
    if (!epoch) {
      return "";
    }
    return Qt.formatDateTime(new Date(epoch * 1000), Qt.locale().dateTimeFormat(Locale.ShortFormat));
  }

  // Screen readers get every stage as text, since the bars are only shapes.
  function accessibleSummary(parts) {
    return parts.map(p => i18nc("@info:tooltip stage name and duration", "%1: %2",
                                stageNames[p.key], seconds(p.ms))).join(", ");
  }

  function seconds(ms) {
    return i18nc("@label duration in seconds, short unit", "%1 s",
                 Number(ms / 1000).toLocaleString(Qt.locale(), "f", 1));
  }

  // Short durations, e.g. "229 ms" or "1.5 s".
  function duration(ms) {
    if (ms < 1000) {
      return i18nc("@label duration in milliseconds, short unit", "%1 ms", Math.round(ms).toLocaleString(Qt.locale(), "f", 0));
    }
    return seconds(ms);
  }

  function refresh() {
    executable.connectSource(BootTime.COMMAND);
  }

  // Called by the current boot's detail page.
  function requestServices() {
    servicesRequested = true;
    refreshServices();
  }

  function refreshServices() {
    if (servicesRequested && report && report.finished && !services) {
      executable.connectSource(BootTime.SERVICES_COMMAND);
    }
  }

  function handleServicesOutput(exitCode, stdout) {
    const next = BootTime.parseServices(stdout);
    servicesFailed = exitCode !== 0 || !next.ok;
    if (servicesFailed) {
      if (servicesRetries++ < 3) {
        servicesRetryTimer.start();
      }
      return;
    }
    services = next;
  }


  // Builds the boot report (Markdown with the data as CSV) and puts it on the
  // clipboard. Reads fresh unit timings, so it works with the waterfall off.
  function copyReport() {
    if (!report || exporting) {
      return;
    }
    exporting = true;
    executable.connectSource(BootTime.EXPORT_COMMAND);
  }

  function handleExportOutput(stdout) {
    exporting = false;
    const markdown = BootTime.buildReport({
      version: Plasmoid.metaData.version,
      now: Math.floor(Date.now() / 1000),
      tzOffset: epoch => -new Date(epoch * 1000).getTimezoneOffset(),
      info: BootTime.parseReportInfo(stdout),
      report: report,
      history: BootTime.parseHistory(Plasmoid.configuration.history),
      services: BootTime.parseServices(stdout)
    });
    clipboard.content = markdown;
    copiedNotification.sendEvent();
  }

  function handleOutput(exitCode, stdout) {
    const next = BootTime.computeReport(BootTime.parseKeyValues(stdout));
    failed = exitCode !== 0 || !next.ok;
    if (failed) {
      // systemd may not answer yet right after login; try a few more times.
      if (retries++ < 5) {
        retryTimer.start();
      }
      return;
    }
    report = next;
    if (!next.finished) {
      retryTimer.start();
      return;
    }
    refreshServices();
    if (next.bootId) {
      const saved = BootTime.parseHistory(Plasmoid.configuration.history);
      const merged = BootTime.mergeHistory(saved, BootTime.historyEntry(next), BootTime.MAX_HISTORY);
      Plasmoid.configuration.history = JSON.stringify(merged);
    }
  }

  Plasma5Support.DataSource {
    id: executable
    engine: "executable"
    connectedSources: []
    onNewData: (sourceName, data) => {
      disconnectSource(sourceName);
      if (sourceName === BootTime.SERVICES_COMMAND) {
        root.handleServicesOutput(data["exit code"], data["stdout"]);
      } else if (sourceName === BootTime.EXPORT_COMMAND) {
        root.handleExportOutput(data["stdout"]);
      } else {
        root.handleOutput(data["exit code"], data["stdout"]);
      }
    }
  }

  Timer {
    id: retryTimer
    interval: 5000
    onTriggered: root.refresh()
  }

  Timer {
    id: servicesRetryTimer
    interval: 5000
    onTriggered: root.refreshServices()
  }

  KQuickControlsAddons.Clipboard {
    id: clipboard
  }

  Notification {
    id: copiedNotification
    componentName: "plasma_workspace"
    eventId: "notification"
    iconName: "edit-copy"
    title: i18nc("@title widget name", "Boot Time")
    text: i18nc("@info notification", "Boot report copied to the clipboard.")
  }

  Plasmoid.contextualActions: [
    PlasmaCore.Action {
      text: i18nc("@action:inmenu", "Copy Boot Report")
      icon.name: "edit-copy"
      enabled: root.report !== null && !root.exporting
      onTriggered: root.copyReport()
    }
  ]

  Component.onCompleted: refresh()

  Plasmoid.icon: "chronometer"
  Plasmoid.backgroundHints: PlasmaCore.Types.DefaultBackground | PlasmaCore.Types.ConfigurableBackground

  toolTipMainText: i18nc("@title widget name", "Boot Time")
  toolTipSubText: {
    if (!report) {
      return failed ? i18n("Boot times are not available") : i18n("Reading boot times…");
    }
    if (report.loginMs !== null) {
      return i18n("Login screen after %1", seconds(report.loginMs));
    }
    return report.totalMs !== null ? i18n("Started in %1", seconds(report.totalMs)) : i18n("Still starting up…");
  }

  readonly property bool inPanel: Plasmoid.formFactor === PlasmaCore.Types.Horizontal
                                 || Plasmoid.formFactor === PlasmaCore.Types.Vertical

  // On the desktop (or in its own window) the chart is always shown; in a panel
  // a short label is shown and the chart opens in the popup.
  preferredRepresentation: inPanel ? compactRepresentation : fullRepresentation
  compactRepresentation: CompactView {}
  fullRepresentation: FullView {}
}
