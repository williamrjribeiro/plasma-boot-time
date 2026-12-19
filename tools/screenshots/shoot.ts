#!/usr/bin/env bun
// SPDX-License-Identifier: GPL-3.0-or-later
// Renders the real widget with sample data, offscreen, into site/screenshots/
// as lossless WebP (2x and 1x) with a PNG fallback.
// Usage: bun tools/screenshots/shoot.ts [--out DIR] [--keep] [SCENARIO...]
// See tools/screenshots/README.md.

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { bootText, LIVE_ID, SCENARIOS, servicesText, type Scenario } from "./fixtures";

const ROOT = resolve(import.meta.dir, "../..");
const PLUGIN_ID = "io.github.williamrjribeiro.boottime.demo";
const TIMEOUT_MS = 30_000;

function fail(message: string): never {
  console.error(`error: ${message}`);
  process.exit(1);
}

function has(command: string): boolean {
  return Bun.which(command) !== null;
}

/** Runs a command and returns its stdout; exits with its stderr on failure. */
function run(cmd: string[]): string {
  const p = Bun.spawnSync(cmd, { stdout: "pipe", stderr: "pipe" });
  if (p.exitCode !== 0) fail(`${cmd[0]} failed: ${p.stderr.toString().trim()}`);
  return p.stdout.toString();
}

/** Replaces `from` in `src`, failing loudly if the widget code no longer contains it. */
function patch(src: string, from: string, to: string): string {
  if (!src.includes(from)) fail(`package/contents/ui/main.qml no longer contains ${JSON.stringify(from)}; update shoot.ts`);
  return src.replaceAll(from, to);
}

/** Writes an isolated KDE config: theme, font and English formats. Never reads ~/.config. */
function writeConfig(dir: string, light: boolean) {
  const pick = (base: string, names: string[]) => names.find((n) => existsSync(join(base, n))) ?? names.at(-1)!;
  const schemes = "/usr/share/color-schemes";
  const scheme = pick(schemes, light ? ["BreezeLight.colors"] : ["Sweet.colors", "BreezeDark.colors"]);
  const plasmaTheme = pick("/usr/share/plasma/desktoptheme", light ? ["breeze-light"] : ["Dr460nized", "breeze-dark"]);
  const colors = existsSync(join(schemes, scheme)) ? readFileSync(join(schemes, scheme), "utf8") : "";
  const fira = run(["fc-list", "Fira Sans"]).trim() !== "";
  const font = fira ? "\n[General]\nfont=Fira Sans,10,-1,5,400,0,0,0,0,0,0,0,0,0,0,1\n" : "";
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "kdeglobals"), colors + font);
  writeFileSync(join(dir, "plasmarc"), `[Theme]\nname=${plasmaTheme}\n`);
  writeFileSync(join(dir, "plasma-localerc"), "[Formats]\nLANG=en_US.UTF-8\n");
}

/**
 * Copies the widget into `dataDir` under a demo plugin ID and makes it read the
 * fixture files instead of systemd, then grab itself to `out` at 2x and keep running.
 */
function writeDemoPackage(dataDir: string, fixtureDir: string, out: string, s: Scenario) {
  const pkg = join(dataDir, "plasma/plasmoids", PLUGIN_ID);
  cpSync(join(ROOT, "package"), pkg, { recursive: true });
  const metaPath = join(pkg, "metadata.json");
  const meta = JSON.parse(readFileSync(metaPath, "utf8"));
  meta.KPlugin.Id = PLUGIN_ID;
  writeFileSync(metaPath, JSON.stringify(meta, null, 2));

  writeFileSync(join(pkg, "contents/code/demo.js"), [
    ".pragma library",
    `var COMMAND = ${JSON.stringify(`cat '${fixtureDir}/boot.txt'`)};`,
    `var SERVICES_COMMAND = ${JSON.stringify(`cat '${fixtureDir}/services.txt'`)};`,
    `var HISTORY = ${JSON.stringify(JSON.stringify(s.history))};`,
    `var OPEN = ${!!s.open};`,
    `var BOOT_ID = ${JSON.stringify(LIVE_ID)};`,
    `var OUT = ${JSON.stringify(out)};`,
    "",
  ].join("\n"));

  const qmlPath = join(pkg, "contents/ui/main.qml");
  let qml = readFileSync(qmlPath, "utf8");
  qml = patch(qml, 'import "../code/boottime.js" as BootTime', 'import "../code/boottime.js" as BootTime\nimport "../code/demo.js" as Demo');
  qml = patch(qml, "BootTime.parseHistory(Plasmoid.configuration.history)", "BootTime.parseHistory(Demo.HISTORY)");
  qml = patch(qml, "BootTime.parseServiceStore(Plasmoid.configuration.serviceHistory)", 'BootTime.parseServiceStore("")');
  qml = patch(qml, "BootTime.SERVICES_COMMAND", "Demo.SERVICES_COMMAND");
  qml = patch(qml, "BootTime.COMMAND", "Demo.COMMAND");
  // The grab callback must come from the applet's own engine, so grab the applet
  // item (not the window) and paint the theme background behind it.
  qml = qml.replace(/\}\s*$/, `
  Rectangle { z: -1; anchors.fill: parent; color: Kirigami.Theme.backgroundColor }
  Timer {
    interval: 2500; running: true
    onTriggered: {
      const view = root.fullRepresentationItem;
      if (Demo.OPEN) {
        view.Window.window.height = 1150;
        view.listPage.opened(Demo.BOOT_ID, Qt.OtherFocusReason);
      }
      demoGrab.start();
    }
  }
  Timer {
    id: demoGrab; interval: 2000
    onTriggered: root.grabToImage(r => r.saveToFile(Demo.OUT), Qt.size(root.width * 2, root.height * 2))
  }
}
`);
  writeFileSync(qmlPath, qml);
}

