.pragma library
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Pure calculations and data definitions for the Boot Time widget: read
// systemd's boot timestamps, split them into boot stages, keep a short history
// of previous boots and build the waterfall and Markdown/CSV report.
// No Qt or Plasma APIs are used here so all logic can be unit-tested with node.

// ---------------------------------------------------------------------------
// Layer 0: Data & configuration constants (inert facts)

// One shell command, read-only, no root needed. Prints KEY=VALUE lines.
// Monotonic timestamps are in microseconds. Firmware and loader values count
// backwards from the moment the kernel started (systemd's convention).
// Top-level exports use `var` for `.pragma library` compatibility across Qt 6.x.
var COMMAND =
    "if ! command -v systemctl >/dev/null 2>&1; then printf 'DiagError=no-systemctl\\n'; exit 0; fi;"
    + " if [ ! -d /run/systemd/system ]; then printf 'DiagError=not-systemd\\n'; exit 0; fi;"
    + " systemctl show -p FirmwareTimestampMonotonic -p LoaderTimestampMonotonic"
    + " -p InitRDTimestampMonotonic -p UserspaceTimestampMonotonic -p FinishTimestampMonotonic"
    + " || { printf 'DiagError=systemctl-failed\\n'; exit 1; };"
    + " systemctl show display-manager.service -p Id -p ActiveEnterTimestampMonotonic 2>/dev/null | sed 's/^/DM/';"
    + " printf 'BootId=%s\\n' \"$(cat /proc/sys/kernel/random/boot_id 2>/dev/null)\";"
    + " awk '/^btime/ {print \"BootEpoch=\" $2}' /proc/stat 2>/dev/null";

// "systemd-analyze plot --json=short" lists every unit with the moment it
// started activating and the moment it became active (microseconds since the
// kernel started). "systemd-analyze critical-chain" names the units that,
// one after another, held up the login screen (or the default target when
// there is no display manager). Both are read-only and need no root.
var SERVICES_COMMAND =
    "if ! command -v systemd-analyze >/dev/null 2>&1; then printf 'DiagError=no-systemd-analyze\\n'; exit 0; fi;"
    + " out=$(systemd-analyze plot --json=short --no-legend 2>&1); rc=$?;"
    + " if [ \"$rc\" -ne 0 ]; then case \"$out\" in"
    + " *'not yet finished'*) printf 'DiagError=boot-not-finished\\n'; exit 1 ;;"
    + " *'unrecognized option'*|*'invalid option'*|*'unknown option'*) printf 'DiagError=old-systemd\\n'; exit 0 ;;"
    + " *) printf 'DiagError=analyze-failed\\n'; exit 1 ;; esac; fi;"
    + " printf '%s\\n\\n' \"$out\";"
    + " if systemctl -q is-active display-manager.service;"
    + " then systemd-analyze critical-chain --no-pager display-manager.service;"
    + " else systemd-analyze critical-chain --no-pager; fi 2>/dev/null";

// System details for the report, then the service timings. Read-only, no root.
// Prints ReportOs=, ReportKernel= and ReportSystemd= lines first.
var INFO_COMMAND =
    "printf 'ReportOs=%s\\n' \"$(sed -n 's/^PRETTY_NAME=//p' /etc/os-release 2>/dev/null | tr -d '\\\"')\";"
    + " printf 'ReportKernel=%s\\n' \"$(uname -r)\";"
    + " printf 'ReportSystemd=%s\\n' \"$(systemctl --version | sed -n '1s/^systemd //p')\"";
var EXPORT_COMMAND = INFO_COMMAND + "; echo; " + SERVICES_COMMAND;

// Stage order is fixed: it is the order of the bar segments and of the
// categorical color slots, so a stage always keeps its color.
var STAGES = ["firmware", "loader", "kernel", "initrd", "system", "after"];

// Boots kept in the stored history; the settings choose how many are shown.
var MAX_HISTORY = 30;
// Boots shown in the list. The list is always newest first.
var MAX_LIST = 5;
// Service timings are kept for the newest boots, so every boot the list can
// open has its waterfall. The list shows five at most; keeping five here means
// the saved details do not depend on the "Boots in the list" setting.
var MAX_SERVICES_BOOTS = 5;
// The "Sort services by" setting: 0 sorts by duration (slowest first),
// SORT_DATE by the order the services started.
var SORT_DATE = 1;

