// SPDX-License-Identifier: GPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 William R. J. Ribeiro

pragma ComponentBehavior: Bound

import QtQuick
import org.kde.kirigami as Kirigami
import org.kde.kquickcontrolsaddons as KQuickControlsAddons
import org.kde.notification
import org.kde.plasma.core as PlasmaCore
import org.kde.plasma.plasmoid
import org.kde.plasma.plasma5support as Plasma5Support

import "../code/boottime.js" as BootTime

PlasmoidItem {
  id: root

  readonly property int maxBootRetries: 5
  readonly property int maxServiceRetries: 3

  // Latest report from BootTime.computeReport(), or null before the first read.
  property var report: null
  property bool failed: false
  property string bootError: ""
  property int retries: 0
  // Parsed per-service timings (BootTime.parseServices) of the running boot.
  // Read once startup has finished (or taken from the saved copy after a
  // shell restart), and saved for the newest five boots.
  property var services: null
  property bool servicesFailed: false
  property string servicesError: ""
  property int servicesRetries: 0
  property bool servicesRequested: false
  property bool servicesLoading: false
  // True while "Copy Boot Report" reads the system details and unit timings.
  property bool exporting: false

  // Reactive projections over persisted configuration (native QML bindings).
  readonly property int sortBy: Plasmoid.configuration.sortBy
  readonly property int serviceMinMs: Plasmoid.configuration.serviceMinMs
  readonly property var savedHistory: BootTime.parseHistory(Plasmoid.configuration.history)
  // Service timings saved for the newest boots, keyed by boot ID.
  readonly property var savedServices: BootTime.parseServiceStore(Plasmoid.configuration.serviceHistory)
  // The boots in the list, newest first: the running boot and up to four
  // previous ones (as many as the settings ask for, five at most).
  readonly property var boots: BootTime.listBoots(savedHistory, report, Plasmoid.configuration.historySize)

  // Chart colors follow the active Plasma theme: a separate validated set
  // for light and dark backgrounds. All text uses the theme's own colors.
  readonly property bool darkTheme: BootTime.isDark(Kirigami.Theme.backgroundColor.r,
                                                    Kirigami.Theme.backgroundColor.g,
                                                    Kirigami.Theme.backgroundColor.b)
  readonly property var stageColors: darkTheme ? BootTime.PALETTE_DARK : BootTime.PALETTE_LIGHT
  // The same stage colors for text. The light theme uses darker shades so
  // service names stay readable on a white surface.
  readonly property var stageTextColors: darkTheme ? BootTime.PALETTE_DARK : BootTime.TEXT_PALETTE_LIGHT

  // Stateless, locale-aware presentation helpers passed explicitly to views.
  QtObject {
    id: formatter

    readonly property var stageNames: ({
      firmware: i18nc("@label boot stage: time spent in the UEFI/BIOS", "Firmware"),
      loader: i18nc("@label boot stage: time spent in GRUB or systemd-boot", "Bootloader"),
      kernel: i18nc("@label boot stage", "Kernel"),
      initrd: i18nc("@label boot stage: the initramfs", "Early boot"),
      system: i18nc("@label boot stage: services started until the login screen", "System startup"),
      after: i18nc("@label boot stage: services still starting after the login screen appeared",
                   "After login screen")
    })

    /**
     * Formats a Unix timestamp in seconds using the active Qt locale's short date-time format.
     *
     * @param {number} epoch
     * @returns {string}
     */
    function formatBootDate(epoch) {
      if (!epoch) {
        return "";
      }
      return Qt.formatDateTime(new Date(epoch * 1000), Qt.locale().dateTimeFormat(Locale.ShortFormat));
    }

    /**
     * Builds a screen-reader summary listing every stage name and duration.
     *
     * @param {Array<{ key: string, ms: number }>} parts
     * @returns {string}
     */
    function accessibleSummary(parts) {
      return parts.map(p => i18nc("@info:tooltip stage name and duration", "%1: %2",
                                  stageNames[p.key], seconds(p.ms))).join(", ");
    }

    /**
     * Formats a duration in milliseconds as localized seconds with one decimal place.
     *
     * @param {number} ms
     * @returns {string}
     */
    function seconds(ms) {
      return i18nc("@label duration in seconds, short unit", "%1 s",
                   Number(ms / 1000).toLocaleString(Qt.locale(), "f", 1));
    }

    /**
     * Formats a short duration as milliseconds below 1 s or seconds at/above 1 s.
     *
     * @param {number} ms
     * @returns {string}
     */
    function duration(ms) {
      if (ms < 1000) {
        return i18nc("@label duration in milliseconds, short unit", "%1 ms",
                     Math.round(ms).toLocaleString(Qt.locale(), "f", 0));
      }
      return seconds(ms);
    }

    /**
     * Returns localized troubleshooting guidance for a boot-timestamp diagnostic code.
     *
     * @param {string} code
     * @returns {string}
     */
    function bootErrorExplanation(code) {
      if (code === "no-systemctl") {
        return i18n("systemctl was not found. Install systemd (for example: sudo pacman -S systemd) and restart your system.");
      }
      if (code === "not-systemd") {
        return i18n("This system was not booted with systemd as init (PID 1). Boot Time requires systemd to read boot timestamps.");
      }
      if (code === "systemctl-failed") {
        return i18n("systemctl could not query systemd. Check that the system D-Bus is running, or test “systemctl show -p UserspaceTimestampMonotonic” in a terminal.");
      }
      return i18n("systemd did not report any boot timestamps. Check “systemctl status” in a terminal if this persists.");
    }

    /**
     * Returns localized troubleshooting guidance for a service-timing diagnostic code.
     *
     * @param {string} code
     * @returns {string}
     */
    function servicesErrorExplanation(code) {
      if (code === "no-systemd-analyze") {
        return i18n("systemd-analyze was not found. Install systemd (for example: sudo pacman -S systemd) or your distribution’s systemd-analyze package.");
      }
      if (code === "old-systemd") {
        return i18n("systemd 253 or newer is required for JSON service timings. Check your version with “systemd-analyze --version”.");
      }
      if (code === "boot-not-finished") {
        return i18n("systemd reports that startup has not finished yet. Run “systemctl list-jobs” in a terminal to see if a unit is still waiting.");
      }
      if (code === "analyze-failed") {
        return i18n("systemd-analyze plot failed. Run “systemd-analyze plot --json=short” in a terminal to inspect the error.");
      }
      return i18n("Service timings are not available.");
    }
  }

  /**
   * Persists boot history to widget configuration only when its serialized JSON changed.
   *
   * @param {Array<Object>} next
   * @param {Array<Object>} current
   * @returns {void}
   */
  function persistHistory(next, current) {
    const text = JSON.stringify(next);
    if (text !== JSON.stringify(current)) {
      Plasmoid.configuration.history = text;
    }
  }

  /**
   * Persists saved service timings to widget configuration only when serialized JSON changed.
   *
   * @param {Object.<string, Object>} next
   * @param {Object.<string, Object>} current
   * @returns {void}
   */
  function persistServiceStore(next, current) {
    const text = JSON.stringify(next);
    if (text !== JSON.stringify(current)) {
      Plasmoid.configuration.serviceHistory = text;
    }
  }

  /**
   * Executes the read-only systemd boot timestamp command.
   *
   * @returns {void}
   */
  function refresh() {
    executable.connectSource(BootTime.COMMAND);
  }

  /**
   * Resets boot-read error/retry state and immediately queries systemd again.
   *
   * @returns {void}
   */
  function retryBoot() {
    retryTimer.stop();
    retries = 0;
    failed = false;
    bootError = "";
    refresh();
  }

  /**
   * Marks service timings as requested (when the current boot's detail page opens)
   * and fetches them if startup has finished.
   *
   * @returns {void}
   */
  function requestServices() {
    servicesRequested = true;
    refreshServices();
  }

  /**
   * Resets service-timing error/retry state and immediately queries `systemd-analyze`.
   *
   * @returns {void}
   */
  function retryServices() {
    servicesRetryTimer.stop();
    servicesRetries = 0;
    servicesFailed = false;
    servicesError = "";
    servicesLoading = false;
    servicesRequested = true;
    refreshServices();
  }

  /**
   * Retries boot timestamps and, when applicable, unloaded service timings.
   *
   * @returns {void}
   */
  function refreshAll() {
    retryBoot();
    if (report && report.finished && !services) {
      retryServices();
    }
  }

  /**
   * Launches `SERVICES_COMMAND` when requested, startup finished, and not already loaded/loading.
   *
   * @returns {void}
   */
  function refreshServices() {
    if (servicesRequested && report?.finished && !services && !servicesLoading) {
      servicesLoading = true;
      executable.connectSource(BootTime.SERVICES_COMMAND);
    }
  }

  /**
   * Processes stdout and exit status from `SERVICES_COMMAND`, scheduling retries
   * only for transient failures and persisting valid timings.
   *
   * @param {number} exitCode
   * @param {string} stdout
   * @returns {void}
   */
  function handleServicesOutput(exitCode, stdout) {
    const next = BootTime.parseServices(stdout);
    servicesFailed = exitCode !== 0 || !next.ok;
    if (servicesFailed) {
      servicesError = next.error || "analyze-failed";
      if (next.retryable && servicesRetries++ < maxServiceRetries) {
        servicesRetryTimer.start();
      }
      return;
    }
    servicesRetries = 0;
    servicesFailed = false;
    servicesError = "";
    services = next;
    const currentServices = savedServices;
    persistServiceStore(BootTime.recordBootServices(savedHistory, currentServices, report, next), currentServices);
  }

  /**
   * Starts reading fresh system metadata and unit timings to build and copy the
   * Markdown/CSV boot report to the clipboard.
   *
   * @returns {void}
   */
  function copyReport() {
    if (!report || exporting) {
      return;
    }
    exporting = true;
    executable.connectSource(BootTime.EXPORT_COMMAND);
  }

  /**
   * Builds the Markdown/CSV report from `EXPORT_COMMAND` output, writes it to
   * the clipboard, and sends a desktop notification.
   *
   * @param {string} stdout
   * @param {Object|null} currentReport
   * @param {Array<Object>} currentHistory
   * @returns {void}
   */
  function handleExportOutput(stdout, currentReport, currentHistory) {
    exporting = false;
    const markdown = BootTime.buildReport({
      version: Plasmoid.metaData.version,
      now: Math.floor(Date.now() / 1000),
      tzOffset: epoch => -new Date(epoch * 1000).getTimezoneOffset(),
      info: BootTime.parseReportInfo(stdout),
      report: currentReport,
      history: currentHistory,
      services: BootTime.parseServices(stdout)
    });
    clipboard.content = markdown;
    copiedNotification.sendEvent();
  }

  /**
   * Processes stdout and exit status from `COMMAND`, retrying transient failures
   * or unfinished boots and synchronizing persisted history and service stores.
   *
   * @param {number} exitCode
   * @param {string} stdout
   * @returns {void}
   */
  function handleOutput(exitCode, stdout) {
    const next = BootTime.computeReport(BootTime.parseKeyValues(stdout));
    failed = exitCode !== 0 || !next.ok;
    if (failed) {
      bootError = next.error || "systemctl-failed";
      // systemd may not answer yet right after login; retry transient errors only.
      if (next.retryable && retries++ < maxBootRetries) {
        retryTimer.start();
      }
      return;
    }
    retries = 0;
    bootError = "";
    report = next;
    if (!next.finished) {
      retryTimer.start();
      return;
    }
    const currentHistory = savedHistory;
    const currentServices = savedServices;
    const synced = BootTime.syncBootStores(currentHistory, currentServices, next);
    persistHistory(synced.history, currentHistory);
    persistServiceStore(synced.serviceStore, currentServices);
    // A shell restart in the same boot finds its timings already saved.
    if (!services && synced.cachedServices) {
      services = synced.cachedServices;
      servicesFailed = false;
      servicesRetries = 0;
    }
    // Read and save the running boot's timings even if its details are never
    // opened, so every boot in the list keeps its information.
    if (!services) {
      servicesRequested = true;
    }
    refreshServices();
  }

  Plasma5Support.DataSource {
    id: executable
    engine: "executable"
    connectedSources: []
    onNewData: (sourceName, data) => {
      disconnectSource(sourceName);
      if (sourceName === BootTime.SERVICES_COMMAND) {
        root.servicesLoading = false;
        root.handleServicesOutput(data["exit code"], data["stdout"]);
      } else if (sourceName === BootTime.EXPORT_COMMAND) {
        root.handleExportOutput(data["stdout"], root.report, root.savedHistory);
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
      return i18n("Login screen after %1", formatter.seconds(report.loginMs));
    }
    return report.totalMs !== null
      ? i18n("Started in %1", formatter.seconds(report.totalMs))
      : i18n("Still starting up…");
  }

  readonly property bool inPanel: Plasmoid.formFactor === PlasmaCore.Types.Horizontal
                                 || Plasmoid.formFactor === PlasmaCore.Types.Vertical

  // On the desktop (or in its own window) the chart is always shown; in a panel
  // a short label is shown and the chart opens in the popup.
  preferredRepresentation: inPanel ? compactRepresentation : fullRepresentation
  compactRepresentation: CompactView {
    report: root.report
    format: formatter
    accessibleName: root.toolTipMainText
    accessibleDescription: root.toolTipSubText
    onToggled: root.expanded = !root.expanded
  }
  fullRepresentation: FullView {
    boots: root.boots
    report: root.report
    failed: root.failed
    bootError: root.bootError
    services: root.services
    servicesFailed: root.servicesFailed
    servicesError: root.servicesError
    savedServices: root.savedServices
    sortBy: root.sortBy
    serviceMinMs: root.serviceMinMs
    stageColors: root.stageColors
    stageTextColors: root.stageTextColors
    inPanel: root.inPanel
    expanded: root.expanded
    exporting: root.exporting
    format: formatter
    onServicesRequested: root.requestServices()
    onServicesRetryRequested: root.retryServices()
    onCopyReportRequested: root.copyReport()
    onRefreshRequested: root.refreshAll()
  }
}
