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
        totalMs: finishTs > 0 ? usToMs(beforeKernel + finishTs) : null,
        // Stage boundaries counted from the moment the kernel started, in ms.
        // The service waterfall uses the same clock.
        marks: {
            initrd: initrdTs > 0 ? usToMs(initrdTs) : null,
            userspace: usToMs(userspace),
            login: hasDm ? usToMs(dmTs) : null,
            finish: finishTs > 0 ? usToMs(finishTs) : null
        }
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

// Same parts, slowest first. Each part keeps its slot, so its color follows
// the stage, not the position. Ties keep the boot order.
function slowestFirst(parts) {
    return parts.slice().sort(function (a, b) {
        return b.ms - a.ms || a.slot - b.slot;
    });
}

// Time to the login screen of a history entry, or its whole startup when
// there was no login screen.
function entryLoginMs(entry) {
    return entry.loginMs !== null && entry.loginMs !== undefined ? entry.loginMs : sumMs(entrySegments(entry));
}

// History entries, slowest boot first; ties keep the newest first.
function slowestBoots(list) {
    return list.slice().sort(function (a, b) {
        return entryLoginMs(b) - entryLoginMs(a) || (b.epoch || 0) - (a.epoch || 0);
    });
}

// The "Sort by" setting: by duration (slowest first) or by date (stages and
// services in the order they started, the newest boot first).
var SORT_DURATION = 0;
var SORT_DATE = 1;

function sortParts(parts, sortBy) {
    if (sortBy === SORT_DATE) {
        return parts.slice().sort(function (a, b) { return a.slot - b.slot; });
    }
    return slowestFirst(parts);
}

function sortBoots(list, sortBy) {
    if (sortBy === SORT_DATE) {
        return list.slice().sort(function (a, b) { return (b.epoch || 0) - (a.epoch || 0); });
    }
    return slowestBoots(list);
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

// ---------------------------------------------------------------------------
// Service waterfall: when each service started and how long it took.
//
// "systemd-analyze plot --json=short" lists every unit with the moment it
// started activating and the moment it became active (microseconds since the
// kernel started). "systemd-analyze critical-chain" names the units that,
// one after another, held up the login screen (or the default target when
// there is no display manager). Both are read-only and need no root.
var SERVICES_COMMAND =
    "systemd-analyze plot --json=short --no-legend || exit 1; echo;"
    + " if systemctl -q is-active display-manager.service;"
    + " then systemd-analyze critical-chain --no-pager display-manager.service;"
    + " else systemd-analyze critical-chain --no-pager; fi 2>/dev/null";

// Unit types that do work worth showing. Devices are shown only when they are
// on the critical chain (then their block is the wait for the disk). Targets,
// slices and scopes only mark states and are never drawn.
var UNIT_TYPES = /\.(service|mount|swap|socket|automount)$/;
var CRITICAL_ONLY_TYPES = /\.device$/;

// Returns { ok, units: [{ name, startMs, endMs }], chain: [unit names] }.
function parseServices(text) {
    var lines = String(text || "").split("\n");
    var list = null;
    var rest = 0;
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (line.charAt(0) === "[") {
            try {
                list = JSON.parse(line);
            } catch (e) {
                list = null;
            }
            rest = i + 1;
            break;
        }
    }
    if (!Array.isArray(list)) {
        return { ok: false, units: [], chain: [] };
    }
    var units = [];
    for (var j = 0; j < list.length; j++) {
        var u = list[j];
        if (!u || typeof u.name !== "string") {
            continue;
        }
        var start = toNumber(u.activating);
        if (!start) {
            continue;
        }
        var end = toNumber(u.activated) || toNumber(u.deactivating) || start;
        units.push({ name: u.name, startMs: start / 1000, endMs: Math.max(start, end) / 1000 });
    }
    var chain = [];
    for (var k = rest; k < lines.length; k++) {
        // Tree lines look like "  └─NetworkManager.service @1.633s +228ms".
        var m = lines[k].match(/([^\s\u2500-\u257f]+\.[a-z]+)(?=\s|$)/);
        if (m) {
            chain.push(m[1]);
        }
    }
    return { ok: true, units: units, chain: chain };
}

// "systemd-fsck@dev-disk-by\x2duuid-CDAD.service" -> "systemd-fsck@dev-disk-by-uuid-CDAD"
function unitLabel(name) {
    return String(name).replace(/\.service$/, "").replace(/\\x([0-9a-fA-F]{2})/g, function (_, hex) {
        return String.fromCharCode(parseInt(hex, 16));
    });
}

// Rows for the waterfall chart, one per unit, slowest first (like the
// Network tab of browser developer tools sorted by its Time column), or in
// the order they started.
//   opts.endMs  - right edge of the chart: the login screen or startup finished
//   opts.minMs  - hide units shorter than this, unless they are on the critical chain
//   opts.sortBy - SORT_DURATION (default) or SORT_DATE
// Returns [{ name, label, startMs, endMs, ms, critical, clipped }], where
// clipped means the unit was still starting at the right edge of the chart.
function buildWaterfall(parsed, opts) {
    var endMs = opts.endMs;
    var minMs = opts.minMs || 0;
    var critical = {};
    for (var c = 0; c < parsed.chain.length; c++) {
        critical[parsed.chain[c]] = true;
    }
    var rows = [];
    for (var i = 0; i < parsed.units.length; i++) {
        var u = parsed.units[i];
        var isCritical = critical[u.name] === true;
        var drawable = UNIT_TYPES.test(u.name) || (isCritical && CRITICAL_ONLY_TYPES.test(u.name));
        var ms = u.endMs - u.startMs;
        // Zero-length chain links (sockets, for example) only add empty rows.
        if (!drawable || u.startMs >= endMs || ms < 1 || (!isCritical && ms < minMs)) {
            continue;
        }
        rows.push({
            name: u.name,
            label: unitLabel(u.name),
            startMs: u.startMs,
            endMs: Math.min(u.endMs, endMs),
            ms: Math.round(ms),
            critical: isCritical,
            // 1 ms of slack: the chart edge is rounded to whole milliseconds.
            clipped: u.endMs > endMs + 1
        });
    }
    rows.sort(opts.sortBy === SORT_DATE
        ? function (a, b) { return a.startMs - b.startMs || b.ms - a.ms; }
        : function (a, b) { return b.ms - a.ms || a.startMs - b.startMs; });
    return rows;
}

// Round tick marks for a time axis from fromMs to toMs drawn widthPx wide,
// at least minGapPx apart. Returns the tick times in ms.
function axisTicks(fromMs, toMs, widthPx, minGapPx) {
    var span = toMs - fromMs;
    if (!(span > 0) || !(widthPx > 0)) {
        return [];
    }
    var steps = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 30000, 60000];
    var step = steps[steps.length - 1];
    for (var i = 0; i < steps.length; i++) {
        if (steps[i] * widthPx / span >= minGapPx) {
            step = steps[i];
            break;
        }
    }
    var ticks = [];
    for (var t = Math.ceil(fromMs / step) * step; t <= toMs; t += step) {
        ticks.push(t);
    }
    return ticks;
}
