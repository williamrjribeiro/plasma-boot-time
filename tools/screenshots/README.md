# Screenshots

Scripts that render the real widget with sample data, and capture the website. Run them from the repository root after changing the widget's UI or the site.

| Command | What it does |
|---|---|
| `make screenshots` or `bun tools/screenshots/shoot.ts` | Renders every scenario in `fixtures.ts` into `site/screenshots/` (see [Output](#output)), builds `og-image.png`, and re-encodes `docs/screenshot-settings.png` as `settings` |
| `bun tools/screenshots/shoot.ts detail-slow list-fast` | Renders only the named scenarios. `og-image.png` is rebuilt only when both `list-slow` and `list-fast` are rendered |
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
5. Encodes the web files (see Output).

## Output

Each scenario writes three files. The widget is grabbed at 2x.

| File | Format | Served to |
|---|---|---|
| `<name>.webp` | Lossless WebP, 2x | Screens with 2x pixel density, or more |
| `<name>-1x.webp` | Lossless WebP, half size | 1x screens |
| `<name>.png` | PNG, 2x | Browsers without WebP (fallback) |

All three are reduced to 256 colors without dithering first. On these flat UI colors that looks the same as full color (PSNR about 56 dB) and halves the size. WebP is then 25 to 30% smaller than the PNG. Lossy WebP was tested: it is larger and blurs text. `og-image.png` stays PNG only, because not every link-preview crawler reads WebP.

In `site/index.html` every screenshot is a `<picture>`:

```html
<picture>
  <source type="image/webp" srcset="screenshots/NAME-1x.webp 1x, screenshots/NAME.webp 2x">
  <img src="screenshots/NAME.png" width="HALF_WIDTH" height="HALF_HEIGHT" loading="lazy" decoding="async" alt="…">
</picture>
```

`width` and `height` are half the PNG's pixel size, so the page does not shift while images load. The hero is the exception: CSS enlarges it, so it uses `305w, 610w` with `sizes` instead of `1x, 2x`, and it is not lazy-loaded.

## Add or change a screenshot

Edit `SCENARIOS` in `fixtures.ts`. The key is the output file name. A scenario sets the live boot (`boot: "slow" | "fast"`, defined in `BOOTS`), the previous boots (`history`), and optionally `open`, `light`, or raw command output (`bootTxt`, `servicesTxt`) for error screens. For the error codes the widget understands, see `DiagError` in `package/contents/code/boottime.js`. If you add a file name, add a `<picture>` for it as shown in [Output](#output). If an image's size changes, update its `width` and `height`. The script prints each image's pixel size.

All data is made up. The site says so in its footer.
