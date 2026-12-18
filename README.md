# Boot Time

A KDE Plasma 6 desktop widget that shows how long your computer took to boot, split into its stages. It's made for **Garuda Linux** and other **Arch Linux** based systems.

| Dark theme (Dr460nized) | Light theme (Breeze Light) |
|---|---|
| ![Boot Time widget on a dark Plasma theme](docs/screenshot-dark.png) | ![Boot Time widget on a light Plasma theme](docs/screenshot-light.png) |

_Some history rows in these screenshots use sample data._

## What it shows

- **Time to the login screen**, from pressing the power button to the moment the login screen started.
- **One bar split into stages**, sized by how long each took, slowest first by default (each stage keeps its color wherever it sits):

  | Stage | What happens |
  |---|---|
  | Firmware | UEFI/BIOS starts the hardware |
  | Bootloader | GRUB or systemd-boot loads the kernel |
  | Kernel | the Linux kernel starts the hardware drivers |
  | Early boot | the initramfs finds and mounts your disk |
  | System startup | systemd starts services until the login screen appears |
  | After login screen | services that were still starting after the login screen appeared |

- **History** of your last boots (2 to 30, default 10), slowest boot first by default, so you can spot when an update made booting slower. Each row shows its date.
- **Service start times** as a waterfall (optional, off by default; see below).

### Sort by

Every chart follows the **Sort by** setting:

- **Duration** (default): the slowest stage on the left, and the slowest service and boot at the top.
- **Date**: stages and services in the order they started, and the newest boot at the top. The service chart then reads like a classic waterfall, from top left to bottom right.

![Boot Time sorted by date](docs/screenshot-sort-by-date.png)

On the desktop the widget always shows the chart. In a panel it shows the time to the login screen, and clicking it opens the chart.

## Service start times

Turn this on in the widget's settings (**Services: Show service start times**). It adds a waterfall of the services systemd started during boot, read like the Network tab of a browser's developer tools:

| Until the login screen (default) | Until all services finished |
|---|---|
| ![Service start times, up to the login screen](docs/screenshot-services-dark.png) | ![Service start times, until startup finished](docs/screenshot-services-until-finished.png) |

- **One row per service**, slowest first, with its name on the left and how long it took on the right, like the Network tab sorted by its Time column. With **Sort by: Date**, rows follow their start time instead.
- **Bars share one time axis**, counted from power on like the headline. Bars that overlap on the time axis ran at the same time.
- **A bar that fades out** was still starting when the chart ends (at the login screen, by default).
- **Colored bars held up the login screen:** they form the critical chain that `systemd-analyze critical-chain` reports. Gray bars ran alongside without delaying it.
- **With "Until all services finished"**, a vertical line marks when the login screen appeared.
- **Hover a row** to see the full unit name, when it started and how long it took.

Settings:

- **Time span:** until the login screen, or until every service has finished starting.
- **Hide services shorter than:** 150 ms by default. Services on the critical chain are always shown. Long lists scroll.

systemd only reports the critical chain from the main system, after it takes over from the initramfs. Services that ran only inside the initramfs (Early boot) are therefore gray, even when they slowed the boot down.

![Widget settings](docs/screenshot-settings.png)

## Requirements

- KDE Plasma 6
- systemd (to read the boot timestamps)
- GRUB or systemd-boot to see the firmware and bootloader stages. With other bootloaders those two stages are hidden.

## Install

```sh
git clone <this repository>
cd plasma-boot-time
make install
```

Then right-click the desktop, choose **Add or Manage Widgets**, and drag **Boot Time** onto the desktop or a panel.

To remove it: `make uninstall`.

## Copy a boot report

Right-click the widget and choose **Copy Boot Report**. The widget puts a short Markdown report on the clipboard, with all its timings in one CSV block. Paste it into a spreadsheet, a bug report or an AI assistant to find out why your computer boots slowly.

- **The report is data only.** It has no advice. You decide what to ask, and what to change.
- **It always has the same sections, in the same order:** System, Latest boot, Critical chain, Columns, Stages, Notes and Data. The first line of the System table names the format version (`boot-time-report/1`), so tools can check it.
- **The CSV block** lists the six stages of every saved boot, and every unit of the latest boot that took 1 ms or more, measured from power on. The **Columns** section defines each column. Boot IDs use the same format as `journalctl --list-boots`, so `journalctl -b <boot_id>` opens that boot's log.
- **It is always in English,** so any tool or assistant can read it. The menu item and the notification are translated.
- **What it includes:** your operating system, kernel and systemd versions, unit names (which can include disk UUIDs, mount points and your user ID, such as `user@1000`) and boot times. It does not include your user name or host name. Read it before you share it.
- **It stays on your computer.** The widget only writes to the clipboard. Nothing is sent anywhere.

See [docs/sample-report.md](docs/sample-report.md) for a full example. The prose is wrapped at 80 columns and passes [markdownlint](https://github.com/DavidAnson/markdownlint), with long lines allowed only in tables and the CSV block.

## How it works

When it loads, the widget runs one read-only command: `systemctl show` for the boot timestamps that systemd records on every boot. When service start times are on, it also runs `systemd-analyze plot --json=short` and `systemd-analyze critical-chain` once startup has finished. It needs no root access, no background service and no network. It checks again every few seconds until systemd reports that startup finished, then saves that boot in its own settings, keyed by the kernel's boot ID. **Copy Boot Report** also reads `/etc/os-release`, `uname -r` and `systemctl --version`.

## Accessibility

- **Themes:** text uses the colors of your Plasma theme. The bar uses two color sets, one for light themes and one for dark themes, picked automatically. Both sets were checked for color-blind separation and contrast.
- **Color is never the only cue:** every stage has its name and time in the legend.
- **Screen readers** get every stage and its time as text, and each service row as text.
- **Languages:** all text can be translated, and numbers and dates follow your locale. The bars and legend should flip for right-to-left languages; that hasn't been tested yet.

## Translations

Translations use gettext, the standard for Plasma widgets, and are managed on Transifex like Garuda Linux's own applications (see `transifex.yml`). The widget currently includes Portuguese (Brazil), Portuguese, Spanish, German and French. These are first drafts and still need checking by native speakers.

To add or update a language:

1. Run `make pot` to refresh `package/translate/template.pot` and merge new strings into existing `.po` files.
2. Copy `template.pot` to `package/translate/<lang>.po` (for example `it.po`) and translate it.
3. Run `make install` to compile and test it. To preview a language: `LANGUAGE=it plasmawindowed io.github.williamrjribeiro.boottime`.

## Development

```sh
make test       # unit tests for the timing logic (needs node)
make run        # install and open the widget in its own window
make package    # build the .plasmoid file for the KDE Store
```

- `package/contents/code/boottime.js`: all timing logic, with no Qt dependencies, covered by `tests/`.
- `package/contents/ui/`: the QML interface (`main.qml`, `FullView.qml`, `CompactView.qml`, `StageBar.qml`, `ServiceWaterfall.qml`, `configGeneral.qml`).
- `tests/services-sample.txt`: real `systemd-analyze` output used by the tests.
- `docs/sample-report.md`: the reference boot report. A test compares `buildReport()` with it. After a deliberate format change, bump `REPORT_FORMAT` in `boottime.js` and run `UPDATE_SAMPLE=1 make test`.

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/#summary), as in Garuda Linux's projects. Code style is in `.editorconfig`.

## License

[GPL-3.0-or-later](LICENSE)