// Categorical slots 1-6, validated for colorblind separation and contrast
// (light on #ffffff, dark on the Sweet/Dr460nized surface #181b28).
var PALETTE_LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"];
var PALETTE_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23"];
// The same six hues, darkened for text on a light surface (at least 5:1
// contrast on #ffffff). The dark palette above already reads well on the dark
// surface, so it is used for both bars and text there.
var TEXT_PALETTE_LIGHT = ["#1d6eca", "#be470a", "#007b63", "#916400", "#d21c66", "#008015"];

// Unit types that do work worth showing. Devices are shown only when they are
// on the critical chain (then their block is the wait for the disk). Targets,
// slices and scopes only mark states and are never drawn.
var UNIT_TYPES = /\.(service|mount|swap|socket|automount)$/;
var CRITICAL_ONLY_TYPES = /\.device$/;

// Bump REPORT_FORMAT whenever a section, column or meaning changes.
var REPORT_FORMAT = "boot-time-report/1";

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

// ---------------------------------------------------------------------------
// Layer 1: General pure utilities & copy-on-write primitives

function hasValue(value) {
    return value !== null && value !== undefined;
}

function isPlainObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

function toNumber(value) {
    const n = Number(value);
    return isFinite(n) && n > 0 ? n : 0;
}

function isSavedNumber(value) {
    return typeof value === "number" && isFinite(value) && value >= 0;
}

function usToMs(us) {
    return Math.max(0, Math.round(us / 1000));
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(value, max));
}

// Copy-on-write single-key object update.
function objectSet(obj, key, value) {
    const copy = Object.assign({}, obj);
    copy[key] = value;
    return copy;
}

function toLookupSet(names) {
    return (names || []).reduce((set, name) => {
        set[name] = true;
        return set;
    }, {});
}

function byNewestFirst(a, b) {
    return (b.epoch || 0) - (a.epoch || 0);
}

function parseKeyValues(text) {
    return String(text || "").split("\n").reduce((acc, rawLine) => {
        const line = rawLine.trim();
        const eq = line.indexOf("=");
        if (eq > 0) {
            acc[line.slice(0, eq)] = line.slice(eq + 1);
        }
        return acc;
    }, {});
}

// Relative luminance of a Qt color's 0..1 channels; below 0.5 counts as dark.
function isDark(r, g, b) {
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 0.5;
}

// ---------------------------------------------------------------------------
// Layer 2: Stage & segment abstraction barrier

function stageSlot(key) {
    return STAGES.indexOf(key);
}

// The color for a stage, looked up by its key in a light or dark palette.
// Every bar and legend uses this instead of the part's position, so a stage
// has the same color in the list and in the details, whatever is shown or
// however the parts are ordered.
function stageColor(colors, key) {
    const slot = stageSlot(key);
    return slot >= 0 && colors ? colors[slot] : undefined;
}

function segmentMs(segments, key) {
    const found = (segments || []).find((s) => s.key === key);
    return found ? (found.ms || 0) : 0;
}

// Milliseconds from power on to kernel start (firmware + bootloader).
// Converts between systemd's kernel clock and the power-on clock.
function kernelOffsetMs(segments) {
    return segmentMs(segments, "firmware") + segmentMs(segments, "loader");
}

function sumMs(segments) {
    return (segments || []).reduce((total, segment) => total + segment.ms, 0);
}

function visibleSegments(segments) {
    return (segments || [])
        .filter((s) => s.ms > 0)
        .map((s) => ({ key: s.key, ms: s.ms, slot: stageSlot(s.key) }));
}

// Same parts, slowest first. Each part keeps its slot, so its color follows
// the stage, not the position. Ties keep the boot order.
function slowestFirst(parts) {
    return parts.slice().sort((a, b) => b.ms - a.ms || a.slot - b.slot);
}

// ---------------------------------------------------------------------------
// Layer 3: Boot reports & history entries

