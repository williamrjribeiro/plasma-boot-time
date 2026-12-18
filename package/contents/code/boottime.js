.pragma library
// SPDX-License-Identifier: GPL-3.0-or-later
//
// Pure calculations and data definitions for the Boot Time widget: read
// systemd's boot timestamps, split them into boot stages, keep a short history
// of previous boots and build the waterfall and Markdown/CSV report.
// No Qt or Plasma APIs are used here so all logic can be unit-tested with node.

/**
 * @typedef {"firmware"|"loader"|"kernel"|"initrd"|"system"|"after"} StageKey
 */

/**
 * @typedef {{ key: StageKey, ms: number }} Segment
 */

/**
 * @typedef {{ key: StageKey, ms: number, slot: number }} VisibleSegment
 */

/**
 * @typedef {{ key: StageKey, startMs: number, endMs: number, ms: number, slot: number }} StageRow
 */

/**
 * @typedef {{ userspace: number, login: number|null, finish: number|null }} ReportMarks
 */

/**
 * @typedef {{
 *   ok: true,
 *   finished: boolean,
 *   bootId: string,
 *   bootEpoch: number,
 *   displayManager: string,
 *   segments: Segment[],
 *   loginMs: number|null,
 *   totalMs: number|null,
 *   marks: ReportMarks
 * } | {
 *   ok: false,
 *   error: string,
 *   retryable: boolean
 * }} BootReport
 */

/**
 * @typedef {{ id: string, epoch: number, loginMs: number|null, ms: number[] }} HistoryEntry
 */

/**
 * @typedef {{ name: string, startMs: number, endMs: number }} ServiceUnit
 */

/**
 * @typedef {{
 *   ok: boolean,
 *   error: string|null,
 *   retryable: boolean,
 *   units: ServiceUnit[],
 *   chain: string[]
 * }} ParsedServices
 */

/**
 * @typedef {{ units: ServiceUnit[], chain: string[] }} ServiceStoreEntry
 */

/**
 * @typedef {Object.<string, ServiceStoreEntry>} ServiceStore
 */

/**
 * @typedef {{
 *   history: HistoryEntry[],
 *   serviceStore: ServiceStore,
 *   cachedServices: ServiceStoreEntry|null
 * }} BootStoreSync
 */

/**
 * @typedef {{
 *   name: string,
 *   label: string,
 *   startMs: number,
 *   endMs: number,
 *   ms: number,
 *   critical: boolean,
 *   clipped: boolean
 * }} WaterfallRow
 */

/**
 * @typedef {{ endMs: number, minMs?: number, sortBy?: number }} WaterfallOptions
 */

/**
 * @typedef {{
 *   hasLogin: boolean,
 *   unitStages: StageKey[],
 *   offsetMs: number,
 *   fromMs: number,
 *   endMs: number,
 *   spanMs: number,
 *   loginMs: number|null,
 *   showLoginMarker: boolean
 * }} WaterfallAxis
 */

/**
 * @typedef {{ os: string, kernel: string, systemd: string }} ReportInfo
 */

/**
 * @typedef {{
 *   version: string,
 *   now: number,
 *   tzOffset?: function(number): number,
 *   info: ReportInfo,
 *   report: BootReport|null,
 *   history: HistoryEntry[],
 *   services: ParsedServices|null
 * }} BuildReportInput
 */

// ---------------------------------------------------------------------------
// Layer 0: Data & configuration constants (inert facts)

// One shell command, read-only, no root needed. Prints KEY=VALUE lines.
// Monotonic timestamps are in microseconds. Firmware and loader values count
// backwards from the moment the kernel started (systemd's convention).
const COMMAND =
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
const SERVICES_COMMAND =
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
const INFO_COMMAND =
    "printf 'ReportOs=%s\\n' \"$(sed -n 's/^PRETTY_NAME=//p' /etc/os-release 2>/dev/null | tr -d '\\\"')\";"
    + " printf 'ReportKernel=%s\\n' \"$(uname -r)\";"
    + " printf 'ReportSystemd=%s\\n' \"$(systemctl --version | sed -n '1s/^systemd //p')\"";
const EXPORT_COMMAND = `${INFO_COMMAND}; echo; ${SERVICES_COMMAND}`;

// Stage order is fixed: it is the order of the bar segments and of the
// categorical color slots, so a stage always keeps its color.
const STAGES = ["firmware", "loader", "kernel", "initrd", "system", "after"];

// Boots kept in the stored history; the settings choose how many are shown.
const MAX_HISTORY = 30;
// Boots shown in the list. The list is always newest first.
const MAX_LIST = 5;
// Service timings are kept for the newest boots, so every boot the list can
// open has its waterfall. The list shows five at most; keeping five here means
// the saved details do not depend on the "Boots in the list" setting.
const MAX_SERVICES_BOOTS = 5;
// The "Sort services by" setting: 0 sorts by duration (slowest first),
// SORT_DATE by the order the services started.
const SORT_DATE = 1;

