#!/usr/bin/env bun
// SPDX-License-Identifier: GPL-3.0-or-later
// Captures full-page screenshots of site/index.html with QtWebEngine, offscreen.
// Usage: bun tools/screenshots/page.ts [--out DIR]   (default: a new temp dir)
// Writes desktop-dark.png and desktop-light.png (1280 px) and mobile-dark.png (390 px at 2x).

import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "../..");

// Loads the page at the given width, makes lazy images load, grows the window
// to the page height, then grabs it. Arguments: URL, width, output file.
const CAPTURE_QML = `
import QtQuick
import QtQuick.Window
import QtWebEngine

Window {
  id: win
  readonly property var args: Qt.application.arguments.slice(-3)
  width: Number(args[1]); height: 900; visible: true
  WebEngineView {
    id: view
    anchors.fill: parent
    url: win.args[0]
    onLoadingChanged: (info) => {
      if (info.status === WebEngineView.LoadSucceededStatus) {
        runJavaScript("document.documentElement.style.scrollbarWidth = 'none';"
          + "document.querySelectorAll('img').forEach(i => i.loading = 'eager');", () => settle.start());
      }
    }
  }
  Timer {
    id: settle; interval: 3000
    onTriggered: view.runJavaScript("document.documentElement.scrollHeight", h => { win.height = h; shot.start(); })
  }
  Timer { id: shot; interval: 1500; onTriggered: view.grabToImage(r => { r.saveToFile(win.args[2]); Qt.quit(); }) }
}
`;

const SHOTS = [
  { file: "desktop-dark.png", width: 1280, scheme: 0, scale: 1 },
  { file: "desktop-light.png", width: 1280, scheme: 1, scale: 1 },
  { file: "mobile-dark.png", width: 390, scheme: 0, scale: 2 },
];

const outIndex = process.argv.indexOf("--out");
const outDir = outIndex > 0 ? resolve(process.argv[outIndex + 1]!) : mkdtempSync(join(tmpdir(), "boottime-page-"));
mkdirSync(outDir, { recursive: true });
if (!Bun.which("qml6")) throw new Error("qml6 not found (needs qt6-declarative and qt6-webengine)");

const qml = join(outDir, "capture.qml");
writeFileSync(qml, CAPTURE_QML);
const url = `file://${join(ROOT, "site/index.html")}`;

for (const { file, width, scheme, scale } of SHOTS) {
  const out = join(outDir, file);
  const p = Bun.spawnSync(["qml6", qml, url, String(width), out], {
    env: {
      ...process.env,
      QT_QPA_PLATFORM: "offscreen",
      QT_SCALE_FACTOR: String(scale),
      // Blink's preferredColorScheme: 0 is dark, 1 is light.
      QTWEBENGINE_CHROMIUM_FLAGS: `--blink-settings=preferredColorScheme=${scheme}`,
    },
    stdout: "ignore",
    stderr: "pipe",
    timeout: 60_000,
  });
  if (!(await Bun.file(out).exists())) throw new Error(`${file} was not written: ${p.stderr.toString().trim()}`);
  console.log(out);
}