// Turns the parsed command output into a report:
//   ok         - false when systemd gave no usable data
//   finished   - false while systemd is still starting services
//   segments   - [{ key, ms }] in STAGES order; stages with no data are 0
//   loginMs    - power-on to login screen, or null without a display manager
//   totalMs    - power-on to "startup finished", or null while still starting
function computeReport(kv) {
    if (kv && kv.DiagError) {
        const retryable = kv.DiagError !== "no-systemctl" && kv.DiagError !== "not-systemd";
        return { ok: false, error: kv.DiagError, retryable: retryable };
    }
    const userspace = toNumber(kv.UserspaceTimestampMonotonic);
    if (!userspace) {
        return { ok: false, error: "no-data", retryable: true };
    }
    const firmwareTs = toNumber(kv.FirmwareTimestampMonotonic);
    const loaderTs = toNumber(kv.LoaderTimestampMonotonic);
    const initrdTs = toNumber(kv.InitRDTimestampMonotonic);
    const finishTs = toNumber(kv.FinishTimestampMonotonic);
    const dmTs = toNumber(kv.DMActiveEnterTimestampMonotonic);
    const hasDm = dmTs > userspace;

    const stageUs = {
        firmware: firmwareTs > loaderTs ? firmwareTs - loaderTs : 0,
        loader: loaderTs,
        kernel: initrdTs > 0 ? initrdTs : userspace,
        initrd: initrdTs > 0 ? userspace - initrdTs : 0,
        system: hasDm ? dmTs - userspace : (finishTs > userspace ? finishTs - userspace : 0),
        after: hasDm && finishTs > dmTs ? finishTs - dmTs : 0
    };
    const beforeKernel = stageUs.firmware + stageUs.loader;
    const segments = STAGES.map((key) => ({ key: key, ms: usToMs(stageUs[key]) }));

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
            userspace: usToMs(userspace),
            login: hasDm ? usToMs(dmTs) : null,
            finish: finishTs > 0 ? usToMs(finishTs) : null
        }
    };
}

// Rows for the boot stages shown above the services, in boot order and on
// the waterfall's clock (milliseconds from the kernel start, so firmware and
// bootloader are negative). "After login screen" is not a row: the services
// still starting then show that time by crossing the login marker or starting
// to its right. Stages that did not happen (0 ms) are left out. Each row:
// { key, startMs, endMs, ms, slot }.
function stageRows(report) {
    if (!report || !report.ok || !Array.isArray(report.segments)) {
        return [];
    }
    const offset = kernelOffsetMs(report.segments);
    return STAGES.reduce((acc, key, slot) => {
        const ms = segmentMs(report.segments, key);
        const rows = ms > 0 && key !== "after"
            ? acc.rows.concat([{ key: key, startMs: acc.at - offset, endMs: acc.at + ms - offset, ms: ms, slot: slot }])
            : acc.rows;
        return { at: acc.at + ms, rows: rows };
    }, { at: 0, rows: [] }).rows;
}

// The boot stage a service belongs to, from the moment it started (on the
// chart's clock, milliseconds since the kernel started). Units that started
// before systemd's main system takes over ran in the initramfs (Early boot).
// Units that started after the login screen are "after"; without a login
// screen, everything in the main system counts as "system". Two units that
// start at the same moment always get the same stage.
function unitStage(startMs, report) {
    const marks = report && report.marks;
    if (!marks) {
        return null;
    }
    if (hasValue(marks.userspace) && startMs < marks.userspace) {
        return "initrd";
    }
    if (hasValue(marks.login) && startMs >= marks.login) {
        return "after";
    }
    return "system";
}

// History entries are small: { id, epoch, loginMs, ms: [6 numbers] }.
function historyEntry(report) {
    return {
        id: report.bootId,
        epoch: report.bootEpoch,
        loginMs: report.loginMs,
        ms: report.segments.map((s) => s.ms)
    };
}

function isValidEntry(e) {
    return !!e && typeof e.id === "string" && e.id.length > 0
        && Array.isArray(e.ms) && e.ms.length === STAGES.length;
}

function parseHistory(text) {
    if (!text) {
        return [];
    }
    try {
        const list = JSON.parse(text);
        return Array.isArray(list) ? list.filter(isValidEntry) : [];
    } catch (e) {
        return [];
    }
}

// Adds or replaces the entry for this boot, newest first, capped at max.
function mergeHistory(list, entry, max) {
    return list
        .filter((item) => item.id !== entry.id)
        .concat([entry])
        .sort(byNewestFirst)
        .slice(0, Math.max(1, max));
}

// Saved history merged with the running boot (if available), newest first.
function bootsWithLive(history, report) {
    const list = (history || []).slice();
    if (report && report.ok) {
        const entry = report.bootId ? historyEntry(report) : objectSet(historyEntry(report), "id", "current");
        return mergeHistory(list, entry, list.length + 1);
    }
    return list.sort(byNewestFirst);
}

// The boots for the list: the saved history with the running boot merged in
// (it is saved only once startup finishes), newest first, at most max.
function listBoots(history, report, max) {
    return bootsWithLive(history, report).slice(0, clamp(max || MAX_LIST, 1, MAX_LIST));
}