// Categorical slots 1-6, validated for colorblind separation and contrast
// (light on #ffffff, dark on the Sweet/Dr460nized surface #181b28).
const PALETTE_LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17"];
const PALETTE_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23"];
// The same six hues, darkened for text on a light surface (at least 5:1
// contrast on #ffffff). The dark palette above already reads well on the dark
// surface, so it is used for both bars and text there.
const TEXT_PALETTE_LIGHT = ["#1d6eca", "#be470a", "#007b63", "#916400", "#d21c66", "#008015"];

// Unit types that do work worth showing. Devices are shown only when they are
// on the critical chain (then their block is the wait for the disk). Targets,
// slices and scopes only mark states and are never drawn.
const UNIT_TYPES = /\.(service|mount|swap|socket|automount)$/;
const CRITICAL_ONLY_TYPES = /\.device$/;

// Bump REPORT_FORMAT whenever a section, column or meaning changes.
const REPORT_FORMAT = "boot-time-report/1";

const REPORT_COLUMNS = [
    ["`boot_id`", "Boot ID, as `journalctl --list-boots` prints it; `journalctl -b <boot_id>` shows that boot's log"],
    ["`boot_time`", "When the kernel started, ISO 8601 with the UTC offset"],
    ["`kind`", "`stage` for a boot stage, `unit` for a systemd unit"],
    ["`name`", "Stage key (see Stages) or systemd unit name"],
    ["`start_ms`", "Milliseconds from power on to the start"],
    ["`duration_ms`", "Milliseconds it took"],
    ["`critical`", "Units only: `true` when the unit is on the critical chain, otherwise `false`"]
];

const REPORT_STAGES = {
    firmware: "UEFI or BIOS starts the hardware",
    loader: "The bootloader (GRUB or systemd-boot) loads the kernel",
    kernel: "The Linux kernel starts the hardware drivers",
    initrd: "The initramfs finds and mounts the root file system",
    system: "systemd starts services until the login screen (or until startup finished, without one)",
    after: "Services still starting after the login screen appeared"
};

// ---------------------------------------------------------------------------
// Layer 1: General pure utilities & copy-on-write primitives

/**
 * Checks whether a value is neither `null` nor `undefined`.
 *
 * @param {*} value
 * @returns {boolean}
 */
function hasValue(value) {
    return value !== null && value !== undefined;
}

/**
 * Checks whether a value is a non-null, non-array plain object.
 *
 * @param {*} value
 * @returns {boolean}
 */
function isPlainObject(value) {
    return !!value && typeof value === "object" && !Array.isArray(value);
}

/**
 * Converts a value to a positive finite number, or `0` otherwise.
 *
 * @param {*} value
 * @returns {number}
 */
function toNumber(value) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Checks whether a persisted numeric field is a finite non-negative number.
 *
 * @param {*} value
 * @returns {boolean}
 */
function isSavedNumber(value) {
    return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * Converts microseconds to non-negative whole milliseconds.
 *
 * @param {number} us
 * @returns {number}
 */
function usToMs(us) {
    return Math.max(0, Math.round(us / 1000));
}

/**
 * Clamps a numeric value to the inclusive range `[min, max]`.
 *
 * @param {number} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
function clamp(value, min, max) {
    return Math.max(min, Math.min(value, max));
}

/**
 * Copy-on-write single-key object update (Qt 6 V4 does not support `{ ...obj }`).
 *
 * @template T
 * @param {Object.<string, T>} obj
 * @param {string} key
 * @param {T} value
 * @returns {Object.<string, T>}
 */
function objectSet(obj, key, value) {
    return Object.assign({}, obj, { [key]: value });
}

/**
 * Comparator that sorts boot entries newest first by `epoch`.
 *
 * @param {{ epoch?: number }} a
 * @param {{ epoch?: number }} b
 * @returns {number}
 */
function byNewestFirst(a, b) {
    return (b.epoch || 0) - (a.epoch || 0);
}

/**
 * Parses `KEY=VALUE` lines into a string dictionary, ignoring invalid lines.
 *
 * @param {string|null|undefined} text
 * @returns {Object.<string, string>}
 */
function parseKeyValues(text) {
    return String(text ?? "").split("\n").reduce((acc, rawLine) => {
        const line = rawLine.trim();
        const eq = line.indexOf("=");
        if (eq > 0) {
            acc[line.slice(0, eq)] = line.slice(eq + 1);
        }
        return acc;
    }, {});
}

/**
 * Computes relative luminance of a Qt color's `0..1` RGB channels and returns
 * `true` when below `0.5` (dark surface).
 *
 * @param {number} r
 * @param {number} g
 * @param {number} b
 * @returns {boolean}
 */
function isDark(r, g, b) {
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) < 0.5;
}

// ---------------------------------------------------------------------------
// Layer 2: Stage & segment abstraction barrier

/**
 * Returns the fixed categorical slot index (`0..5`) for a boot stage key, or `-1`.
 *
 * @param {string} key
 * @returns {number}
 */
function stageSlot(key) {
    return STAGES.indexOf(key);
}

/**
 * Looks up a stage's color by its key in a light or dark palette so every bar
 * and legend keeps the same stage color regardless of ordering or visibility.
 *
 * @param {string[]|null|undefined} colors
 * @param {string} key
 * @returns {string|undefined}
 */