/** Waits until `path` exists and its size stops changing. */
async function waitForFile(path: string, proc: { exitCode: number | null }): Promise<boolean> {
  let last = -1;
  for (const start = Date.now(); Date.now() - start < TIMEOUT_MS;) {
    await Bun.sleep(300);
    if (existsSync(path)) {
      const size = statSync(path).size;
      if (size > 0 && size === last) return true;
      last = size;
    } else if (proc.exitCode !== null) {
      return false;
    }
  }
  return false;
}

/** Trims the empty area, then adds a 32 px theme-colored margin and rounded corners. */
function frame(out: string) {
  const bg = run(["magick", out, "-format", "%[pixel:p{2,2}]", "info:"]).trim();
  run(["magick", out, "-fuzz", "2%", "-trim", "+repage", out]);
  run(["magick", out, "-bordercolor", bg, "-border", "32",
    "(", "+clone", "-alpha", "extract", "-draw", "fill black polygon 0,0 0,28 28,0 fill white circle 28,28 28,0",
    "(", "+clone", "-flip", ")", "-compose", "Multiply", "-composite",
    "(", "+clone", "-flop", ")", "-compose", "Multiply", "-composite", ")",
    "-alpha", "off", "-compose", "CopyOpacity", "-composite", out]);
}

async function shoot(name: string, s: Scenario, work: string, outDir: string) {
  const dir = join(work, name);
  const fixtures = join(dir, "fixture");
  const data = join(dir, "data");
  const config = join(dir, "config");
  const raw = join(dir, "raw.png");
  mkdirSync(fixtures, { recursive: true });
  writeFileSync(join(fixtures, "boot.txt"), bootText(s));
  writeFileSync(join(fixtures, "services.txt"), servicesText(s));
  writeDemoPackage(data, fixtures, raw, s);
  writeConfig(config, !!s.light);

  const cmd = ["plasmawindowed", PLUGIN_ID];
  const proc = Bun.spawn(process.env.DBUS_SESSION_BUS_ADDRESS ? cmd : ["dbus-run-session", "--", ...cmd], {
    env: {
      ...process.env,
      XDG_CONFIG_HOME: config,
      XDG_DATA_DIRS: `${data}:${process.env.XDG_DATA_DIRS ?? "/usr/local/share:/usr/share"}`,
      LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8", LANGUAGE: "en",
      QT_QPA_PLATFORM: "offscreen", QT_QPA_PLATFORMTHEME: "kde", QT_QUICK_BACKEND: "software",
      QT_FORCE_STDERR_LOGGING: "1",
    },
    stdout: "ignore",
    stderr: Bun.file(join(dir, "plasmawindowed.log")),
  });
  const ok = await waitForFile(raw, proc);
  proc.kill();
  await proc.exited;
  if (!ok) fail(`${name}: no image after ${TIMEOUT_MS / 1000} s; see ${join(dir, "plasmawindowed.log")} (run with --keep)`);

  const master = join(dir, "framed.png");
  cpSync(raw, master);
  frame(master);
  publish(master, outDir, name, true);
}

// Lossless WebP at maximum effort (quality 100 with lossless means "try hardest").
const WEBP = ["-strip", "-define", "webp:lossless=true", "-define", "webp:method=6", "-quality", "100"];
// 256 colors without dithering: on these flat UI colors it looks the same as the
// full-color image (PSNR about 56 dB) and compresses to less than half.
const PALETTE = ["-strip", "-dither", "None", "-colors", "256"];