function entrySegments(entry) {
    return STAGES.map((key, i) => ({ key: key, ms: entry.ms[i] || 0 }));
}

// Stage-bar segments for one boot: the stages up to the login screen. The
// After login screen time is not a bar segment; the detail waterfall shows
// the services still running then to the right of the login marker instead.
function barSegments(entry) {
    return entrySegments(entry).map((s) => (s.key === "after" ? { key: s.key, ms: 0 } : s));
}

// Displayable bar parts for one boot: visible stages up to the login screen,
// slowest first, each keeping its stage color slot.
function barParts(entry) {
    return entry ? slowestFirst(visibleSegments(barSegments(entry))) : [];
}

// Longest bar duration across a list of boots (shared scale for older bars).
function maxBarMs(entries) {
    return (entries || []).reduce((max, entry) => Math.max(max, sumMs(barSegments(entry))), 0);
}

// Time to the login screen of a history entry, or its whole startup when
// there was no login screen.
function entryLoginMs(entry) {
    return hasValue(entry.loginMs) ? entry.loginMs : sumMs(entrySegments(entry));
}

// Power on to startup finished (all six stages) of a history entry.
function entryTotalMs(entry) {
    return sumMs(entrySegments(entry));
}

// Rebuilds the report-shaped object the waterfall reads from a saved history
// entry. Stages are saved rounded to whole milliseconds, so the login and
// finish marks can differ from the live boot by a millisecond or two. Like
// the live marks, they count from the moment the kernel started.
function reportFromEntry(entry) {
    if (!entry) {
        return null;
    }
    const segs = entrySegments(entry);
    const beforeKernel = kernelOffsetMs(segs);
    const hasLogin = hasValue(entry.loginMs);
    const total = sumMs(segs);
    return {
        ok: true,
        finished: true,
        bootId: entry.id,
        bootEpoch: entry.epoch || 0,
        segments: segs,
        loginMs: hasLogin ? entry.loginMs : null,
        totalMs: total,
        marks: {
            // Kernel start to userspace (the kernel and initrd stages), so
            // saved boots classify services like live ones.
            userspace: segmentMs(segs, "kernel") + segmentMs(segs, "initrd"),
            login: hasLogin ? entry.loginMs - beforeKernel : null,
            finish: total - beforeKernel
        }
    };
}

// ---------------------------------------------------------------------------
// Layer 4: Service timings, store persistence & waterfall chart calculations

function isDrawableUnit(name, isCritical) {
    return UNIT_TYPES.test(name) || (isCritical && CRITICAL_ONLY_TYPES.test(name));
}

function parsePlotSection(lines) {
    const index = lines.findIndex((line) => line.trim().charAt(0) === "[");
    if (index < 0) {
        return { list: null, chainLines: [] };
    }
    let list = null;
    try {
        list = JSON.parse(lines[index].trim());
    } catch (e) {
        list = null;
    }
    return { list: list, chainLines: lines.slice(index + 1) };
}

function parsePlotUnits(list) {
    return list.reduce((units, u) => {
        if (!u || typeof u.name !== "string") {
            return units;
        }
        const start = toNumber(u.activating);
        if (!start) {
            return units;
        }
        const end = toNumber(u.activated) || toNumber(u.deactivating) || start;
        units.push({ name: u.name, startMs: start / 1000, endMs: Math.max(start, end) / 1000 });
        return units;
    }, []);
}

function parseCriticalChain(lines) {
    return lines.reduce((chain, line) => {
        // Tree lines look like "  └─NetworkManager.service @1.633s +228ms".
        const match = line.match(/([^\s\u2500-\u257f]+\.[a-z]+)(?=\s|$)/);
        if (match) {
            chain.push(match[1]);
        }
        return chain;
    }, []);
}

// Returns { ok, error, retryable, units: [{ name, startMs, endMs }], chain: [unit names] }.
function parseServices(text) {
    const raw = String(text || "");
    const lines = raw.split("\n");
    const section = parsePlotSection(lines);
    if (!Array.isArray(section.list)) {
        const kv = parseKeyValues(raw);
        const error = kv.DiagError || (/not yet finished/i.test(raw) ? "boot-not-finished" : "no-data");
        const retryable = error !== "no-systemd-analyze" && error !== "old-systemd";
        return { ok: false, error: error, retryable: retryable, units: [], chain: [] };
    }
    return {
        ok: true,
        error: null,
        retryable: false,
        units: parsePlotUnits(section.list),
        chain: parseCriticalChain(section.chainLines)
    };
}