function stageColor(colors, key) {
    const slot = stageSlot(key);
    return slot >= 0 && colors ? colors[slot] : undefined;
}

/**
 * Returns the duration in milliseconds of the given stage within `segments`, or `0`.
 *
 * @param {Segment[]|undefined} [segments=[]]
 * @param {StageKey} key
 * @returns {number}
 */
function segmentMs(segments = [], key) {
    return segments.find((s) => s.key === key)?.ms || 0;
}

/**
 * Milliseconds from power on to kernel start (firmware + bootloader), used to
 * convert between systemd's kernel clock and the power-on clock.
 *
 * @param {Segment[]|undefined} [segments=[]]
 * @returns {number}
 */
function kernelOffsetMs(segments = []) {
    return segmentMs(segments, "firmware") + segmentMs(segments, "loader");
}

/**
 * Sums the `ms` field across all segments.
 *
 * @param {Array<{ ms: number }>|undefined} [segments=[]]
 * @returns {number}
 */
function sumMs(segments = []) {
    return segments.reduce((total, { ms }) => total + ms, 0);
}

/**
 * Filters out zero-duration stages and attaches each stage's fixed color slot.
 *
 * @param {Segment[]|undefined} [segments=[]]
 * @returns {VisibleSegment[]}
 */
function visibleSegments(segments = []) {
    return segments
        .filter(({ ms }) => ms > 0)
        .map(({ key, ms }) => ({ key, ms, slot: stageSlot(key) }));
}

/**
 * Returns a copy of `parts` sorted slowest first, keeping boot order on ties.
 * Each part keeps its `slot` so its color follows the stage.
 *
 * @param {VisibleSegment[]} parts
 * @returns {VisibleSegment[]}
 */
function slowestFirst(parts) {
    return [...parts].sort((a, b) => b.ms - a.ms || a.slot - b.slot);
}

// ---------------------------------------------------------------------------
// Layer 3: Boot reports & history entries

/**
 * Turns parsed `COMMAND` key-value output into a structured boot report or a
 * classified diagnostic error.
 *
 * @param {Object.<string, string>|null|undefined} kv
 * @returns {BootReport}
 */
