.pragma library
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Pure helpers for the Boot Time widget: read systemd's boot timestamps,
// split them into boot stages and keep a short history of previous boots.
// No Qt or Plasma APIs are used here so the logic can be unit-tested with node.

// One shell command, read-only, no root needed. Prints KEY=VALUE lines.
// Monotonic timestamps are in microseconds. Firmware and loader values count
// backwards from the moment the kernel started (systemd's convention).
var COMMAND =
    "systemctl show -p FirmwareTimestampMonotonic -p LoaderTimestampMonotonic"
    + " -p InitRDTimestampMonotonic -p UserspaceTimestampMonotonic -p FinishTimestampMonotonic;"
    + " systemctl show display-manager.service -p Id -p ActiveEnterTimestampMonotonic 2>/dev/null | sed 's/^/DM/';"
    + " printf 'BootId=%s\\n' \"$(cat /proc/sys/kernel/random/boot_id)\";"
    + " awk '/^btime/ {print \"BootEpoch=\" $2}' /proc/stat";

// Stage order is fixed: it is the order of the bar segments and of the
// categorical color slots, so a stage always keeps its color.
var STAGES = ["firmware", "loader", "kernel", "initrd", "system", "after"];

// Boots kept in the stored history; the settings choose how many are shown.
var MAX_HISTORY = 30;

// Categorical slots 1-6, validated for colorblind separation and contrast
// (light on #ffffff, dark on the Sweet/Dr460nized surface #181b28).
var PALETTE_LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"];
var PALETTE_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23"];

function parseKeyValues(text) {
    var result = {};
    var lines = String(text || "").split("\n");
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        var eq = line.indexOf("=");
        if (eq <= 0) {
            continue;
        }
        result[line.slice(0, eq)] = line.slice(eq + 1);
    }
    return result;
}

function toNumber(value) {
    var n = Number(value);
    return isFinite(n) && n > 0 ? n : 0;
}

function usToMs(us) {
    return Math.max(0, Math.round(us / 1000));
}

// Turns the parsed command output into a report:
//   ok         - false when systemd gave no usable data
//   finished   - false while systemd is still starting services
//   segments   - [{ key, ms }] in STAGES order; stages with no data are 0
//   loginMs    - power-on to login screen, or null without a display manager
//   totalMs    - power-on to "startup finished", or null while still starting
function computeReport(kv) {
    var userspace = toNumber(kv.UserspaceTimestampMonotonic);
    if (!userspace) {
        return { ok: false, error: "no-data" };
    }
    var firmwareTs = toNumber(kv.FirmwareTimestampMonotonic);
    var loaderTs = toNumber(kv.LoaderTimestampMonotonic);
    var initrdTs = toNumber(kv.InitRDTimestampMonotonic);
    var finishTs = toNumber(kv.FinishTimestampMonotonic);
    var dmTs = toNumber(kv.DMActiveEnterTimestampMonotonic);
    var hasDm = dmTs > userspace;

    var firmware = firmwareTs > loaderTs ? firmwareTs - loaderTs : 0;
    var loader = loaderTs;
    var kernel = initrdTs > 0 ? initrdTs : userspace;
    var initrd = initrdTs > 0 ? userspace - initrdTs : 0;
    var system = hasDm ? dmTs - userspace : (finishTs > userspace ? finishTs - userspace : 0);
    var after = hasDm && finishTs > dmTs ? finishTs - dmTs : 0;
    var beforeKernel = firmware + loader;

    var values = [firmware, loader, kernel, initrd, system, after];
    var segments = [];
    for (var i = 0; i < STAGES.length; i++) {
        segments.push({ key: STAGES[i], ms: usToMs(values[i]) });
    }

    return {
        ok: true,
        finished: finishTs > 0,
        bootId: kv.BootId || "",
        bootEpoch: toNumber(kv.BootEpoch),
        displayManager: hasDm ? String(kv.DMId || "").replace(/\.service$/, "") : "",
        segments: segments,
        loginMs: hasDm ? usToMs(beforeKernel + dmTs) : null,
        totalMs: finishTs > 0 ? usToMs(beforeKernel + finishTs) : null
    };
}

function visibleSegments(segments) {
    var out = [];
    for (var i = 0; i < segments.length; i++) {
        if (segments[i].ms > 0) {
            out.push({ key: segments[i].key, ms: segments[i].ms, slot: STAGES.indexOf(segments[i].key) });
        }
    }
    return out;
}

function sumMs(segments) {
    var total = 0;
    for (var i = 0; i < segments.length; i++) {
        total += segments[i].ms;
    }
    return total;
}

// History entries are small: { id, epoch, loginMs, ms: [6 numbers] }.
function historyEntry(report) {
    var ms = [];
    for (var i = 0; i < report.segments.length; i++) {
        ms.push(report.segments[i].ms);
    }
    return { id: report.bootId, epoch: report.bootEpoch, loginMs: report.loginMs, ms: ms };
}

function isValidEntry(e) {
    return e && typeof e.id === "string" && e.id.length > 0
        && Array.isArray(e.ms) && e.ms.length === STAGES.length;
}

function parseHistory(text) {
    if (!text) {
        return [];
    }
    try {
        var list = JSON.parse(text);
        return Array.isArray(list) ? list.filter(isValidEntry) : [];
    } catch (e) {
        return [];
    }
}

// Adds or replaces the entry for this boot, newest first, capped at max.
function mergeHistory(list, entry, max) {
    var out = [];
    for (var i = 0; i < list.length; i++) {
        if (list[i].id !== entry.id) {
            out.push(list[i]);
        }
    }
    out.push(entry);
    out.sort(function (a, b) { return (b.epoch || 0) - (a.epoch || 0); });
    return out.slice(0, Math.max(1, max));
}

function entrySegments(entry) {
    var segs = [];
    for (var i = 0; i < STAGES.length; i++) {
        segs.push({ key: STAGES[i], ms: entry.ms[i] || 0 });
    }
    return segs;
}

// History rows chart the time to the login screen, so the "after login screen"
// stage is left out when the boot had a login screen.
function loginSegments(entry) {
    var segs = entrySegments(entry);
    if (entry.loginMs !== null && entry.loginMs !== undefined) {
        segs[STAGES.indexOf("after")].ms = 0;
    }
    return segs;
}

// Relative luminance of a Qt color's 0..1 channels; below 0.5 counts as dark.
function isDark(r, g, b) {
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 0.5;
}