function copyUnit(u) {
    return { name: u.name, startMs: u.startMs, endMs: u.endMs };
}

// The part of parsed services the waterfall can ever draw: services, mounts,
// swaps, sockets and automounts that took 1 ms or more, plus devices on the
// critical chain. Returns { units: [{ name, startMs, endMs }], chain } or null.
function compactServices(parsed) {
    if (!parsed || !parsed.ok) {
        return null;
    }
    const critical = toLookupSet(parsed.chain);
    const units = parsed.units
        .filter((u) => isDrawableUnit(u.name, critical[u.name] === true) && u.endMs - u.startMs >= 1)
        .map(copyUnit);
    return { units: units, chain: parsed.chain.slice() };
}

function isValidSavedUnit(u) {
    return !!u && typeof u.name === "string" && u.name.length > 0
        && isSavedNumber(u.startMs) && isSavedNumber(u.endMs) && u.endMs >= u.startMs;
}

// One stored boot: { units: [{ name, startMs, endMs }], chain: [names] }.
// Broken units and chain names are dropped; an entry with no usable unit or
// the wrong shape is rejected as a whole.
function cleanServiceEntry(entry) {
    if (!isPlainObject(entry) || !Array.isArray(entry.units)) {
        return null;
    }
    const units = entry.units.filter(isValidSavedUnit).map(copyUnit);
    if (units.length === 0) {
        return null;
    }
    const chain = Array.isArray(entry.chain)
        ? entry.chain.filter((name) => typeof name === "string" && name.length > 0)
        : [];
    return { units: units, chain: chain };
}

// Saved service timings are one JSON object keyed by boot ID. Returns {} for
// empty, missing or broken data.
function parseServiceStore(text) {
    if (!text) {
        return {};
    }
    let raw;
    try {
        raw = JSON.parse(text);
    } catch (e) {
        return {};
    }
    if (!isPlainObject(raw)) {
        return {};
    }
    return Object.keys(raw).reduce((out, id) => {
        if (!id) {
            return out;
        }
        const entry = cleanServiceEntry(raw[id]);
        if (entry) {
            out[id] = entry;
        }
        return out;
    }, {});
}

function serviceLimit(max) {
    return clamp(max || MAX_SERVICES_BOOTS, 1, MAX_SERVICES_BOOTS);
}

// Keeps the timings of the newest boots in list (newest first), up to the
// limit, and drops boots that are no longer in that list.
function pruneServiceStore(store, list, max) {
    if (!isPlainObject(store) || !Array.isArray(list)) {
        return {};
    }
    return list.slice(0, serviceLimit(max)).reduce((out, item) => {
        const id = item && item.id;
        if (!id || out[id] !== undefined || !Object.prototype.hasOwnProperty.call(store, id)) {
            return out;
        }
        const entry = cleanServiceEntry(store[id]);
        if (entry) {
            out[id] = entry;
        }
        return out;
    }, {});
}

// Saves parsed timings for bootId and drops every boot outside the newest
// limit entries of list (newest first). Unusable timings leave the store as it
// was, apart from that pruning.
function mergeServiceStore(store, list, bootId, parsed, max) {
    const current = isPlainObject(store) ? store : {};
    const compact = compactServices(parsed);
    if (!bootId || !compact || compact.units.length === 0) {
        return pruneServiceStore(current, list, max);
    }
    return pruneServiceStore(objectSet(current, bootId, compact), list, max);
}

// Pure persistence rule when a finished boot report arrives: merges the boot
// into history, prunes saved service timings to the newest five boots, and
// returns any already-saved timings for this boot (e.g. after a shell restart).
function syncBootStores(history, serviceStore, report) {
    const currentHistory = Array.isArray(history) ? history : [];
    const currentServices = isPlainObject(serviceStore) ? serviceStore : {};
    if (!report || !report.ok || !report.finished || !report.bootId) {
        return { history: currentHistory, serviceStore: currentServices, cachedServices: null };
    }
    const nextHistory = mergeHistory(currentHistory, historyEntry(report), MAX_HISTORY);
    const nextServices = pruneServiceStore(currentServices, nextHistory, MAX_SERVICES_BOOTS);
    return {
        history: nextHistory,
        serviceStore: nextServices,
        cachedServices: nextServices[report.bootId] || null
    };
}

