# Boot Time

A KDE Plasma 6 desktop widget that shows how long your computer took to boot, split into its stages. It's made for **Garuda Linux** and other **Arch Linux** based systems.

| List (Dr460nized) | Details of the current boot |
|---|---|
| ![The list of boots on a dark Plasma theme](docs/screenshot-list-dark.png) | ![The details of the current boot, with service start times](docs/screenshot-detail-dark.png) |

_The older boots in these screenshots are partly sample data._

## What it shows

The widget opens on a **list of your last boots**, newest first. Click a boot (or select it with the keyboard and press Enter) to open its **details**. The back button, Escape, Backspace, Alt+Left or the mouse's back button returns to the list. Pages slide in and out; the animation follows Plasma's animation speed and is off when animations are turned off.

### The list

- **The current boot, at full size:** the time to the login screen, from pressing the power button to the moment the login screen started, and one bar split into the stages up to the login screen.
- **Up to four previous boots**, one thin bar each, all on one scale so you can spot when an update made booting slower. Each row shows its date and its time to the login screen, with the same stages as the big bar.
- **Every bar shows the stages up to the login screen, slowest stage first, with the same colors in the list and in the details.** Each stage keeps its color wherever it sits:

  | Stage | What happens |
  |---|---|
  | Firmware | UEFI/BIOS starts the hardware |
  | Bootloader | GRUB or systemd-boot loads the kernel |
  | Kernel | the Linux kernel starts the hardware drivers |
  | Early boot | the initramfs finds and mounts your disk |
  | System startup | systemd starts services until the login screen appears |

  Services still finishing after the login screen appeared are not a bar segment: the detail waterfall shows them past the login marker instead, and the note under the bar still reports when all services finished starting.

The list always fits the widget. In a panel, the widget shows the time to the login screen, and clicking it opens the list in a popup.

### Details

The details page shows one boot at full size, with the stages up to the login screen and their times, and when each service started:

| Previous boot | Brazilian Portuguese |
|---|---|
| ![The details of a previous boot](docs/screenshot-detail-previous.png) | ![The details of the current boot in Brazilian Portuguese](docs/screenshot-detail-pt_BR.png) |

Service start times are read once startup has finished and saved for your **last five boots**, so the details of earlier boots still show them. Boots saved before the widget kept service timings have no chart; their details say so and still show their stages.

### Service start times

A waterfall of the whole boot (its stages and the services systemd started), read like the Network tab of a browser's developer tools:

- **Boot stages first:** one row per stage that happened before the login screen, in boot order: Firmware, Bootloader, Kernel, Early boot and System startup. Each has a bar in its stage color on the shared timeline. Firmware, Bootloader and Kernel come from systemd's boot timestamps rather than from units, so they never had service rows; they are listed with their real durations. A stage of 0 ms, such as Early boot in a boot without an initramfs, is left out. **After login screen is not a stage row:** the services still starting then show that time directly, by crossing the login marker or starting to its right.
- **One row per service** follows across the whole boot, slowest first, with its name on the left and how long it took on the right, like the Network tab sorted by its Time column. With **Sort by: Date, in the order they started**, rows follow their start time instead.
- **Bars share one time axis**, counted from power on like the headline and spanning the whole boot to startup finished. Bars that overlap on the time axis ran at the same time. A vertical line marks the login screen when there was one: a bar that **crosses it** was still starting when the login screen appeared and finished later, and a bar that **starts to its right** began after the login screen. No service bar is cut at the marker.
- **A service bar that fades out** was still starting when startup finished (the right edge of the chart).
- **Solid service bars are on the critical path:** they form the chain that `systemd-analyze critical-chain` reports, and their names are bold. Faded service bars ran alongside without delaying it. Service bars stay neutral so their fill never looks like a stage color.
- **Service names and their times are colored by boot stage:** Early boot and System startup use the same stage colors as the stage rows and the stage bar at the top; services that start after the login marker use the green After login screen color. The legend names the colors, and each service row's tooltip and screen reader text name its stage.
- **Hover a row** to see the name (the full unit name for services), when it started and how long it took; service rows also name their stage.

