// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

import QtQuick
import QtQuick.Layouts
import org.kde.kirigami as Kirigami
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
  // Parsed per-service timings (BootTime.parseServices), read only when the
  // service waterfall is switched on and startup has finished.
  property var services: null
  property bool servicesFailed: false
  property int servicesRetries: 0
  readonly property bool wantServices: Plasmoid.configuration.showServices
  // How every chart is ordered: BootTime.SORT_DURATION or BootTime.SORT_DATE.
  readonly property int sortBy: Plasmoid.configuration.sortBy
  // The latest boots (as many as the settings ask for), in that order.
  readonly property var history: BootTime.sortBoots(BootTime.parseHistory(Plasmoid.configuration.history)
    .slice(0, Plasmoid.configuration.historySize), sortBy)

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

  function refreshServices() {
    if (wantServices && report && report.finished && !services) {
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

  onWantServicesChanged: refreshServices()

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
