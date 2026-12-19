# Screenshots

Scripts that render the real widget with sample data, and capture the website. Run them from the repository root after changing the widget's UI or the site.

| Command | What it does |
|---|---|
| `make screenshots` or `bun tools/screenshots/shoot.ts` | Renders every scenario in `fixtures.ts` into `site/screenshots/<name>.png`, then builds `og-image.png` |
| `bun tools/screenshots/shoot.ts detail-slow list-fast` | Renders only the named scenarios |
| `bun tools/screenshots/shoot.ts --out DIR` | Writes into `DIR` instead of `site/screenshots/` |
| `bun tools/screenshots/shoot.ts --keep …` | Keeps the work directory (demo package, fixtures, `plasmawindowed.log`) to debug a failed shot |
| `make site-preview` or `bun tools/screenshots/page.ts [--out DIR]` | Captures `site/index.html` full page: `desktop-dark.png`, `desktop-light.png`, `mobile-dark.png`. Prints the paths. Default output is a new temp directory |

Both scripts run offscreen: they open no window and need no display. A full run takes about a minute.

## Requirements

[Bun](https://bun.sh), Plasma 6 (`plasmawindowed`), ImageMagick 7 (`magick`) and fontconfig. `page.ts` also needs `qml6` and Qt WebEngine. `optipng` is used if installed. On Arch Linux / Garuda Linux:

```sh
sudo pacman -S bun plasma-workspace imagemagick fontconfig qt6-webengine optipng
```

## How `shoot.ts` works

For each scenario it:

1. Copies `package/` into a temp directory under the plugin ID `io.github.williamrjribeiro.boottime.demo`. The installed widget and your settings are not touched.
2. Patches the copy's `main.qml` so it reads the fake `systemctl` and `systemd-analyze` output from `fixtures.ts` and the history from the scenario, opens the detail page if `open` is set, and grabs itself to PNG at 2x. If the patch strings are no longer in `main.qml`, the script stops and names the missing string: update `writeDemoPackage()` to match.
3. Runs `plasmawindowed` with `QT_QPA_PLATFORM=offscreen`, an isolated `XDG_CONFIG_HOME` (dark: Sweet colors with the Dr460nized Plasma theme, falling back to Breeze Dark; light: Breeze Light), and English formats.
4. Trims the image, adds a 32 px margin in the theme color and rounded corners.

## Add or change a screenshot

Edit `SCENARIOS` in `fixtures.ts`. The key is the output file name. A scenario sets the live boot (`boot: "slow" | "fast"`, defined in `BOOTS`), the previous boots (`history`), and optionally `open`, `light`, or raw command output (`bootTxt`, `servicesTxt`) for error screens. For the error codes the widget understands, see `DiagError` in `package/contents/code/boottime.js`. If you add a file name, reference it in `site/index.html` with `width` and `height` set to half its pixel size, because the images are 2x.

All data is made up. The site says so in its footer.
