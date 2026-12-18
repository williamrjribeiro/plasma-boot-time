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
// The same six hues, darkened for text on a light surface (at least 5:1
// contrast on #ffffff). The dark palette above already reads well on the dark
// surface, so it is used for both bars and text there.
var TEXT_PALETTE_LIGHT = ["#1d6eca", "#be470a", "#007b63", "#916400", "#d21c66", "#008015"];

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

// The color for a stage, looked up by its key in a light or dark palette.
// Every bar and legend uses this instead of the part's position, so a stage
// has the same color in the list and in the details, whatever is shown or
// however the parts are ordered.
function stageColor(colors, key) {
    var slot = STAGES.indexOf(key);
    return slot >= 0 && colors ? colors[slot] : undefined;
}

// The boot stage a service belongs to, from the moment it started (on the
// chart's clock, milliseconds since the kernel started). Units that started
// before systemd's main system takes over ran in the initramfs (Early boot).
// Units that started after the login screen are "after"; without a login
// screen, everything in the main system counts as "system". Two units that
// start at the same moment always get the same stage.
// Rows for the boot stages shown above the services, in boot order and on
// the waterfall's clock (milliseconds from the kernel start, so firmware and
// bootloader are negative). "After login screen" is not a row: the services
// still starting then show that time by crossing the login marker or starting
// to its right. Stages that did not happen (0 ms) are left out. Each row:
// { key, startMs, endMs, ms, slot }.
function stageRows(report) {
    var out = [];
    if (!report || !report.ok || !Array.isArray(report.segments)) {
        return out;
    }
    var offset = (report.segments[0].ms || 0) + (report.segments[1].ms || 0);
    var at = 0;
    for (var i = 0; i < STAGES.length; i++) {
        var ms = report.segments[i].ms || 0;
        if (ms > 0 && STAGES[i] !== "after") {
            out.push({ key: STAGES[i], startMs: at - offset, endMs: at + ms - offset, ms: ms, slot: i });
        }
        at += ms;
    }
    return out;
}

function unitStage(startMs, report) {
    var marks = report && report.marks;
    if (!marks) {
        return null;
    }
    if (marks.userspace !== null && marks.userspace !== undefined && startMs < marks.userspace) {
        return "initrd";
    }
    if (marks.login !== null && marks.login !== undefined && startMs >= marks.login) {
        return "after";
    }
    return "system";
}

// Time to the login screen of a history entry, or its whole startup when
// there was no login screen.
function entryLoginMs(entry) {
    return entry.loginMs !== null && entry.loginMs !== undefined ? entry.loginMs : sumMs(entrySegments(entry));
}

// The "Sort services by" setting: by duration (slowest first) or by date
// (in the order they started).
var SORT_DURATION = 0;
var SORT_DATE = 1;

// Boots shown in the list. The list is always newest first.
var MAX_LIST = 5;

// The boots for the list: the saved history with the running boot merged in
// (it is saved only once startup finishes), newest first, at most max.
function listBoots(history, report, max) {
    var list = history.slice();
    if (report && report.ok && report.bootId) {
        list = mergeHistory(list, historyEntry(report), list.length + 1);
    } else {
        list.sort(function (a, b) { return (b.epoch || 0) - (a.epoch || 0); });
    }
    return list.slice(0, Math.max(1, Math.min(max || MAX_LIST, MAX_LIST)));
}

