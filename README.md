# Boot Time

A KDE Plasma 6 desktop widget that shows how long your computer took to boot, split into its stages. It's made for **Garuda Linux** and other **Arch Linux** based systems.

| Dark theme (Dr460nized) | Light theme (Breeze Light) |
|---|---|
| ![Boot Time widget on a dark Plasma theme](docs/screenshot-dark.png) | ![Boot Time widget on a light Plasma theme](docs/screenshot-light.png) |

_The history rows in these screenshots use sample data._

## What it shows

- **Time to the login screen**, from pressing the power button to the moment the login screen started.
- **One bar split into stages**, sized by how long each took:

  | Stage | What happens |
  |---|---|
  | Firmware | UEFI/BIOS starts the hardware |
  | Bootloader | GRUB or systemd-boot loads the kernel |
  | Kernel | the Linux kernel starts the hardware drivers |
  | Early boot | the initramfs finds and mounts your disk |
  | System startup | systemd starts services until the login screen appears |
  | After login screen | services that were still starting after the login screen appeared |

- **History** of your last boots (2 to 30, default 10), so you can spot when an update made booting slower.

On the desktop the widget always shows the chart. In a panel it shows the time to the login screen, and clicking it opens the chart.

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

## How it works

When it loads, the widget runs one read-only command: `systemctl show` for the boot timestamps that systemd records on every boot. It needs no root access, no background service and no network. It checks again every few seconds until systemd reports that startup finished, then saves that boot in its own settings, keyed by the kernel's boot ID.

## Accessibility

- **Themes:** text uses the colors of your Plasma theme. The bar uses two color sets, one for light themes and one for dark themes, picked automatically. Both sets were checked for color-blind separation and contrast.
- **Color is never the only cue:** every stage has its name and time in the legend.
- **Screen readers** get every stage and its time as text.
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
- `package/contents/ui/`: the QML interface (`main.qml`, `FullView.qml`, `CompactView.qml`, `StageBar.qml`, `configGeneral.qml`).

Commits follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/#summary), as in Garuda Linux's projects. Code style is in `.editorconfig`.

## License

[GPL-3.0-or-later](LICENSE)