// Pure persistence rule when the running boot's service timings finish loading.
function recordBootServices(history, serviceStore, report, parsed) {
    const currentServices = isPlainObject(serviceStore) ? serviceStore : {};
    if (!report || !report.ok || !report.finished || !report.bootId || !parsed || !parsed.ok) {
        return currentServices;
    }
    const mergedHistory = mergeHistory(Array.isArray(history) ? history : [], historyEntry(report), MAX_HISTORY);
    return mergeServiceStore(currentServices, mergedHistory, report.bootId, parsed, MAX_SERVICES_BOOTS);
}

// "systemd-fsck@dev-disk-by\x2duuid-CDAD.service" -> "systemd-fsck@dev-disk-by-uuid-CDAD"
function unitLabel(name) {
    return String(name).replace(/\.service$/, "").replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) =>
        String.fromCharCode(parseInt(hex, 16))
    );
}

function byStartTime(a, b) {
    return a.startMs - b.startMs || b.ms - a.ms;
}

function byDurationDesc(a, b) {
    return b.ms - a.ms || a.startMs - b.startMs;
}

// Rows for the waterfall chart, one per unit, slowest first (like the
// Network tab of browser developer tools sorted by its Time column), or in
// the order they started.
//   opts.endMs  - right edge of the chart: the login screen or startup finished
//   opts.minMs  - hide units shorter than this, unless they are on the critical chain
//   opts.sortBy - 0 (default, slowest first) or SORT_DATE
// Returns [{ name, label, startMs, endMs, ms, critical, clipped }], where
// clipped means the unit was still starting at the right edge of the chart.
function buildWaterfall(parsed, opts) {
    const endMs = opts.endMs;
    const minMs = opts.minMs || 0;
    const critical = toLookupSet(parsed.chain);
    const rows = parsed.units.reduce((acc, u) => {
        const isCritical = critical[u.name] === true;
        const ms = u.endMs - u.startMs;
        // Zero-length chain links (sockets, for example) only add empty rows.
        if (!isDrawableUnit(u.name, isCritical) || u.startMs >= endMs || ms < 1 || (!isCritical && ms < minMs)) {
            return acc;
        }
        acc.push({
            name: u.name,
            label: unitLabel(u.name),
            startMs: u.startMs,
            endMs: Math.min(u.endMs, endMs),
            ms: Math.round(ms),
            critical: isCritical,
            // 1 ms of slack: the chart edge is rounded to whole milliseconds.
            clipped: u.endMs > endMs + 1
        });
        return acc;
    }, []);
    return rows.sort(opts.sortBy === SORT_DATE ? byStartTime : byDurationDesc);
}

// Round tick marks for a time axis from fromMs to toMs drawn widthPx wide,
// at least minGapPx apart. Returns the tick times in ms.
function axisTicks(fromMs, toMs, widthPx, minGapPx) {
    const span = toMs - fromMs;
    if (!(span > 0) || !(widthPx > 0)) {
        return [];
    }
    const steps = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 30000, 60000];
    const step = steps.find((s) => s * widthPx / span >= minGapPx) || steps[steps.length - 1];
    const ticks = [];
    for (let t = Math.ceil(fromMs / step) * step; t <= toMs; t += step) {
        ticks.push(t);
    }
    return ticks;
}

// Domain bounds for the waterfall time axis (all values in ms on the kernel
// clock, plus offsetMs to shift to power-on time).
function waterfallAxis(report, stages, rows) {
    const hasLogin = !!(report && report.marks && hasValue(report.marks.login));
    const endMs = report && report.marks ? (report.marks.finish || report.marks.login || 0) : 0;
    const offsetMs = report && Array.isArray(report.segments) ? kernelOffsetMs(report.segments) : 0;
    let fromMs = 0;
    if (Array.isArray(stages) && stages.length > 0) {
        fromMs = stages[0].startMs;
    } else if (Array.isArray(rows) && rows.length > 0) {
        const earliest = rows.reduce((min, r) => Math.min(min, r.startMs), Infinity);
        fromMs = Math.floor(earliest / 100) * 100;
    }
    const loginMs = hasLogin ? report.marks.login : null;
    return {
        hasLogin: hasLogin,
        unitStages: hasLogin ? ["initrd", "system", "after"] : ["initrd", "system"],
        offsetMs: offsetMs,
        fromMs: fromMs,
        endMs: endMs,
        spanMs: Math.max(1, endMs - fromMs),
        loginMs: loginMs,
        showLoginMarker: hasLogin && loginMs > fromMs && loginMs <= endMs + 1
    };
}