function computeReport(kv) {
    if (kv?.DiagError) {
        const retryable = kv.DiagError !== "no-systemctl" && kv.DiagError !== "not-systemd";
        return { ok: false, error: kv.DiagError, retryable };
    }
    const userspace = toNumber(kv?.UserspaceTimestampMonotonic);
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
    const segments = STAGES.map((key) => ({ key, ms: usToMs(stageUs[key]) }));

    return {
        ok: true,
        finished: finishTs > 0,
        bootId: kv.BootId || "",
        bootEpoch: toNumber(kv.BootEpoch),
        displayManager: hasDm ? String(kv.DMId || "").replace(/\.service$/, "") : "",
        segments,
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

/**
 * Builds waterfall rows for boot stages before the login screen in boot order
 * on the kernel clock (firmware and bootloader are negative). Stages of 0 ms
 * and `"after"` are omitted.
 *
 * @param {BootReport|null|undefined} report
 * @returns {StageRow[]}
 */
function stageRows(report) {
    if (!report?.ok || !Array.isArray(report.segments)) {
        return [];
    }
    const offset = kernelOffsetMs(report.segments);
    return STAGES.reduce((acc, key, slot) => {
        const ms = segmentMs(report.segments, key);
        const rows = ms > 0 && key !== "after"
            ? [...acc.rows, { key, startMs: acc.at - offset, endMs: acc.at + ms - offset, ms, slot }]
            : acc.rows;
        return { at: acc.at + ms, rows };
    }, { at: 0, rows: [] }).rows;
}

/**
 * Classifies which boot stage a systemd unit started in (`"initrd"`, `"system"`,
 * or `"after"`), using `startMs` on the kernel clock.
 *
 * @param {number} startMs
 * @param {BootReport|null|undefined} report
 * @returns {StageKey|null}
 */
function unitStage(startMs, report) {
    const marks = report?.marks;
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

/**
 * Converts a live boot report into its compact persisted history representation.
 *
 * @param {BootReport} report
 * @returns {HistoryEntry}
 */
function historyEntry(report) {
    return {
        id: report.bootId,
        epoch: report.bootEpoch,
        loginMs: report.loginMs,
        ms: report.segments.map(({ ms }) => ms)
    };
}

/**
 * Validates that a parsed JSON element has the shape of a `HistoryEntry`.
 *
 * @param {*} e
 * @returns {boolean}
 */
function isValidEntry(e) {
    return !!e && typeof e.id === "string" && e.id.length > 0
        && Array.isArray(e.ms) && e.ms.length === STAGES.length;
}

/**
 * Parses persisted boot history JSON, dropping malformed entries and returning
 * `[]` on empty or invalid input.
 *
 * @param {string|null|undefined} text
 * @returns {HistoryEntry[]}
 */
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

/**
 * Inserts or replaces `entry` in `list`, sorted newest first and capped at `max`.
 *
 * @param {HistoryEntry[]} list
 * @param {HistoryEntry} entry
 * @param {number} max
 * @returns {HistoryEntry[]}
 */
function mergeHistory(list, entry, max) {
    return [...list.filter(({ id }) => id !== entry.id), entry]
        .sort(byNewestFirst)
        .slice(0, Math.max(1, max));
}

/**
 * Merges saved boot history with the running boot (if valid), newest first.
 * Uses an ephemeral `"current"` id when `/proc/.../boot_id` was unavailable.
 *
 * @param {HistoryEntry[]|undefined} [history=[]]
 * @param {BootReport|null|undefined} report
 * @returns {HistoryEntry[]}
 */
function bootsWithLive(history = [], report) {
    const list = [...history];
    if (report?.ok) {
        const entry = report.bootId ? historyEntry(report) : objectSet(historyEntry(report), "id", "current");
        return mergeHistory(list, entry, list.length + 1);
    }
    return list.sort(byNewestFirst);
}

/**
 * Returns the boots to display in the list: saved history merged with the
 * running boot, newest first, capped at `clamp(max, 1, MAX_LIST)`.
 *
 * @param {HistoryEntry[]} history
 * @param {BootReport|null|undefined} report
 * @param {number|undefined} max
 * @returns {HistoryEntry[]}
 */
function listBoots(history, report, max) {
    return bootsWithLive(history, report).slice(0, clamp(max || MAX_LIST, 1, MAX_LIST));
}

/**
 * Expands a compact history entry's 6-element `ms` array into named stage segments.
 *
 * @param {HistoryEntry} entry
 * @returns {Segment[]}
 */
function entrySegments(entry) {
    return STAGES.map((key, i) => ({ key, ms: entry.ms[i] || 0 }));
}

/**
 * Returns stage-bar segments for one boot up to the login screen, zeroing `"after"`.
 *
 * @param {HistoryEntry} entry
 * @returns {Segment[]}
 */
function barSegments(entry) {
    return entrySegments(entry).map((s) => (s.key === "after" ? { key: s.key, ms: 0 } : s));
}

/**
 * Returns displayable bar parts for one boot: visible stages up to the login
 * screen, slowest first, each keeping its stage color slot.
 *
 * @param {HistoryEntry|null|undefined} entry
 * @returns {VisibleSegment[]}
 */
function barParts(entry) {
    return entry ? slowestFirst(visibleSegments(barSegments(entry))) : [];
}

/**
 * Returns the longest stage-bar duration across `entries` (shared scale for older rows).
 *
 * @param {HistoryEntry[]|undefined} [entries=[]]
 * @returns {number}
 */
function maxBarMs(entries = []) {
    return entries.reduce((max, entry) => Math.max(max, sumMs(barSegments(entry))), 0);
}

/**
 * Returns time to the login screen for a history entry, or total boot time
 * when there was no login screen.
 *
 * @param {HistoryEntry} entry
 * @returns {number}
 */
function entryLoginMs(entry) {
    return entry.loginMs ?? sumMs(entrySegments(entry));
}

/**
 * Returns total boot duration (power on to startup finished) for a history entry.
 *
 * @param {HistoryEntry} entry
 * @returns {number}
 */
function entryTotalMs(entry) {
    return sumMs(entrySegments(entry));
}

/**
 * Rebuilds a waterfall-compatible `BootReport` from a persisted history entry.
 * Marks count from kernel start just like live reports.
 *
 * @param {HistoryEntry|null|undefined} entry
 * @returns {BootReport|null}
 */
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
        displayManager: "",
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

/**
 * Checks whether a systemd unit type should appear in the service waterfall.
 *
 * @param {string} name
 * @param {boolean} isCritical
 * @returns {boolean}
 */
function isDrawableUnit(name, isCritical) {
    return UNIT_TYPES.test(name) || (isCritical && CRITICAL_ONLY_TYPES.test(name));
}

/**
 * Extracts and JSON-parses the `systemd-analyze plot --json=short` array line
 * along with the trailing `critical-chain` output lines.
 *
 * @param {string[]} lines
 * @returns {{ list: Array<Object>|null, chainLines: string[] }}
 */
function parsePlotSection(lines) {
    const index = lines.findIndex((line) => line.trim().startsWith("["));
    if (index < 0) {
        return { list: null, chainLines: [] };
    }
    let list = null;
    try {
        list = JSON.parse(lines[index].trim());
    } catch (e) {
        list = null;
    }
    return { list, chainLines: lines.slice(index + 1) };
}

/**
 * Converts raw `systemd-analyze plot` JSON records into millisecond `ServiceUnit` items.
 *
 * @param {Array<Object>} list
 * @returns {ServiceUnit[]}
 */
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

/**
 * Extracts systemd unit names from `systemd-analyze critical-chain` tree lines.
 *
 * @param {string[]} lines
 * @returns {string[]}
 */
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

/**
 * Parses combined `SERVICES_COMMAND` output into unit timings and critical-chain
 * unit names, or returns a classified diagnostic error.
 *
 * @param {string|null|undefined} text
 * @returns {ParsedServices}
 */
function parseServices(text) {
    const raw = String(text ?? "");
    const lines = raw.split("\n");
    const section = parsePlotSection(lines);
    if (!Array.isArray(section.list)) {
        const kv = parseKeyValues(raw);
        const error = kv.DiagError || (/not yet finished/i.test(raw) ? "boot-not-finished" : "no-data");
        const retryable = error !== "no-systemd-analyze" && error !== "old-systemd";
        return { ok: false, error, retryable, units: [], chain: [] };
    }
    return {
        ok: true,
        error: null,
        retryable: false,
        units: parsePlotUnits(section.list),
        chain: parseCriticalChain(section.chainLines)
    };
}

/**
 * Returns a shallow copy of a service unit record.
 *
 * @param {ServiceUnit} unit
 * @returns {ServiceUnit}
 */
function copyUnit({ name, startMs, endMs }) {
    return { name, startMs, endMs };
}

/**
 * Filters parsed services down to the minimal subset the waterfall can draw
 * (drawable units >= 1 ms plus critical-chain devices) for compact storage.
 *
 * @param {ParsedServices|null|undefined} parsed
 * @returns {ServiceStoreEntry|null}
 */
function compactServices(parsed) {
    if (!parsed?.ok) {
        return null;
    }
    const critical = new Set(parsed.chain);
    const units = parsed.units
        .filter((u) => isDrawableUnit(u.name, critical.has(u.name)) && u.endMs - u.startMs >= 1)
        .map(copyUnit);
    return { units, chain: [...parsed.chain] };
}

/**
 * Validates that a persisted service unit object has valid name and timings.
 *
 * @param {*} u
 * @returns {boolean}
 */
function isValidSavedUnit(u) {
    return !!u && typeof u.name === "string" && u.name.length > 0
        && isSavedNumber(u.startMs) && isSavedNumber(u.endMs) && u.endMs >= u.startMs;
}

/**
 * Sanitizes one stored boot's service entry, dropping broken units/chain items
 * and rejecting entries with no usable units.
 *
 * @param {*} entry
 * @returns {ServiceStoreEntry|null}
 */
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
    return { units, chain };
}

/**
 * Parses persisted service timings JSON keyed by boot ID, returning `{}` on error.
 *
 * @param {string|null|undefined} text
 * @returns {ServiceStore}
 */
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
    return Object.entries(raw).reduce((out, [id, value]) => {
        if (!id) {
            return out;
        }
        const entry = cleanServiceEntry(value);
        if (entry) {
            out[id] = entry;
        }
        return out;
    }, {});
}

/**
 * Clamps the maximum number of boots kept in the service store to `[1, MAX_SERVICES_BOOTS]`.
 *
 * @param {number|undefined} max
 * @returns {number}
 */
function serviceLimit(max) {
    return clamp(max || MAX_SERVICES_BOOTS, 1, MAX_SERVICES_BOOTS);
}

/**
 * Keeps only service timings for the newest boots in `list` (up to `max`).
 *
 * @param {ServiceStore|null|undefined} store
 * @param {HistoryEntry[]} list
 * @param {number|undefined} [max]
 * @returns {ServiceStore}
 */
function pruneServiceStore(store, list, max) {
    if (!isPlainObject(store) || !Array.isArray(list)) {
        return {};
    }
    return list.slice(0, serviceLimit(max)).reduce((out, item) => {
        const id = item?.id;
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

/**
 * Saves compacted timings for `bootId` into `store` (copy-on-write) and prunes
 * boots outside the newest `max` entries of `list`.
 *
 * @param {ServiceStore|null|undefined} store
 * @param {HistoryEntry[]} list
 * @param {string} bootId
 * @param {ParsedServices|null|undefined} parsed
 * @param {number|undefined} [max]
 * @returns {ServiceStore}
 */
function mergeServiceStore(store, list, bootId, parsed, max) {
    const current = isPlainObject(store) ? store : {};
    const compact = compactServices(parsed);
    if (!bootId || !compact || compact.units.length === 0) {
        return pruneServiceStore(current, list, max);
    }
    return pruneServiceStore(objectSet(current, bootId, compact), list, max);
}

/**
 * Pure persistence rule when a finished boot report arrives: merges the boot
 * into history, prunes saved service timings to the newest five boots, and
 * returns any already-saved timings for this boot (e.g. after a shell restart).
 *
 * @param {HistoryEntry[]} history
 * @param {ServiceStore} serviceStore
 * @param {BootReport|null|undefined} report
 * @returns {BootStoreSync}
 */
function syncBootStores(history, serviceStore, report) {
    const currentHistory = Array.isArray(history) ? history : [];
    const currentServices = isPlainObject(serviceStore) ? serviceStore : {};
    if (!report?.ok || !report.finished || !report.bootId) {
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

/**
 * Pure persistence rule when the running boot's service timings finish loading.
 *
 * @param {HistoryEntry[]} history
 * @param {ServiceStore} serviceStore
 * @param {BootReport|null|undefined} report
 * @param {ParsedServices|null|undefined} parsed
 * @returns {ServiceStore}
 */
function recordBootServices(history, serviceStore, report, parsed) {
    const currentServices = isPlainObject(serviceStore) ? serviceStore : {};
    if (!report?.ok || !report.finished || !report.bootId || !parsed?.ok) {
        return currentServices;
    }
    const mergedHistory = mergeHistory(Array.isArray(history) ? history : [], historyEntry(report), MAX_HISTORY);
    return mergeServiceStore(currentServices, mergedHistory, report.bootId, parsed, MAX_SERVICES_BOOTS);
}

/**
 * Formats a systemd unit name for display by stripping `.service` and decoding
 * `\xHH` escapes (e.g. `"systemd-fsck@dev-disk-by\\x2duuid-CDAD.service"`).
 *
 * @param {string} name
 * @returns {string}
 */
function unitLabel(name) {
    return String(name).replace(/\.service$/, "").replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) =>
        String.fromCharCode(parseInt(hex, 16))
    );
}

/**
 * Comparator sorting waterfall rows by start time ascending, then duration descending.
 *
 * @param {WaterfallRow} a
 * @param {WaterfallRow} b
 * @returns {number}
 */
function byStartTime(a, b) {
    return a.startMs - b.startMs || b.ms - a.ms;
}

/**
 * Comparator sorting waterfall rows by duration descending, then start time ascending.
 *
 * @param {WaterfallRow} a
 * @param {WaterfallRow} b
 * @returns {number}
 */
function byDurationDesc(a, b) {
    return b.ms - a.ms || a.startMs - b.startMs;
}

/**
 * Builds waterfall chart rows from parsed or saved service timings, sorted
 * slowest first by default or by start time when `sortBy === SORT_DATE`.
 *
 * @param {ParsedServices|ServiceStoreEntry} parsed
 * @param {WaterfallOptions} [opts={}]
 * @returns {WaterfallRow[]}
 */
function buildWaterfall(parsed, { endMs, minMs = 0, sortBy } = {}) {
    const critical = new Set(parsed.chain);
    const rows = parsed.units.reduce((acc, u) => {
        const isCritical = critical.has(u.name);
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
    return rows.sort(sortBy === SORT_DATE ? byStartTime : byDurationDesc);
}

/**
 * Computes round tick positions (in ms) along `[fromMs, toMs]` drawn `widthPx`
 * wide with at least `minGapPx` between consecutive ticks.
 *
 * @param {number} fromMs
 * @param {number} toMs
 * @param {number} widthPx
 * @param {number} minGapPx
 * @returns {number[]}
 */
function axisTicks(fromMs, toMs, widthPx, minGapPx) {
    const span = toMs - fromMs;
    if (!(span > 0) || !(widthPx > 0)) {
        return [];
    }
    const steps = [100, 200, 500, 1000, 2000, 5000, 10000, 20000, 30000, 60000];
    const step = steps.find((s) => s * widthPx / span >= minGapPx) ?? steps[steps.length - 1];
    const ticks = [];
    for (let t = Math.ceil(fromMs / step) * step; t <= toMs; t += step) {
        ticks.push(t);
    }
    return ticks;
}

/**
 * Computes domain bounds for the waterfall time axis (in ms on the kernel clock,
 * plus `offsetMs` to shift timestamps to power-on time).
 *
 * @param {BootReport|null|undefined} report
 * @param {StageRow[]|null|undefined} stages
 * @param {Array<{ startMs: number }>|null|undefined} rows
 * @returns {WaterfallAxis}
 */
function waterfallAxis(report, stages, rows) {
    const hasLogin = hasValue(report?.marks?.login);
    const endMs = report?.marks?.finish || report?.marks?.login || 0;
    const offsetMs = Array.isArray(report?.segments) ? kernelOffsetMs(report.segments) : 0;
    let fromMs = 0;
    if (Array.isArray(stages) && stages.length > 0) {
        fromMs = stages[0].startMs;
    } else if (Array.isArray(rows) && rows.length > 0) {
        const earliest = rows.reduce((min, { startMs }) => Math.min(min, startMs), Infinity);
        fromMs = Math.floor(earliest / 100) * 100;
    }
    const loginMs = hasLogin ? report.marks.login : null;
    return {
        hasLogin,
        unitStages: hasLogin ? ["initrd", "system", "after"] : ["initrd", "system"],
        offsetMs,
        fromMs,
        endMs,
        spanMs: Math.max(1, endMs - fromMs),
        loginMs,
        showLoginMarker: hasLogin && loginMs > fromMs && loginMs <= endMs + 1
    };
}

/**
 * Projects a timestamp into a clamped `0..1` fraction along `[fromMs, endMs]`.
 *
 * @param {number} ms
 * @param {number} fromMs
 * @param {number} endMs
 * @returns {number}
 */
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

/**
 * Extracts `ReportOs`, `ReportKernel`, and `ReportSystemd` fields printed by `INFO_COMMAND`.
 *
 * @param {string|null|undefined} text
 * @returns {ReportInfo}
 */
function parseReportInfo(text) {
    const kv = parseKeyValues(String(text ?? "").split(/\n\[/)[0]);
    return { os: kv.ReportOs || "", kernel: kv.ReportKernel || "", systemd: kv.ReportSystemd || "" };
}

/**
 * Formats a Unix timestamp in seconds and an east-positive UTC offset in
 * minutes as an ISO 8601 string (e.g. `"2026-12-17T20:04:12-03:00"`).
 *
 * @param {number} epochSec
 * @param {number} offsetMin
 * @returns {string}
 */
function isoTime(epochSec, offsetMin) {
    if (!(epochSec > 0)) {
        return "";
    }
    const d = new Date((epochSec + offsetMin * 60) * 1000);
    const two = (n) => String(n).padStart(2, "0");
    const abs = Math.abs(offsetMin);
    const sign = offsetMin < 0 ? "-" : "+";
    return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())}`
        + `T${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())}`
        + `${sign}${two(Math.floor(abs / 60))}:${two(abs % 60)}`;
}

/**
 * Formats a boot UUID without dashes to match `journalctl --list-boots`.
 *
 * @param {string|null|undefined} id
 * @returns {string}
 */
function journalBootId(id) {
    return String(id ?? "").replace(/-/g, "");
}

/**
 * Encodes one RFC 4180 CSV field, quoting only when needed.
 *
 * @param {*} value
 * @returns {string}
 */
function csvField(value) {
    const s = hasValue(value) ? String(value) : "";
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, "\"\"")}"` : s;
}

/**
 * Formats an array of values as a single comma-separated RFC 4180 CSV row.
 *
 * @param {Array<*>} fields
 * @returns {string}
 */
function csvRow(fields) {
    return fields.map(csvField).join(",");
}

/**
 * Wraps prose at 80 columns, starting line 1 with `firstPrefix` and wrapped
 * continuation lines with `restPrefix`.
 *
 * @param {string} text
 * @param {string} firstPrefix
 * @param {string} restPrefix
 * @returns {string}
 */
function wrapText(text, firstPrefix, restPrefix) {
    const state = String(text).split(/\s+/).reduce((acc, word) => {
        if (!acc.empty && acc.line.length + 1 + word.length > 80) {
            acc.lines.push(acc.line);
            return { lines: acc.lines, line: restPrefix + word, empty: false };
        }
        return { lines: acc.lines, line: `${acc.line}${acc.empty ? "" : " "}${word}`, empty: false };
    }, { lines: [], line: firstPrefix, empty: true });
    return [...state.lines, state.line].join("\n");
}

/**
 * Formats a wrapped Markdown bullet item (`"- "` / `"  "`).
 *
 * @param {string} text
 * @returns {string}
 */
function bullet(text) {
    return wrapText(text, "- ", "  ");
}

/**
 * Formats a padded Markdown table so columns also align as plain text.
 *
 * @param {string[]} header
 * @param {Array<Array<*>>} rows
 * @returns {string}
 */
function markdownTable(header, rows) {
    const cell = (v) => String(v).replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
    const all = [header, ...rows].map((r) => r.map(cell));
    const widths = header.map((_, c) =>
        Math.max(3, all.reduce((max, r) => Math.max(max, r[c].length), 0))
    );
    const line = (r) => `| ${r.map((v, c) => v.padEnd(widths[c])).join(" | ")} |`;
    const rule = `| ${widths.map((w) => "-".repeat(w)).join(" | ")} |`;
    return [line(all[0]), rule, ...all.slice(1).map(line)].join("\n");
}

/**
 * Formats a millisecond duration or `"Not available"` when missing.
 *
 * @param {number|null|undefined} v
 * @returns {string}
 */
function formatMsOrMissing(v) {
    return hasValue(v) ? `${v} ms` : "Not available";
}

/**
 * Generates the six stage CSV rows for one boot entry.
 *
 * @param {HistoryEntry} boot
 * @param {string} bootTime
 * @returns {string[]}
 */
function bootStageCsvRows(boot, bootTime) {
    const id = journalBootId(boot.id);
    return STAGES.reduce((acc, stage, i) => {
        const stageMs = boot.ms[i] || 0;
        acc.rows.push(csvRow([id, bootTime, "stage", stage, acc.start, stageMs, ""]));
        return { start: acc.start + stageMs, rows: acc.rows };
    }, { start: 0, rows: [] }).rows;
}

/**
 * Generates unit CSV rows for the latest boot on the power-on clock.
 *
 * @param {string} bootId
 * @param {string} bootTime
 * @param {BootReport} report
 * @param {ParsedServices} services
 * @returns {string[]}
 */
function bootUnitCsvRows(bootId, bootTime, report, services) {
    const id = journalBootId(bootId);
    const offset = kernelOffsetMs(report.segments);
    const units = buildWaterfall(services, { endMs: Infinity, minMs: 0, sortBy: SORT_DATE });
    return units.map((u) =>
        csvRow([id, bootTime, "unit", u.name, Math.round(offset + u.startMs), u.ms, u.critical ? "true" : "false"])
    );
}

/**
 * Builds all CSV lines (header, stage rows per boot, and unit rows for the latest boot).
 *
 * @param {HistoryEntry[]} boots
 * @param {BootReport|null|undefined} report
 * @param {ParsedServices|null} services
 * @param {function(number): string} formatTime
 * @returns {{ lines: string[], unitCount: number }}
 */
function buildReportCsv(boots, report, services, formatTime) {
    const header = ["boot_id", "boot_time", "kind", "name", "start_ms", "duration_ms", "critical"].join(",");
    return boots.reduce((acc, boot) => {
        const bootTime = formatTime(boot.epoch);
        const stageLines = bootStageCsvRows(boot, bootTime);
        const includeUnits = !!(services && report && boot.id === report.bootId);
        const unitLines = includeUnits ? bootUnitCsvRows(boot.id, bootTime, report, services) : [];
        return {
            lines: [...acc.lines, ...stageLines, ...unitLines],
            unitCount: includeUnits ? unitLines.length : acc.unitCount
        };
    }, { lines: [header], unitCount: 0 });
}

/**
 * Formats the Markdown `## System` section lines.
 *
 * @param {BuildReportInput} input
 * @param {function(number): string} formatTime
 * @returns {string[]}
 */
function formatSystemSection({ version, now, info }, formatTime) {
    return [
        "## System", "",
        markdownTable(["Field", "Value"], [
            ["Report format", `\`${REPORT_FORMAT}\``],
            ["Widget version", version || "Not available"],
            ["Exported at", formatTime(now)],
            ["Operating system", info.os || "Not available"],
            ["Kernel", info.kernel || "Not available"],
            ["systemd", info.systemd || "Not available"]
        ]), ""
    ];
}

/**
 * Formats the Markdown `## Latest boot` section lines.
 *
 * @param {BootReport|null|undefined} report
 * @param {function(number): string} formatTime
 * @returns {string[]}
 */
function formatLatestBootSection(report, formatTime) {
    if (!report?.ok) {
        return ["## Latest boot", "", "Not available: systemd reported no boot timestamps.", ""];
    }
    return [
        "## Latest boot", "",
        markdownTable(["Field", "Value"], [
            ["Boot ID", `\`${journalBootId(report.bootId)}\``],
            ["Kernel started at", formatTime(report.bootEpoch) || "Not available"],
            ["Login screen", report.displayManager ? `\`${report.displayManager}.service\`` : "None"],
            ["Power on to login screen", formatMsOrMissing(report.loginMs)],
            ["Power on to startup finished", report.finished ? formatMsOrMissing(report.totalMs) : "Still starting"]
        ]), ""
    ];
}

/**
 * Formats the Markdown `## Critical chain` section lines.
 *
 * @param {ParsedServices|null} services
 * @param {boolean} hasLogin
 * @returns {string[]}
 */
function formatCriticalChainSection(services, hasLogin) {
    if (!services || services.chain.length === 0) {
        return [
            "## Critical chain", "",
            wrapText("Not available: systemd-analyze reports it only after startup finished.", "", ""), ""
        ];
    }
    const target = hasLogin ? "the login screen" : "the end of startup";
    return [
        "## Critical chain", "",
        wrapText(`From \`systemd-analyze critical-chain\`, latest boot. Each unit waited for the one`
                 + ` after it, from ${target} back to the earliest.`, "", ""), "",
        ...services.chain.map((name, i) => `${i + 1}. \`${name}\``),
        ""
    ];
}

/**
 * Formats the Markdown `## Notes` section lines.
 *
 * @param {ParsedServices|null} services
 * @param {number} unitCount
 * @returns {string[]}
 */
function formatNotesSection(services, unitCount) {
    return [
        "## Notes", "",
        bullet("Rows are grouped by boot, newest first. Each boot lists its six stages in boot order,"
               + " then its units by start time."),
        bullet("A stage of 0 ms did not happen or was not recorded, for example a boot without an initramfs."),
        services
            ? bullet(`Unit rows exist only for the latest boot (${unitCount} rows): services, mounts,`
                     + " swaps, sockets and automounts that took 1 ms or more, and devices on the critical chain.")
            : bullet("No unit rows: systemd-analyze reports unit timings only after startup finished."),
        bullet("Older boots come from the widget's own history, so boots where the widget did not run are missing."),
        ""
    ];
}

/**
 * Builds the complete Markdown + CSV boot report document.
 *
 * @param {BuildReportInput} input
 * @returns {string}
 */
function buildReport(input) {
    const { report, history, tzOffset = () => 0 } = input;
    const formatTime = (epoch) => isoTime(epoch, tzOffset(epoch));
    const boots = bootsWithLive(history, report);
    const services = input.services?.ok ? input.services : null;
    const hasLogin = hasValue(report?.loginMs);
    const csv = buildReportCsv(boots, report, services, formatTime);
    const stageRowsTable = STAGES.map((k) => [`\`${k}\``, REPORT_STAGES[k]]);

    return [
        "# Boot Time report", "",
        wrapText("Boot timings recorded by the Boot Time widget for KDE Plasma."
                 + " All times are whole milliseconds.", "", ""), "",
        ...formatSystemSection(input, formatTime),
        ...formatLatestBootSection(report, formatTime),
        ...formatCriticalChainSection(services, hasLogin),
        "## Columns", "", markdownTable(["Column", "Meaning"], REPORT_COLUMNS), "",
        "## Stages", "", markdownTable(["Key", "Stage"], stageRowsTable), "",
        ...formatNotesSection(services, csv.unitCount),
        "## Data", "", "```csv",
        ...csv.lines,
        "```", ""
    ].join("\n");
}