Most services are not on the critical path: they started alongside others and finished before they were needed, so they did not change when the login screen appeared. The path is systemd's own dependency ordering (it calls it the critical chain), a good guide to what set the boot time rather than a measure of CPU or disk contention. systemd also reports it only for the main system, after it takes over from the initramfs; services that ran only inside the initramfs (Early boot) therefore have faded bars, even when they slowed the boot down.

### Settings

- **Boots in the list:** 1 to 5, default 5. **Clear History** forgets the saved boots and their service timings.
- **Service start times:** shown in every boot's details; timings are saved for the last five boots.
  - **Sort by:** duration, slowest first (default), or date, in the order they started.
  - **Hide services shorter than:** 150 ms by default. Services on the critical path are always shown.

![Widget settings](docs/screenshot-settings.png)

### Light theme

![The list of boots on a light Plasma theme](docs/screenshot-list-light.png)

## Requirements

- KDE Plasma 6 (tested on 6.8). It does not work on Plasma 5, such as Kubuntu 24.04 and older.
- `systemd` 253 or newer as PID 1 (provides both `systemctl` and `systemd-analyze`; installed by default on Arch Linux and Garuda Linux: `sudo pacman -S systemd`)
- UEFI firmware with GRUB or `systemd-boot` to see the Firmware and Bootloader stages. On Legacy BIOS, VMs or other bootloaders those two stages are hidden.

## Troubleshooting & system setup

- **`systemctl` or `systemd-analyze` not found:** Both tools come from the `systemd` package on Arch/Garuda (`sudo pacman -S systemd`). On some other distributions `systemd-analyze` is packaged separately. Click **Retry** (or press `F5`) once installed.
- **Not booted with systemd:** The widget reads timestamps from systemd's manager (`[ -d /run/systemd/system ]`). Systems using non-systemd init (such as OpenRC or runit) or unbooted containers cannot provide these timings.
- **Older `systemd` (< 253):** The service waterfall uses `systemd-analyze plot --json=short`, introduced in systemd 253 (RHEL 9 backports it to its systemd 252). Check your version with `systemd-analyze --version`.
- **Firmware and Bootloader stages are missing:** systemd reads firmware and bootloader timings from UEFI EFI variables populated by the bootloader (`systemd-boot` sets them automatically; GRUB requires UEFI mode and EFI boot-time support). Check what systemd sees with:
  ```sh
  systemctl show -p FirmwareTimestampMonotonic -p LoaderTimestampMonotonic
  ```
- **No "Login screen" marker or time:** The widget looks for `display-manager.service`. If you start Plasma from a TTY or use a custom login manager without that systemd alias, it falls back to total startup time. Check with `systemctl status display-manager.service`.
- **Stuck on "Still starting up…" / "Bootup is not yet finished":** A unit is still activating or hung during boot, preventing `FinishTimestampMonotonic` from being set. Inspect pending or failed units with:
  ```sh
  systemctl list-jobs
  systemctl --failed
  ```
- **No services shown in the waterfall:** Check **Hide services shorter than** in widget settings—if every non-critical service started faster than the threshold, lower it (or set it to `0 ms`). You can also test `systemd-analyze plot --json=short` directly in a terminal.
- **Inspecting older boots with `journalctl -b <boot_id>`:** Boot IDs in **Copy Boot Report** match `journalctl --list-boots`. To keep logs across reboots on Arch/Garuda, ensure `/etc/systemd/journald.conf` (or a drop-in under `/etc/systemd/journald.conf.d/`) has `Storage=persistent` (or that `/var/log/journal` exists):
  ```sh
  sudo mkdir -p /var/log/journal
  sudo systemctl restart systemd-journald
  ```

## Install

From Plasma: right-click the desktop, choose **Add or Manage Widgets**, then **Get New Widgets** → **Download New Plasma Widgets**, search for **Boot Time** and click **Install**. Its page on the KDE Store: <https://store.kde.org/p/2384996/>.

