# Changelog

All notable changes to Boot Time. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/). [release-please](https://github.com/googleapis/release-please) writes new sections from the Conventional Commit messages; see "Releasing" in the README.

## [1.0.1] - 2026-12-19

The first public release.

### Added

- **Time to the login screen**, from pressing the power button, split into Firmware, Bootloader, Kernel, Early boot and System startup on one bar, slowest stage first. Each stage keeps its color everywhere.
- **The last five boots** in a list on one scale, so you can see when an update made booting slower. In a panel, the widget shows the time and opens the list in a popup.
- **Details of each boot:** a waterfall of the boot stages and the systemd units that started, like a browser's Network tab. Units on the critical path (`systemd-analyze critical-chain`) are solid and bold, a marker shows when the login screen appeared, and names are colored by boot stage. Service timings are saved for the last five boots.
- **Settings:** how many boots to list, sort the services by duration or by start time, and hide services shorter than a threshold (150 ms by default). Clear History forgets saved boots.
- **Copy Boot Report:** a Markdown report with every timing in one CSV block (format `boot-time-report/1`), for a bug report, a spreadsheet or an AI assistant. It is only written to the clipboard.
- **Diagnostics** that say what to install or check when `systemctl` or `systemd-analyze` is missing, systemd is too old, the system was not booted with systemd, or startup has not finished, with a Retry button (`F5`).
- **Keyboard navigation** in the widget and its settings, following Qt and KDE conventions.
- **Translations:** German, French, Spanish, Portuguese and Brazilian Portuguese.
- **Website** at <https://williamrjribeiro.github.io/plasma-boot-time/>.

### Requirements

- KDE Plasma 6 (tested on 6.8); not Plasma 5
- systemd 253 or newer, for the service waterfall
- UEFI with GRUB or systemd-boot, for the Firmware and Bootloader stages

[1.0.1]: https://github.com/williamrjribeiro/plasma-boot-time/releases/tag/v1.0.1