/**
 * Writes the web files for one image from its full-color master: `<name>.png`
 * (fallback), `<name>.webp` (25-30% smaller), and for 2x images `<name>-1x.webp`
 * (half size, for 1x screens). Lossy WebP was tested: larger, and it blurs text.
 */
function publish(master: string, outDir: string, name: string, retina: boolean) {
  const base = join(outDir, name);
  run(["magick", master, ...PALETTE, `${base}.png`]);
  if (has("optipng")) run(["optipng", "-quiet", "-o2", `${base}.png`]);
  run(["magick", `${base}.png`, ...WEBP, `${base}.webp`]);
  if (retina) run(["magick", master, "-resize", "50%", ...PALETTE, ...WEBP, `${base}-1x.webp`]);
  const kb = (f: string) => `${Math.round(statSync(f).size / 1024)} KB`;
  const size = run(["magick", "identify", "-format", "%wx%h", `${base}.png`]);
  const webp1x = retina ? `, -1x.webp ${kb(`${base}-1x.webp`)}` : "";
  console.log(`${base}.png ${size}: png ${kb(`${base}.png`)}, webp ${kb(`${base}.webp`)}${webp1x}`);
}

/** 1200x630 card for social media links, built from the slow and fast lists. PNG only: not every crawler reads WebP. */
function ogImage(outDir: string, work: string) {
  // Prefer this run's full-color masters over the quantized PNGs in outDir.
  const source = (name: string) => [join(work, name, "framed.png"), join(outDir, `${name}.png`)].find(existsSync) ?? "";
  const slow = source("list-slow");
  const fast = source("list-fast");
  if (!existsSync(slow) || !existsSync(fast)) return;
  const bold = run(["fc-match", "-f", "%{file}", "Fira Sans:bold"]);
  const regular = run(["fc-match", "-f", "%{file}", "Fira Sans"]);
  const out = join(outDir, "og-image.png");
  run(["magick", "-size", "1200x630", "xc:#0e1018",
    "(", slow, "-resize", "x470", ")", "-geometry", "+400+80", "-composite",
    "(", fast, "-resize", "x470", ")", "-geometry", "+796+80", "-composite",
    "-fill", "#e8eaf2", "-font", bold, "-pointsize", "64", "-annotate", "+48+200", "Boot Time",
    "-fill", "#338ced", "-pointsize", "30", "-annotate", "+50+260", "See where your",
    "-annotate", "+50+300", "Linux boot time goes.",
    "-fill", "#a7abbd", "-font", regular, "-pointsize", "24", "-annotate", "+50+380", "A KDE Plasma 6 widget",
    "-annotate", "+50+414", "for Garuda and Arch Linux.",
    "-fill", "#e24d8b", "-pointsize", "22", "-annotate", "+50+500", "Slow: 48.6 s",
    "-fill", "#0aac23", "-annotate", "+200+500", "Fast: 6.3 s",
    "-depth", "8", ...PALETTE, out]);
  if (has("optipng")) run(["optipng", "-quiet", "-o2", out]);
  console.log(`${out} 1200x630`);
}

async function main() {
  const args = process.argv.slice(2);
  let outDir = join(ROOT, "site/screenshots");
  let keep = false;
  const names: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--keep") keep = true;
    else if (arg === "--out") outDir = resolve(args[++i] ?? fail("--out needs a directory"));
    else if (arg.startsWith("-")) fail(`unknown option ${arg}`);
    else names.push(arg);
  }
  const unknown = names.filter((n) => !(n in SCENARIOS));
  if (unknown.length) fail(`unknown scenario ${unknown.join(", ")}; known: ${Object.keys(SCENARIOS).join(", ")}`);
  for (const tool of ["plasmawindowed", "magick", "fc-list", "fc-match"]) {
    if (!has(tool)) fail(`${tool} not found (needs plasma-workspace, imagemagick and fontconfig)`);
  }

  mkdirSync(outDir, { recursive: true });
  const work = mkdtempSync(join(tmpdir(), "boottime-shots-"));
  try {
    for (const name of names.length ? names : Object.keys(SCENARIOS)) {
      await shoot(name, SCENARIOS[name]!, work, outDir);
    }
    ogImage(outDir, work);
    // The settings dialog is a real screenshot, not rendered here; only re-encode it.
    publish(join(ROOT, "docs/screenshot-settings.png"), outDir, "settings", false);
  } finally {
    if (keep) console.log(`work files kept in ${work}`);
    else rmSync(work, { recursive: true, force: true });
  }
}

await main();