// Clamped 0..1 position of a timestamp along [fromMs, endMs].
function axisFraction(ms, fromMs, endMs) {
    const span = Math.max(1, endMs - fromMs);
    return (clamp(ms, fromMs, endMs) - fromMs) / span;
}

// ---------------------------------------------------------------------------
// Layer 5: Boot report (Markdown + CSV)
//
// A short Markdown document with all the data in one CSV block, to paste into
// a spreadsheet, a bug report or an AI assistant. The report is always in
// English with a fixed structure, so tools can read it.

// The KEY=VALUE lines printed by INFO_COMMAND (before the service timings).
function parseReportInfo(text) {
    const kv = parseKeyValues(String(text || "").split(/\n\[/)[0]);
    return { os: kv.ReportOs || "", kernel: kv.ReportKernel || "", systemd: kv.ReportSystemd || "" };
}

// "2026-12-17T20:04:12-03:00" for a Unix time in seconds and a UTC offset
// in minutes (east positive, as Qt and ISO 8601 count it).
function isoTime(epochSec, offsetMin) {
    if (!(epochSec > 0)) {
        return "";
    }
    const d = new Date((epochSec + offsetMin * 60) * 1000);
    const two = (n) => (n < 10 ? "0" : "") + n;
    const abs = Math.abs(offsetMin);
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
    const s = hasValue(value) ? String(value) : "";
    return /[",\r\n]/.test(s) ? "\"" + s.replace(/"/g, "\"\"") + "\"" : s;
}

function csvRow(fields) {
    return fields.map(csvField).join(",");
}

// Wraps prose at 80 columns (tables and code blocks are left as they are).
// The first line starts with firstPrefix, the others with restPrefix.
function wrapText(text, firstPrefix, restPrefix) {
    const state = String(text).split(/\s+/).reduce((acc, word) => {
        if (!acc.empty && acc.line.length + 1 + word.length > 80) {
            acc.lines.push(acc.line);
            return { lines: acc.lines, line: restPrefix + word, empty: false };
        }
        return { lines: acc.lines, line: acc.line + (acc.empty ? "" : " ") + word, empty: false };
    }, { lines: [], line: firstPrefix, empty: true });
    return state.lines.concat([state.line]).join("\n");
}

function bullet(text) {
    return wrapText(text, "- ", "  ");
}

// A Markdown table with padded columns, so it also reads well as plain text.
function markdownTable(header, rows) {
    const cell = (v) => String(v).replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
    const all = [header].concat(rows).map((r) => r.map(cell));
    const widths = header.map((_, c) =>
        Math.max(3, all.reduce((max, r) => Math.max(max, r[c].length), 0))
    );
    const line = (r) => "| " + r.map((v, c) => v + " ".repeat(widths[c] - v.length)).join(" | ") + " |";
    const rule = "| " + widths.map((w) => "-".repeat(w)).join(" | ") + " |";
    return [line(all[0]), rule].concat(all.slice(1).map(line)).join("\n");
}

function formatMsOrMissing(v) {
    return hasValue(v) ? v + " ms" : "Not available";
}

function bootStageCsvRows(boot, bootTime) {
    const id = journalBootId(boot.id);
    return STAGES.reduce((acc, stage, i) => {
        const stageMs = boot.ms[i] || 0;
        acc.rows.push(csvRow([id, bootTime, "stage", stage, acc.start, stageMs, ""]));
        return { start: acc.start + stageMs, rows: acc.rows };
    }, { start: 0, rows: [] }).rows;
}

function bootUnitCsvRows(bootId, bootTime, report, services) {
    const id = journalBootId(bootId);
    const offset = kernelOffsetMs(report.segments);
    const units = buildWaterfall(services, { endMs: Infinity, minMs: 0, sortBy: SORT_DATE });
    return units.map((u) =>
        csvRow([id, bootTime, "unit", u.name, Math.round(offset + u.startMs), u.ms, u.critical ? "true" : "false"])
    );
}

function buildReportCsv(boots, report, services, formatTime) {
    const header = ["boot_id", "boot_time", "kind", "name", "start_ms", "duration_ms", "critical"].join(",");
    return boots.reduce((acc, boot) => {
        const bootTime = formatTime(boot.epoch);
        const stageLines = bootStageCsvRows(boot, bootTime);
        const includeUnits = !!(services && report && boot.id === report.bootId);
        const unitLines = includeUnits ? bootUnitCsvRows(boot.id, bootTime, report, services) : [];
        return {
            lines: acc.lines.concat(stageLines, unitLines),
            unitCount: includeUnits ? unitLines.length : acc.unitCount
        };
    }, { lines: [header], unitCount: 0 });
}

function formatSystemSection(input, formatTime) {
    return [
        "## System", "",
        markdownTable(["Field", "Value"], [
            ["Report format", "`" + REPORT_FORMAT + "`"],
            ["Widget version", input.version || "Not available"],
            ["Exported at", formatTime(input.now)],
            ["Operating system", input.info.os || "Not available"],
            ["Kernel", input.info.kernel || "Not available"],
            ["systemd", input.info.systemd || "Not available"]
        ]), ""
    ];
}

function formatLatestBootSection(report, formatTime) {
    if (!report || !report.ok) {
        return ["## Latest boot", "", "Not available: systemd reported no boot timestamps.", ""];
    }
    return [
        "## Latest boot", "",
        markdownTable(["Field", "Value"], [
            ["Boot ID", "`" + journalBootId(report.bootId) + "`"],
            ["Kernel started at", formatTime(report.bootEpoch) || "Not available"],
            ["Login screen", report.displayManager ? "`" + report.displayManager + ".service`" : "None"],
            ["Power on to login screen", formatMsOrMissing(report.loginMs)],
            ["Power on to startup finished", report.finished ? formatMsOrMissing(report.totalMs) : "Still starting"]
        ]), ""
    ];
}

function formatCriticalChainSection(services, hasLogin) {
    if (!services || services.chain.length === 0) {
        return [
            "## Critical chain", "",
            wrapText("Not available: systemd-analyze reports it only after startup finished.", "", ""), ""
        ];
    }
    return [
        "## Critical chain", "",
        wrapText("From `systemd-analyze critical-chain`, latest boot. Each unit waited for the one"
                 + " after it, from " + (hasLogin ? "the login screen" : "the end of startup")
                 + " back to the earliest.", "", ""), ""
    ].concat(
        services.chain.map((name, i) => (i + 1) + ". `" + name + "`"),
        [""]
    );
}

function formatNotesSection(services, unitCount) {
    return [
        "## Notes", "",
        bullet("Rows are grouped by boot, newest first. Each boot lists its six stages in boot order,"
               + " then its units by start time."),
        bullet("A stage of 0 ms did not happen or was not recorded, for example a boot without an initramfs."),
        services
            ? bullet("Unit rows exist only for the latest boot (" + unitCount + " rows): services, mounts,"
                     + " swaps, sockets and automounts that took 1 ms or more, and devices on the critical chain.")
            : bullet("No unit rows: systemd-analyze reports unit timings only after startup finished."),
        bullet("Older boots come from the widget's own history, so boots where the widget did not run are missing."),
        ""
    ];
}

// Builds the report. input:
//   version   - widget version
//   now       - export time, Unix seconds
//   tzOffset  - function (epochSec) -> local UTC offset in minutes
//   info      - parseReportInfo() result
//   report    - computeReport() result for the running boot
//   history   - saved boots (parseHistory), any order
//   services  - parseServices() result for the running boot, or null
function buildReport(input) {
    const report = input.report;
    const tz = input.tzOffset || (() => 0);
    const formatTime = (epoch) => isoTime(epoch, tz(epoch));
    const boots = bootsWithLive(input.history, report);
    const services = input.services && input.services.ok ? input.services : null;
    const hasLogin = !!(report && hasValue(report.loginMs));
    const csv = buildReportCsv(boots, report, services, formatTime);
    const stageRowsTable = STAGES.map((k) => ["`" + k + "`", REPORT_STAGES[k]]);

    return [
        "# Boot Time report", "",
        wrapText("Boot timings recorded by the Boot Time widget for KDE Plasma."
                 + " All times are whole milliseconds.", "", ""), ""
    ].concat(
        formatSystemSection(input, formatTime),
        formatLatestBootSection(report, formatTime),
        formatCriticalChainSection(services, hasLogin),
        ["## Columns", "", markdownTable(["Column", "Meaning"], REPORT_COLUMNS), ""],
        ["## Stages", "", markdownTable(["Key", "Stage"], stageRowsTable), ""],
        formatNotesSection(services, csv.unitCount),
        ["## Data", "", "```csv"],
        csv.lines,
        ["```", ""]
    ).join("\n");
}