// Power on to startup finished (all six stages) of a history entry.
function entryTotalMs(entry) {
    return sumMs(entrySegments(entry));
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

// Stage-bar segments for one boot: the stages up to the login screen. The
// After login screen time is not a bar segment; the detail waterfall shows
// the services still running then to the right of the login marker instead.
function barSegments(entry) {
    var segs = entrySegments(entry);
    segs[STAGES.indexOf("after")].ms = 0;
    return segs;
}

// Rebuilds the report-shaped object the waterfall reads from a saved history
// entry. Stages are saved rounded to whole milliseconds, so the login and
// finish marks can differ from the live boot by a millisecond or two. Like
// the live marks, they count from the moment the kernel started.
function reportFromEntry(entry) {
    if (!entry) {
        return null;
    }
    var segs = entrySegments(entry);
    var beforeKernel = segs[0].ms + segs[1].ms;
    var hasLogin = entry.loginMs !== null && entry.loginMs !== undefined;
    var total = sumMs(segs);
    return {
        ok: true,
        finished: true,
        bootId: entry.id,
        bootEpoch: entry.epoch || 0,
        segments: segs,
        loginMs: hasLogin ? entry.loginMs : null,
        totalMs: total,
        marks: {
            // Kernel start to initrd, then initrd to userspace (the kernel and
            // initrd stages), so saved boots classify services like live ones.
            initrd: segs[2].ms,
            userspace: segs[2].ms + segs[3].ms,
            login: hasLogin ? entry.loginMs - beforeKernel : null,
            finish: total - beforeKernel
        }
    };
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

// Service timings are kept for the newest boots, so every boot the list can
// open has its waterfall. The list shows five at most; keeping five here means
// the saved details do not depend on the "Boots in the list" setting.
var MAX_SERVICES_BOOTS = 5;

// The part of parsed services the waterfall can ever draw: services, mounts,
// swaps, sockets and automounts that took 1 ms or more, plus devices on the
// critical chain. Returns { units: [{ name, startMs, endMs }], chain } or null.
function compactServices(parsed) {
    if (!parsed || !parsed.ok) {
        return null;
    }
    var critical = {};
    for (var c = 0; c < parsed.chain.length; c++) {
        critical[parsed.chain[c]] = true;
    }
    var units = [];
    for (var i = 0; i < parsed.units.length; i++) {
        var u = parsed.units[i];
        var isCritical = critical[u.name] === true;
        var drawable = UNIT_TYPES.test(u.name) || (isCritical && CRITICAL_ONLY_TYPES.test(u.name));
        if (!drawable || u.endMs - u.startMs < 1) {
            continue;
        }
        units.push({ name: u.name, startMs: u.startMs, endMs: u.endMs });
    }
    return { units: units, chain: parsed.chain.slice() };
}

function isSavedNumber(value) {
    return typeof value === "number" && isFinite(value) && value >= 0;
}

// One stored boot: { units: [{ name, startMs, endMs }], chain: [names] }.
// Broken units and chain names are dropped; an entry with no usable unit or
// the wrong shape is rejected as a whole.
function cleanServiceEntry(entry) {
    if (!entry || typeof entry !== "object" || !Array.isArray(entry.units)) {
        return null;
    }
    var units = [];
    for (var i = 0; i < entry.units.length; i++) {
        var u = entry.units[i];
        if (!u || typeof u.name !== "string" || !u.name
            || !isSavedNumber(u.startMs) || !isSavedNumber(u.endMs) || u.endMs < u.startMs) {
            continue;
        }
        units.push({ name: u.name, startMs: u.startMs, endMs: u.endMs });
    }
    if (units.length === 0) {
        return null;
    }
    var chain = [];
    if (Array.isArray(entry.chain)) {
        for (var c = 0; c < entry.chain.length; c++) {
            if (typeof entry.chain[c] === "string" && entry.chain[c]) {
                chain.push(entry.chain[c]);
            }
        }
    }
    return { units: units, chain: chain };
}

// Saved service timings are one JSON object keyed by boot ID. Returns {} for
// empty, missing or broken data.
function parseServiceStore(text) {
    if (!text) {
        return {};
    }
    var raw;
    try {
        raw = JSON.parse(text);
    } catch (e) {
        return {};
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
        return {};
    }
    var out = {};
    for (var id in raw) {
        if (Object.prototype.hasOwnProperty.call(raw, id) && id) {
            var entry = cleanServiceEntry(raw[id]);
            if (entry) {
                out[id] = entry;
            }
        }
    }
    return out;
}

function serviceLimit(max) {
    return Math.max(1, Math.min(max || MAX_SERVICES_BOOTS, MAX_SERVICES_BOOTS));
}

// Keeps the timings of the newest boots in list (newest first), up to the
// limit, and drops boots that are no longer in that list.
function pruneServiceStore(store, list, max) {
    var out = {};
    if (!store || !Array.isArray(list)) {
        return out;
    }
    var limit = serviceLimit(max);
    for (var i = 0; i < list.length && i < limit; i++) {
        var id = list[i] && list[i].id;
        if (!id || out[id] !== undefined || !Object.prototype.hasOwnProperty.call(store, id)) {
            continue;
        }
        var entry = cleanServiceEntry(store[id]);
        if (entry) {
            out[id] = entry;
        }
    }
    return out;
}

// Saves parsed timings for bootId and drops every boot outside the newest
// limit entries of list (newest first). Unusable timings leave the store as it
// was, apart from that pruning.
function mergeServiceStore(store, list, bootId, parsed, max) {
    var current = store && typeof store === "object" && !Array.isArray(store) ? store : {};
    var compact = compactServices(parsed);
    if (!bootId || !compact || compact.units.length === 0) {
        return pruneServiceStore(current, list, max);
    }
    var copy = {};
    for (var id in current) {
        if (Object.prototype.hasOwnProperty.call(current, id)) {
            copy[id] = current[id];
        }
    }
    copy[bootId] = compact;
    return pruneServiceStore(copy, list, max);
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

// ---------------------------------------------------------------------------
// Boot report: a short Markdown document with all the data in one CSV block,
// to paste into a spreadsheet, a bug report or an AI assistant. The report
// is always in English with a fixed structure, so tools can read it; bump
// REPORT_FORMAT whenever a section, column or meaning changes.

var REPORT_FORMAT = "boot-time-report/1";

// System details for the report, then the service timings. Read-only, no root.
// Prints ReportOs=, ReportKernel= and ReportSystemd= lines first.
var INFO_COMMAND =
    "printf 'ReportOs=%s\\n' \"$(sed -n 's/^PRETTY_NAME=//p' /etc/os-release 2>/dev/null | tr -d '\\\"')\";"
    + " printf 'ReportKernel=%s\\n' \"$(uname -r)\";"
    + " printf 'ReportSystemd=%s\\n' \"$(systemctl --version | sed -n '1s/^systemd //p')\"";
var EXPORT_COMMAND = INFO_COMMAND + "; echo; " + SERVICES_COMMAND;

// The KEY=VALUE lines printed by INFO_COMMAND (before the service timings).
function parseReportInfo(text) {
    var kv = parseKeyValues(String(text || "").split(/\n\[/)[0]);
    return { os: kv.ReportOs || "", kernel: kv.ReportKernel || "", systemd: kv.ReportSystemd || "" };
}

// "2026-12-17T20:04:12-03:00" for a Unix time in seconds and a UTC offset
// in minutes (east positive, as Qt and ISO 8601 count it).
function isoTime(epochSec, offsetMin) {
    if (!(epochSec > 0)) {
        return "";
    }
    var d = new Date((epochSec + offsetMin * 60) * 1000);
    function two(n) { return (n < 10 ? "0" : "") + n; }
    var abs = Math.abs(offsetMin);
    return d.getUTCFullYear() + "-" + two(d.getUTCMonth() + 1) + "-" + two(d.getUTCDate())
        + "T" + two(d.getUTCHours()) + ":" + two(d.getUTCMinutes()) + ":" + two(d.getUTCSeconds())
        + (offsetMin < 0 ? "-" : "+") + two(Math.floor(abs / 60)) + ":" + two(abs % 60);
}

// journalctl wants boot IDs without dashes, as "journalctl --list-boots" prints them.
function journalBootId(id) {
    return String(id || "").replace(/-/g, "");
}

// One CSV field (RFC 4180): quoted only when it holds a comma, quote or line break.
function csvField(value) {
    var s = value === null || value === undefined ? "" : String(value);
    return /[",\r\n]/.test(s) ? "\"" + s.replace(/"/g, "\"\"") + "\"" : s;
}

// Wraps prose at 80 columns (tables and code blocks are left as they are).
// The first line starts with firstPrefix, the others with restPrefix.
function wrapText(text, firstPrefix, restPrefix) {
    var words = String(text).split(/\s+/);
    var lines = [];
    var line = firstPrefix;
    var empty = true;
    for (var i = 0; i < words.length; i++) {
        if (!empty && line.length + 1 + words[i].length > 80) {
            lines.push(line);
            line = restPrefix;
            empty = true;
        }
        line += (empty ? "" : " ") + words[i];
        empty = false;
    }
    lines.push(line);
    return lines.join("\n");
}

function bullet(text) {
    return wrapText(text, "- ", "  ");
}

// A Markdown table with padded columns, so it also reads well as plain text.
function markdownTable(header, rows) {
    function cell(v) { return String(v).replace(/\|/g, "\\|").replace(/[\r\n]+/g, " "); }
    var all = [header].concat(rows).map(function (r) { return r.map(cell); });
    var widths = header.map(function (_, c) {
        return Math.max(3, Math.max.apply(null, all.map(function (r) { return r[c].length; })));
    });
    function line(r) {
        return "| " + r.map(function (v, c) { return v + new Array(widths[c] - v.length + 1).join(" "); }).join(" | ") + " |";
    }
    var rule = "| " + widths.map(function (w) { return new Array(w + 1).join("-"); }).join(" | ") + " |";
    return [line(all[0]), rule].concat(all.slice(1).map(line)).join("\n");
}

var REPORT_COLUMNS = [
    ["`boot_id`", "Boot ID, as `journalctl --list-boots` prints it; `journalctl -b <boot_id>` shows that boot's log"],
    ["`boot_time`", "When the kernel started, ISO 8601 with the UTC offset"],
    ["`kind`", "`stage` for a boot stage, `unit` for a systemd unit"],
    ["`name`", "Stage key (see Stages) or systemd unit name"],
    ["`start_ms`", "Milliseconds from power on to the start"],
    ["`duration_ms`", "Milliseconds it took"],
    ["`critical`", "Units only: `true` when the unit is on the critical chain, otherwise `false`"]
];

var REPORT_STAGES = {
    firmware: "UEFI or BIOS starts the hardware",
    loader: "The bootloader (GRUB or systemd-boot) loads the kernel",
    kernel: "The Linux kernel starts the hardware drivers",
    initrd: "The initramfs finds and mounts the root file system",
    system: "systemd starts services until the login screen (or until startup finished, without one)",
    after: "Services still starting after the login screen appeared"
};

// Builds the report. input:
//   version   - widget version
//   now       - export time, Unix seconds
//   tzOffset  - function (epochSec) -> local UTC offset in minutes
//   info      - parseReportInfo() result
//   report    - computeReport() result for the running boot
//   history   - saved boots (parseHistory), any order
//   services  - parseServices() result for the running boot, or null
function buildReport(input) {
    var report = input.report;
    var tz = input.tzOffset || function () { return 0; };
    function when(epoch) { return isoTime(epoch, tz(epoch)); }
    function ms(v) { return v === null || v === undefined ? "Not available" : v + " ms"; }

    var boots = input.history.slice();
    if (report && report.ok && report.bootId) {
        boots = mergeHistory(boots, historyEntry(report), boots.length + 1);
    } else {
        boots.sort(function (a, b) { return (b.epoch || 0) - (a.epoch || 0); });
    }
    var services = input.services && input.services.ok ? input.services : null;
    var hasLogin = !!report && report.loginMs !== null;

    var csv = [["boot_id", "boot_time", "kind", "name", "start_ms", "duration_ms", "critical"].join(",")];
    var unitRows = 0;
    for (var b = 0; b < boots.length; b++) {
        var boot = boots[b];
        var id = journalBootId(boot.id);
        var bootTime = when(boot.epoch);
        var start = 0;
        for (var s = 0; s < STAGES.length; s++) {
            var stageMs = boot.ms[s] || 0;
            csv.push([id, bootTime, "stage", STAGES[s], start, stageMs, ""].map(csvField).join(","));
            start += stageMs;
        }
        if (services && report && boot.id === report.bootId) {
            var offset = report.segments[0].ms + report.segments[1].ms;
            var units = buildWaterfall(services, { endMs: Infinity, minMs: 0, sortBy: SORT_DATE });
            for (var u = 0; u < units.length; u++) {
                csv.push([id, bootTime, "unit", units[u].name, Math.round(offset + units[u].startMs), units[u].ms,
                          units[u].critical ? "true" : "false"].map(csvField).join(","));
            }
            unitRows = units.length;
        }
    }

    var out = [];
    out.push("# Boot Time report", "",
             wrapText("Boot timings recorded by the Boot Time widget for KDE Plasma."
                      + " All times are whole milliseconds.", "", ""), "");

    out.push("## System", "", markdownTable(["Field", "Value"], [
        ["Report format", "`" + REPORT_FORMAT + "`"],
        ["Widget version", input.version || "Not available"],
        ["Exported at", isoTime(input.now, tz(input.now))],
        ["Operating system", input.info.os || "Not available"],
        ["Kernel", input.info.kernel || "Not available"],
        ["systemd", input.info.systemd || "Not available"]
    ]), "");

    out.push("## Latest boot", "");
    if (report && report.ok) {
        out.push(markdownTable(["Field", "Value"], [
            ["Boot ID", "`" + journalBootId(report.bootId) + "`"],
            ["Kernel started at", when(report.bootEpoch) || "Not available"],
            ["Login screen", report.displayManager ? "`" + report.displayManager + ".service`" : "None"],
            ["Power on to login screen", ms(report.loginMs)],
            ["Power on to startup finished", report.finished ? ms(report.totalMs) : "Still starting"]
        ]), "");
    } else {
        out.push("Not available: systemd reported no boot timestamps.", "");
    }

    out.push("## Critical chain", "");
    if (services && services.chain.length > 0) {
        out.push(wrapText("From `systemd-analyze critical-chain`, latest boot. Each unit waited for the one"
                          + " after it, from " + (hasLogin ? "the login screen" : "the end of startup")
                          + " back to the earliest.", "", ""), "");
        for (var c = 0; c < services.chain.length; c++) {
            out.push((c + 1) + ". `" + services.chain[c] + "`");
        }
        out.push("");
    } else {
        out.push(wrapText("Not available: systemd-analyze reports it only after startup finished.", "", ""), "");
    }

    out.push("## Columns", "", markdownTable(["Column", "Meaning"], REPORT_COLUMNS), "");

    out.push("## Stages", "", markdownTable(["Key", "Stage"], STAGES.map(function (k) {
        return ["`" + k + "`", REPORT_STAGES[k]];
    })), "");

    out.push("## Notes", "",
             bullet("Rows are grouped by boot, newest first. Each boot lists its six stages in boot order,"
                    + " then its units by start time."),
             bullet("A stage of 0 ms did not happen or was not recorded, for example a boot without an initramfs."),
             services
                 ? bullet("Unit rows exist only for the latest boot (" + unitRows + " rows): services, mounts,"
                          + " swaps, sockets and automounts that took 1 ms or more, and devices on the critical chain.")
                 : bullet("No unit rows: systemd-analyze reports unit timings only after startup finished."),
             bullet("Older boots come from the widget's own history, so boots where the widget did not run"
                    + " are missing."),
             "");

    out.push("## Data", "", "```csv");
    out = out.concat(csv);
    out.push("```", "");
    return out.join("\n");
}