Or download `boot-time-<version>.plasmoid` from the [latest release](https://github.com/williamrjribeiro/plasma-boot-time/releases/latest) and install it:

<!-- x-release-please-start-version -->
```sh
kpackagetool6 -t Plasma/Applet -i boot-time-1.0.1.plasmoid
```
<!-- x-release-please-end -->

Or from source:

```sh
git clone https://github.com/williamrjribeiro/plasma-boot-time.git
cd plasma-boot-time
make install
```

Then right-click the desktop, choose **Add or Manage Widgets**, and drag **Boot Time** onto the desktop or a panel.

To remove it: `make uninstall`.

What changed in each version: [CHANGELOG.md](CHANGELOG.md).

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

When it loads, the widget runs one read-only command: `systemctl show` for the boot timestamps that systemd records on every boot. It checks again every few seconds until systemd reports that startup finished, then saves that boot in its own settings, keyed by the kernel's boot ID. At that point it also runs `systemd-analyze plot --json=short` and `systemd-analyze critical-chain` once, without waiting for you to open the details, and saves the service timings for the newest five boots. It needs no root access, no background service and no network. **Copy Boot Report** also reads `/etc/os-release`, `uname -r` and `systemctl --version`.

## Accessibility

- **Themes:** text uses the colors of your Plasma theme. The bar uses two color sets, one for light themes and one for dark themes, picked automatically. Both sets were checked for color-blind separation and contrast.
- **Color is never the only cue:** every stage has its name and time in the legend, the service legend names the stage colors, every service row names its stage in its tooltip and for screen readers, and services on the critical path have bold names and solid bars (also announced by screen readers). The light theme uses darker text shades so colored service names stay readable on white.
- **Keyboard:** Tab, Shift+Tab, Up/Down and Home/End move between boots (Space, Enter or the forward arrow opens one). In a boot's details, Up/Down, PageUp/PageDown and Home/End scroll the view, Tab enters the waterfall to inspect individual stages and services with their tooltips, and Escape, Backspace or Alt+Left (Alt+Right in RTL) goes back with focus returned to the boot you opened. Ctrl+C copies the boot report and F5/Ctrl+R refreshes.
- **Screen readers** get every stage and its time as text, each boot as text, and each service row as text.
- **Motion:** the page slide follows Plasma's animation speed setting, so turning animations off in System Settings turns it off here too.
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
- `package/contents/ui/`: the QML interface (`main.qml`; `FullView.qml` for list-to-detail navigation; `BootList.qml`, `BootDetail.qml`, `BootSummary.qml`, `StageBar.qml`, `ServiceWaterfall.qml`, `CompactView.qml`, `configGeneral.qml`).
- `tests/services-sample.txt`: real `systemd-analyze` output used by the tests.
- `docs/sample-report.md`: the reference boot report. A test compares `buildReport()` with it. After a deliberate format change, bump `REPORT_FORMAT` in `boottime.js` and run `UPDATE_SAMPLE=1 make test`.

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/#summary), as in Garuda Linux's projects. Code style is in `.editorconfig`.

### Releasing

Releases are automated with [release-please](https://github.com/googleapis/release-please) (`.github/workflows/release.yml`):

1. Every push to `main` updates an open pull request named `chore(main): release <version>`. It bumps the version in `package/metadata.json`, `site/index.html` and `README.md`, and adds a `CHANGELOG.md` section built from the commit messages.
2. The commit type picks the version: `fix:` and `perf:` give a patch release, `feat:` a minor one, and `feat!:` or a `BREAKING CHANGE:` footer a major one. `docs:`, `chore:`, `ci:`, `test:` and `refactor:` commits do not start a release and stay out of the changelog.
3. Merge that pull request to release. The workflow tags `v<version>`, publishes the GitHub release with the changelog section, builds the `.plasmoid`, attaches it and adds the install steps and its SHA-256 to the notes.

To release a specific version, add a `Release-As: 2.0.0` footer to a commit.

## License

[GPL-3.0-or-later](LICENSE)
