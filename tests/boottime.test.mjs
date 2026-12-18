// SPDX-License-Identifier: GPL-3.0-or-later
// Run with: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

// boottime.js is a QML ".pragma library" file; drop that line and evaluate it.
const source = readFileSync(new URL("../package/contents/code/boottime.js", import.meta.url), "utf8")
    .replace(/^\.pragma library\s*$/m, "");
const names = ["COMMAND", "STAGES", "PALETTE_LIGHT", "PALETTE_DARK", "TEXT_PALETTE_LIGHT", "parseKeyValues", "computeReport",
    "visibleSegments", "sumMs", "kernelOffsetMs", "historyEntry", "parseHistory", "mergeHistory", "bootsWithLive",
    "entrySegments", "barSegments", "barParts", "maxBarMs", "MAX_HISTORY", "isDark",
    "SERVICES_COMMAND", "parseServices", "buildWaterfall", "axisTicks", "waterfallAxis", "axisFraction", "unitLabel",
    "compactServices", "parseServiceStore", "pruneServiceStore", "mergeServiceStore",
    "syncBootStores", "recordBootServices",
    "reportFromEntry", "MAX_SERVICES_BOOTS",
    "slowestFirst", "entryLoginMs", "entryTotalMs", "SORT_DATE", "MAX_LIST", "listBoots",
    "stageColor", "unitStage", "stageRows",
    "REPORT_FORMAT", "EXPORT_COMMAND", "parseReportInfo", "isoTime", "journalBootId", "csvField",
    "markdownTable", "wrapText", "buildReport"];
const BT = new Function(`${source}\nreturn { ${names.join(", ")} };`)();

// Real output captured on a Garuda boot (GRUB, dracut initrd, Plasma Login).
const SAMPLE = `FirmwareTimestampMonotonic=4693234
LoaderTimestampMonotonic=958396
InitRDTimestampMonotonic=949656
UserspaceTimestampMonotonic=2265686
FinishTimestampMonotonic=8357191
DMId=plasmalogin.service
DMActiveEnterTimestampMonotonic=4212180
BootId=a31f7190-2f6b-45c7-913e-ef8ab8b529a7
BootEpoch=1797500000
`;

const ms = (report) => Object.fromEntries(report.segments.map((s) => [s.key, s.ms]));

test("splits a full boot into the six stages", () => {
    const r = BT.computeReport(BT.parseKeyValues(SAMPLE));
    assert.equal(r.ok, true);
    assert.equal(r.finished, true);
    assert.deepEqual(ms(r), { firmware: 3735, loader: 958, kernel: 950, initrd: 1316, system: 1946, after: 4145 });
    assert.equal(r.loginMs, 8905);
    assert.equal(r.totalMs, 13050);
    assert.equal(r.displayManager, "plasmalogin");
    assert.equal(r.bootId, "a31f7190-2f6b-45c7-913e-ef8ab8b529a7");
    // Stages add up to the total (rounding aside).
    assert.ok(Math.abs(BT.sumMs(r.segments) - r.totalMs) <= 3);
});

test("boot still in progress: login known, total not yet", () => {
    const r = BT.computeReport(BT.parseKeyValues(SAMPLE.replace("FinishTimestampMonotonic=8357191", "FinishTimestampMonotonic=0")));
    assert.equal(r.finished, false);
    assert.equal(r.totalMs, null);
    assert.equal(r.loginMs, 8905);
    assert.equal(ms(r).after, 0);
});

test("no firmware/loader data (e.g. a VM) skips those stages", () => {
    const text = SAMPLE.replace(/^FirmwareTimestampMonotonic=.*$/m, "FirmwareTimestampMonotonic=0")
        .replace(/^LoaderTimestampMonotonic=.*$/m, "LoaderTimestampMonotonic=0");
    const r = BT.computeReport(BT.parseKeyValues(text));
    assert.equal(ms(r).firmware, 0);
    assert.equal(ms(r).loader, 0);
    assert.equal(r.loginMs, 4212);
    assert.deepEqual(BT.visibleSegments(r.segments).map((s) => s.key), ["kernel", "initrd", "system", "after"]);
    // Slots stay tied to the stage, not to the position.
    assert.equal(BT.visibleSegments(r.segments)[0].slot, 2);
});

test("no initrd: the kernel stage runs until userspace", () => {
    const r = BT.computeReport(BT.parseKeyValues(SAMPLE.replace(/^InitRDTimestampMonotonic=.*$/m, "InitRDTimestampMonotonic=0")));
    assert.equal(ms(r).kernel, 2266);
    assert.equal(ms(r).initrd, 0);
});

test("no display manager: startup runs to the finish, no login time", () => {
    const text = SAMPLE.replace(/^DM.*$/gm, "");
    const r = BT.computeReport(BT.parseKeyValues(text));
    assert.equal(r.loginMs, null);
    assert.equal(r.displayManager, "");
    assert.equal(ms(r).system, 6092);
    assert.equal(ms(r).after, 0);
});

test("unusable output is reported, not thrown", () => {
    assert.equal(BT.computeReport(BT.parseKeyValues("")).ok, false);
    assert.equal(BT.computeReport(BT.parseKeyValues("garbage\n=1\n")).ok, false);
});

test("history: newest first, replaces the same boot, capped", () => {
    const entry = (id, epoch) => ({ id, epoch, loginMs: 9000, ms: [1, 2, 3, 4, 5, 6] });
    let list = [];
    for (let i = 1; i <= 5; i++) {
        list = BT.mergeHistory(list, entry(`b${i}`, i), 3);
    }
    assert.deepEqual(list.map((e) => e.id), ["b5", "b4", "b3"]);
    list = BT.mergeHistory(list, { ...entry("b5", 5), loginMs: 1 }, 3);
    assert.equal(list.length, 3);
    assert.equal(list[0].loginMs, 1);
});

test("history parsing ignores broken data", () => {
    assert.deepEqual(BT.parseHistory(""), []);
    assert.deepEqual(BT.parseHistory("{not json"), []);
    assert.deepEqual(BT.parseHistory('[{"id":"x","ms":[1]}, {"id":"y","epoch":1,"ms":[1,2,3,4,5,6]}]').map((e) => e.id), ["y"]);
    const r = BT.computeReport(BT.parseKeyValues(SAMPLE));
    const round = BT.parseHistory(JSON.stringify([BT.historyEntry(r)]));
    assert.deepEqual(BT.entrySegments(round[0]), r.segments);
});

test("stage colors follow the stage, in any order and in either view", () => {
    for (const palette of [BT.PALETTE_LIGHT, BT.PALETTE_DARK]) {
        BT.STAGES.forEach((key, slot) => assert.equal(BT.stageColor(palette, key), palette[slot]));
        assert.equal(BT.stageColor(palette, "unknown"), undefined);
        assert.equal(BT.stageColor(null, "kernel"), undefined);
    }
    // List and detail draw a boot from the same parts; reordering for the
    // slowest-first chart never changes which color a stage gets.
    const entry = { id: "colors", epoch: 1, loginMs: 9000, ms: [3735, 958, 950, 1316, 2041, 4100] };
    const parts = BT.visibleSegments(BT.entrySegments(entry));
    const sorted = BT.slowestFirst(parts);
    assert.deepEqual(sorted.map((p) => p.key).sort(), parts.map((p) => p.key).sort());
    for (const key of BT.STAGES) {
        const inOrder = parts.find((p) => p.key === key);
        const slowest = sorted.find((p) => p.key === key);
        if (inOrder) {
            assert.equal(BT.stageColor(BT.PALETTE_DARK, slowest.key), BT.stageColor(BT.PALETTE_DARK, inOrder.key));
        }
    }
    // Same colors whichever stages are visible.
    const withAfter = BT.visibleSegments(BT.entrySegments(entry));
    for (const p of withAfter) {
        assert.equal(BT.stageColor(BT.PALETTE_DARK, p.key),
            BT.stageColor(BT.PALETTE_DARK, sorted.find((q) => q.key === p.key).key));
    }
});

test("unit stage: early boot before userspace, after login screen after it, else system", () => {
    const report = BT.computeReport(BT.parseKeyValues(SAMPLE));
    assert.equal(BT.unitStage(1000, report), "initrd");
    assert.equal(BT.unitStage(report.marks.userspace - 0.1, report), "initrd");
    assert.equal(BT.unitStage(report.marks.userspace, report), "system");
    assert.equal(BT.unitStage(report.marks.login - 1, report), "system");
    assert.equal(BT.unitStage(report.marks.login, report), "after");
    assert.equal(BT.unitStage(report.marks.finish + 500, report), "after");
    // Archived boots know the same boundaries as the live boot.
    const archived = BT.reportFromEntry(BT.historyEntry(report));
    assert.equal(archived.marks.userspace, report.marks.userspace);
    assert.equal(BT.unitStage(1000, archived), "initrd");
    assert.equal(BT.unitStage(3000, archived), "system");
    assert.equal(BT.unitStage(5000, archived), "after");
    // Without a login screen there is no after-login stage.
    const noLogin = { ...report, loginMs: null, marks: { ...report.marks, login: null } };
    assert.equal(BT.unitStage(3000, noLogin), "system");
    assert.equal(BT.unitStage(9000, noLogin), "system");
    assert.equal(BT.unitStage(1000, null), null);
});

test("stage rows: recorded stages before the login screen, on the chart clock", () => {
    const report = BT.computeReport(BT.parseKeyValues(SAMPLE));
    const rows = BT.stageRows(report);
    // After login screen is not a stage row; services show that time.
    assert.deepEqual(rows.map((r) => r.key), ["firmware", "loader", "kernel", "initrd", "system"]);
    assert.deepEqual(rows.map((r) => r.ms), [3735, 958, 950, 1316, 1946]);
    // Starts count from power on, shifted to the chart's kernel clock.
    const offset = 3735 + 958;
    assert.equal(rows[0].startMs + offset, 0);
    assert.equal(rows[0].endMs + offset, 3735);
    rows.forEach((r, i) => {
        assert.equal(r.slot, i);
        assert.equal(r.endMs - r.startMs, r.ms);
        if (i > 0) {
            assert.equal(r.startMs, rows[i - 1].endMs, "stages follow each other");
        }
    });
    assert.equal(Math.round(rows[rows.length - 1].endMs), report.marks.login);
    // Archived boots give the same rows.
    assert.deepEqual(BT.stageRows(BT.reportFromEntry(BT.historyEntry(report))), rows);
    // Without a login screen the last stage ends when startup finished
    // (within the 1 ms that rounding each stage can add up to).
    const noLogin = BT.computeReport(BT.parseKeyValues(SAMPLE.replace(/^DM.*$/gm, "")));
    assert.ok(Math.abs(Math.round(BT.stageRows(noLogin).pop().endMs) - noLogin.marks.finish) <= 1);
    // Stages that did not happen are left out.
    const noInitrd = BT.computeReport(BT.parseKeyValues(
        SAMPLE.replace(/^InitRDTimestampMonotonic=.*$/m, "InitRDTimestampMonotonic=0")));
    assert.deepEqual(BT.stageRows(noInitrd).map((r) => r.key), ["firmware", "loader", "kernel", "system"]);
    assert.deepEqual(BT.stageRows(null), []);
    assert.deepEqual(BT.stageRows({ ok: false }), []);
});

test("stage text colors stay readable on light and dark surfaces", () => {
    const contrast = (a, b) => {
        const lum = (hex) => {
            const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
                .map((v) => v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
            return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
        };
        return (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    };
    assert.equal(BT.TEXT_PALETTE_LIGHT.length, BT.STAGES.length);
    for (const c of BT.TEXT_PALETTE_LIGHT) {
        assert.match(c, /^#[0-9a-f]{6}$/);
        assert.ok(contrast(c, "#ffffff") >= 4.5, `${c} on white`);
    }
    for (const c of BT.PALETTE_DARK) {
        assert.ok(contrast(c, "#181b28") >= 4.5, `${c} on the dark surface`);
    }
});

test("theme detection and palette sizes", () => {
    assert.equal(BT.isDark(24 / 255, 27 / 255, 40 / 255), true);
    assert.equal(BT.isDark(1, 1, 1), false);
    assert.equal(BT.PALETTE_LIGHT.length, BT.STAGES.length);
    assert.equal(BT.PALETTE_DARK.length, BT.STAGES.length);
});

test("the command only reads data", () => {
    assert.doesNotMatch(BT.COMMAND, /sudo|pkexec|\brm\b|>\s*\/(?!dev\/null)/);
});

test("stage bars stop at the login screen and leave out After login screen", () => {
    const entry = { id: "a", epoch: 1, loginMs: 15, ms: [1, 2, 3, 4, 5, 6] };
    const parts = BT.visibleSegments(BT.barSegments(entry));
    assert.deepEqual(parts.map((p) => p.key), ["firmware", "loader", "kernel", "initrd", "system"]);
    assert.equal(BT.sumMs(parts), 15, "the bar matches the time to the login screen");
    assert.equal(BT.entryTotalMs(entry), 21, "total boot time still includes it");
    // Slots stay tied to the stage, and the input entry is not changed.
    assert.equal(parts[4].slot, BT.STAGES.indexOf("system"));
    assert.equal(entry.ms[5], 6);
    // A boot without a login screen has no after stage to begin with.
    const noLogin = { ...entry, loginMs: null, ms: [1, 2, 3, 4, 15, 0] };
    assert.equal(BT.sumMs(BT.visibleSegments(BT.barSegments(noLogin))), 25);
});

test("history entries report time to the login screen and total boot time", () => {
    const withLogin = { id: "a", epoch: 1, loginMs: 15, ms: [1, 2, 3, 4, 5, 6] };
    assert.equal(BT.entryLoginMs(withLogin), 15);
    assert.equal(BT.entryTotalMs(withLogin), 21);
    const noLogin = { ...withLogin, loginMs: null };
    assert.equal(BT.entryLoginMs(noLogin), 21);
    assert.equal(BT.entryTotalMs(noLogin), 21);
    assert.ok(BT.MAX_HISTORY >= 30);
});

// Real "systemd-analyze plot --json=short" + "critical-chain" output from the same boot as SAMPLE.
const SERVICES = readFileSync(new URL("./services-sample.txt", import.meta.url), "utf8");

test("services: reads unit timings and the critical chain", () => {
    const p = BT.parseServices(SERVICES);
    assert.equal(p.ok, true);
    assert.equal(p.units.length, 350);
    assert.equal(p.chain[0], "plasmalogin.service");
    assert.ok(p.chain.includes("NetworkManager.service"));
    assert.ok(p.chain.includes("dev-nvme0n1p2.device"));
    assert.ok(!p.chain.some((n) => n.includes('"')), "explanation lines are not units");
    const nm = p.units.find((u) => u.name === "NetworkManager.service");
    assert.ok(Math.abs(nm.endMs - nm.startMs - 228.7) < 1);
});

test("services: broken output is reported, not thrown", () => {
    assert.equal(BT.parseServices("").ok, false);
    assert.equal(BT.parseServices("Bootup is not yet finished").ok, false);
    assert.equal(BT.parseServices("[{broken").ok, false);
});

test("waterfall: one row per service, slowest first, cut at the end of the chart", () => {
    const report = BT.computeReport(BT.parseKeyValues(SAMPLE));
    const rows = BT.buildWaterfall(BT.parseServices(SERVICES), { endMs: report.marks.login, minMs: 150 });
    for (let i = 1; i < rows.length; i++) {
        assert.ok(rows[i].ms <= rows[i - 1].ms, "sorted by duration, slowest first");
    }
    assert.equal(rows[0].label, "coolercontrold");
    assert.equal(rows[0].clipped, true, "still starting at the login screen");
    assert.equal(rows.find((r) => r.label === "NetworkManager").clipped, false);
    assert.equal(rows.find((r) => r.label === "plasmalogin").clipped, false, "the login screen itself ends at the edge");
    assert.ok(rows.every((r) => r.startMs < report.marks.login && r.endMs <= report.marks.login));
    // Short services are hidden unless they are on the critical chain; empty links never show.
    assert.ok(rows.every((r) => r.critical || r.ms >= 150));
    assert.ok(rows.some((r) => r.critical && r.ms < 150));
    assert.ok(rows.every((r) => r.ms >= 1));
    assert.ok(!rows.some((r) => r.name === "dbus.socket"));
    // No targets, slices or scopes; devices only when critical.
    assert.ok(rows.every((r) => !/\.(target|slice|scope)$/.test(r.name)));
    assert.ok(rows.every((r) => r.critical || !r.name.endsWith(".device")));
    const names = rows.filter((r) => r.critical).map((r) => r.label);
    assert.deepEqual(names, ["dev-nvme0n1p2.device", "NetworkManager", "systemd-journal-flush", "systemd-tmpfiles-setup",
        "plasmalogin", "dbus-broker", "systemd-update-utmp", "var-log.mount", "systemd-user-sessions"]);
    assert.equal(rows.length, 19);
});

test("waterfall: the full span adds the services that started after the login screen", () => {
    const report = BT.computeReport(BT.parseKeyValues(SAMPLE));
    const parsed = BT.parseServices(SERVICES);
    const toLogin = BT.buildWaterfall(parsed, { endMs: report.marks.login, minMs: 150 });
    const toFinish = BT.buildWaterfall(parsed, { endMs: report.marks.finish, minMs: 150 });
    assert.ok(toFinish.length > toLogin.length);
    const cooler = toFinish.find((r) => r.label === "coolercontrold");
    assert.ok(cooler && cooler.ms > 4000 && !cooler.critical);
});

test("axis ticks: round steps, far enough apart", () => {
    assert.deepEqual(BT.axisTicks(5900, 8900, 300, 60), [6000, 7000, 8000]);
    assert.deepEqual(BT.axisTicks(5900, 8900, 600, 60), [6000, 6500, 7000, 7500, 8000, 8500]);
    assert.deepEqual(BT.axisTicks(0, 0, 300, 40), []);
    assert.deepEqual(BT.axisTicks(0, 1000, 0, 40), []);
});

test("unit labels drop .service and decode systemd escapes", () => {
    assert.equal(BT.unitLabel("systemd-fsck@dev-disk-by\\x2duuid-CDAD\\x2d2659.service"), "systemd-fsck@dev-disk-by-uuid-CDAD-2659");
    assert.equal(BT.unitLabel("mnt-1tb.mount"), "mnt-1tb.mount");
});

test("report marks use the kernel clock", () => {
    const marks = BT.computeReport(BT.parseKeyValues(SAMPLE)).marks;
    assert.deepEqual(marks, { userspace: 2266, login: 4212, finish: 8357 });
});

test("the services command only reads data", () => {
    assert.doesNotMatch(BT.SERVICES_COMMAND, /sudo|pkexec|\brm\b|>\s*\/(?!dev\/null)/);
});

// ---------------------------------------------------------------------------
// Saved service timings: kept for the newest boots so their details still work

const SAMPLE_BOOT = BT.computeReport(BT.parseKeyValues(SAMPLE));
const SAMPLE_ENTRY = BT.historyEntry(SAMPLE_BOOT);
const SAMPLE_SERVICES = BT.parseServices(SERVICES);
const histEntry = (id, epoch) => ({ id, epoch, loginMs: 9000, ms: [1, 2, 3, 4, 5, 6] });

test("saved services: compaction keeps exactly what the waterfall can draw", () => {
    const compact = BT.compactServices(SAMPLE_SERVICES);
    assert.equal(compact.units.length, 80, "services, mounts, swaps, sockets, automounts and critical devices");
    assert.deepEqual(compact.chain, SAMPLE_SERVICES.chain);
    assert.ok(compact.units.every((u) => !/\.(target|slice|scope)$/.test(u.name)));
    assert.ok(compact.units.every((u) => !u.name.endsWith(".device") || compact.chain.includes(u.name)));
    // The saved copy draws the same chart as the full output, for every setting.
    for (const sortBy of [0, BT.SORT_DATE]) {
        for (const [endMs, minMs] of [[SAMPLE_BOOT.marks.login, 150], [SAMPLE_BOOT.marks.login, 0],
            [SAMPLE_BOOT.marks.finish, 150]]) {
            assert.deepEqual(BT.buildWaterfall(compact, { endMs, minMs, sortBy }),
                BT.buildWaterfall(SAMPLE_SERVICES, { endMs, minMs, sortBy }));
        }
    }
    assert.equal(BT.compactServices({ ok: false, units: [], chain: [] }), null);
    assert.equal(BT.compactServices(null), null);
});

test("saved services: a history entry rebuilds the chart clock and end marks", () => {
    const derived = BT.reportFromEntry(SAMPLE_ENTRY);
    assert.equal(derived.ok, true);
    assert.equal(derived.finished, true);
    assert.equal(derived.bootId, SAMPLE_ENTRY.id);
    assert.equal(derived.totalMs, SAMPLE_BOOT.totalMs);
    assert.equal(derived.loginMs, SAMPLE_BOOT.loginMs);
    assert.equal(derived.marks.login, SAMPLE_BOOT.marks.login);
    assert.equal(derived.marks.finish, SAMPLE_BOOT.marks.finish);
    assert.deepEqual(derived.segments, SAMPLE_BOOT.segments);
    const compact = BT.compactServices(SAMPLE_SERVICES);
    for (const mark of ["login", "finish"]) {
        assert.deepEqual(BT.buildWaterfall(compact, { endMs: derived.marks[mark], minMs: 150 }),
            BT.buildWaterfall(SAMPLE_SERVICES, { endMs: SAMPLE_BOOT.marks[mark], minMs: 150 }));
    }
    // No display manager: the chart runs to startup finished and has no login mark.
    const noLogin = BT.reportFromEntry({ ...SAMPLE_ENTRY, loginMs: null, ms: [3735, 958, 950, 1316, 6092, 0] });
    assert.equal(noLogin.loginMs, null);
    assert.equal(noLogin.marks.login, null);
    assert.equal(noLogin.marks.finish, 950 + 1316 + 6092);
    assert.equal(BT.reportFromEntry(null), null);
});

test("saved services: store parsing keeps good boots and drops broken ones", () => {
    const compact = BT.compactServices(SAMPLE_SERVICES);
    const key = SAMPLE_BOOT.bootId;
    assert.deepEqual(BT.parseServiceStore(JSON.stringify({ [key]: compact })), { [key]: compact });
    assert.deepEqual(BT.parseServiceStore(""), {});
    assert.deepEqual(BT.parseServiceStore("{broken"), {});
    assert.deepEqual(BT.parseServiceStore("[]"), {});
    assert.deepEqual(BT.parseServiceStore("null"), {});
    const parsed = BT.parseServiceStore(JSON.stringify({
        good: compact,
        noUnits: { chain: ["a.service"] },
        wrongUnits: { units: "x", chain: [] },
        empty: { units: [], chain: [] },
        badUnits: {
            units: [{ name: "a.service", startMs: "10", endMs: 20 }, { name: "", startMs: 1, endMs: 2 },
                { name: "b.service", startMs: 5, endMs: 4 }, { name: "c.service", startMs: 1, endMs: 2 }],
            chain: ["c.service", 7, ""]
        }
    }));
    assert.deepEqual(Object.keys(parsed), ["good", "badUnits"]);
    assert.deepEqual(parsed.badUnits, { units: [{ name: "c.service", startMs: 1, endMs: 2 }], chain: ["c.service"] });
});

test("saved services: kept only for the newest five boots", () => {
    const unit = (n) => ({ ok: true, units: [{ name: `unit${n}.service`, startMs: 1000 + n, endMs: 1000 + n + 5 }],
        chain: [`unit${n}.service`] });
    let boots = [];
    let store = {};
    for (let n = 1; n <= 8; n++) {
        boots = BT.mergeHistory(boots, histEntry(`b${n}`, n), 30);
        store = BT.mergeServiceStore(store, boots, `b${n}`, unit(n));
    }
    assert.deepEqual(Object.keys(store), ["b8", "b7", "b6", "b5", "b4"]);
    assert.equal(store.b8.units[0].name, "unit8.service");
    assert.equal(store.b4.units[0].name, "unit4.service");
    assert.equal(store.b3, undefined);
    // Replacing one boot keeps its place in the store and does not change the input.
    const replaced = BT.mergeServiceStore(store, boots, "b6", unit(60));
    assert.deepEqual(Object.keys(replaced), ["b8", "b7", "b6", "b5", "b4"]);
    assert.equal(replaced.b6.units[0].name, "unit60.service");
    assert.equal(store.b6.units[0].name, "unit6.service");
    // Only boots still in the stored history are kept; the rest are dropped.
    assert.deepEqual(Object.keys(BT.pruneServiceStore(store, boots.slice(2))), ["b6", "b5", "b4"]);
    assert.deepEqual(BT.pruneServiceStore(store, []), {});
    assert.deepEqual(BT.mergeServiceStore({ old: unit(1) }, [histEntry("new", 10)], "old", unit(1)), {});
    // Unusable timings never replace good saved ones.
    assert.deepEqual(BT.mergeServiceStore(store, boots, "b8", { ok: false, units: [], chain: [] }), store);
    assert.equal(BT.mergeServiceStore(store, boots, "b8", { ok: true, units: [], chain: [] }).b8.units[0].name,
        "unit8.service");
    // Never more than five, whatever the caller asks.
    const full = Object.fromEntries(boots.map((e) => [e.id, unit(1)]));
    assert.deepEqual(Object.keys(BT.pruneServiceStore(full, boots, 99)), ["b8", "b7", "b6", "b5", "b4"]);
    assert.deepEqual(Object.keys(BT.mergeServiceStore(full, boots, "b8", unit(8), 99)), ["b8", "b7", "b6", "b5", "b4"]);
    assert.equal(BT.MAX_SERVICES_BOOTS, 5);
});

test("stages sort slowest first, keeping their colors", () => {
    const r = BT.computeReport(BT.parseKeyValues(SAMPLE));
    const sorted = BT.slowestFirst(BT.visibleSegments(r.segments));
    assert.deepEqual(sorted.map((p) => p.key), ["after", "firmware", "system", "initrd", "loader", "kernel"]);
    assert.equal(sorted[0].slot, BT.STAGES.indexOf("after"));
    // Ties keep the boot order.
    assert.deepEqual(BT.slowestFirst([{ key: "b", ms: 5, slot: 1 }, { key: "a", ms: 5, slot: 0 }]).map((p) => p.key), ["a", "b"]);
    const nodm = { id: "nodm", epoch: 1, loginMs: null, ms: [1000, 1000, 1000, 1000, 1000, 1000] };
    assert.equal(BT.entryLoginMs(nodm), 6000);
    assert.equal(BT.entryTotalMs({ id: "x", epoch: 1, loginMs: 4000, ms: [1000, 1000, 1000, 1000, 0, 2500] }), 6500);
});

test("the list: newest first, the running boot merged in, at most five", () => {
    const history = [3, 7, 1, 5, 2, 6, 4].map((n) => ({ id: "b" + n, epoch: n, loginMs: 9000, ms: [1, 2, 3, 4, 5, 6] }));
    assert.deepEqual(BT.listBoots(history, null, 5).map((e) => e.id), ["b7", "b6", "b5", "b4", "b3"]);
    assert.deepEqual(BT.listBoots(history, null, 2).map((e) => e.id), ["b7", "b6"]);
    assert.equal(BT.listBoots(history, null, 99).length, BT.MAX_LIST, "never more than five");
    assert.equal(BT.listBoots(history, null, 0).length, BT.MAX_LIST, "no setting means five");
    assert.deepEqual(history.map((e) => e.epoch), [3, 7, 1, 5, 2, 6, 4], "the input is not changed");
    // The running boot is listed before startup finishes, when it is not saved yet.
    const running = BT.computeReport(BT.parseKeyValues(SAMPLE.replace(/FinishTimestampMonotonic=\d+/, "FinishTimestampMonotonic=0")
        .replace("BootEpoch=1797500000", "BootEpoch=8")));
    assert.equal(running.finished, false);
    const list = BT.listBoots(history, running, 5);
    assert.equal(list[0].id, running.bootId);
    assert.equal(list.length, 5);
    // A saved boot is replaced by the live one, not listed twice.
    const saved = [BT.historyEntry(running), ...history];
    assert.equal(BT.listBoots(saved, running, 5).filter((e) => e.id === running.bootId).length, 1);
    assert.deepEqual(BT.listBoots([], { ok: false }, 5), []);
});

test("services sort by date: in the order they started", () => {
    const parsed = BT.parseServices(SERVICES);
    const byDate = BT.buildWaterfall(parsed, { endMs: 4212, minMs: 150, sortBy: BT.SORT_DATE });
    const byTime = BT.buildWaterfall(parsed, { endMs: 4212, minMs: 150 });
    assert.equal(byDate.length, byTime.length, "the same rows, only the order changes");
    for (let i = 1; i < byDate.length; i++) {
        assert.ok(byDate[i].startMs >= byDate[i - 1].startMs, "sorted by start time");
    }
    assert.notDeepEqual(byDate.map((r) => r.name), byTime.map((r) => r.name));
});

// ---------------------------------------------------------------------------
// Boot report

const REPORT_HISTORY = [
    { id: "5c2e9a10-1111-4222-8333-944455556666", epoch: 1797426000, loginMs: 11300, ms: [3740, 720, 1880, 2020, 2940, 4100] },
    { id: "7d3f0b21-aaaa-4bbb-8ccc-9ddddeeeefff", epoch: 1797340000, loginMs: null, ms: [3700, 900, 1000, 1500, 3000, 0] }
];
const INFO_OUTPUT = "ReportOs=Garuda Linux\nReportKernel=7.3.9-1-garuda\nReportSystemd=262 (262.2-1-arch)\n\n";

function sampleReport(withServices = true) {
    return BT.buildReport({
        version: "0.4.0",
        now: 1797600000,
        tzOffset: () => -180,
        info: BT.parseReportInfo(INFO_OUTPUT + SERVICES),
        report: BT.computeReport(BT.parseKeyValues(SAMPLE)),
        history: REPORT_HISTORY,
        services: withServices ? BT.parseServices(INFO_OUTPUT + SERVICES) : null
    });
}

function csvBlock(md) {
    const m = md.match(/\n```csv\n([\s\S]*?)\n```\n$/);
    assert.ok(m, "the report ends with one csv block");
    return m[1].split("\n").map((line) => line.split(","));
}

const HEADINGS = ["# Boot Time report", "## System", "## Latest boot", "## Critical chain", "## Columns",
    "## Stages", "## Notes", "## Data"];

test("report: the same fixed sections, in order, with or without unit timings", () => {
    for (const md of [sampleReport(true), sampleReport(false)]) {
        assert.deepEqual(md.split("\n").filter((l) => l.startsWith("#")), HEADINGS);
        assert.ok(md.endsWith("```\n") && !md.endsWith("\n\n"), "one final newline");
        assert.doesNotMatch(md, /\n\n\n/, "no double blank lines");
        assert.doesNotMatch(md, /[ \t]$/m, "no trailing spaces");
        assert.doesNotMatch(md, /\r/, "LF line endings");
        // Prose wraps at 80 columns; only table rows and the csv block may be longer.
        const csvStart = md.split("\n").indexOf("```csv");
        md.split("\n").slice(0, csvStart).forEach((l) => {
            assert.ok(l.length <= 80 || l.startsWith("| "), `line too long: ${l}`);
        });
        // Every heading, table, list and fence has a blank line before and after it.
        const lines = md.split("\n");
        lines.forEach((l, i) => {
            if (l.startsWith("#") && i > 0) assert.equal(lines[i - 1], "", `blank line before ${l}`);
            if (l.startsWith("#")) assert.equal(lines[i + 1], "", `blank line after ${l}`);
        });
    }
});

test("report: tables are padded so the columns line up as plain text", () => {
    const md = sampleReport();
    const tables = md.split("\n\n").filter((b) => b.startsWith("| "));
    assert.equal(tables.length, 4, "System, Latest boot, Columns, Stages");
    for (const t of tables) {
        const lines = t.split("\n");
        assert.match(lines[1], /^\| -+( \| -+)* \|$/, "header rule");
        assert.equal(new Set(lines.map((l) => l.length)).size, 1, "every row has the same width");
    }
    assert.match(md, /\| Report format +\| `boot-time-report\/1` +\|/);
    assert.match(md, /\| Exported at +\| 2026-12-18T10:20:00-03:00 +\|/);
    assert.match(md, /\| Boot ID +\| `a31f71902f6b45c7913eef8ab8b529a7` +\|/);
    assert.match(md, /\| Login screen +\| `plasmalogin.service` +\|/);
    assert.match(md, /\| Power on to login screen +\| 8905 ms +\|/);
});

test("report: csv holds every boot's stages and the latest boot's units", () => {
    const rows = csvBlock(sampleReport());
    assert.deepEqual(rows[0], ["boot_id", "boot_time", "kind", "name", "start_ms", "duration_ms", "critical"]);
    const data = rows.slice(1);
    for (const r of data) {
        assert.equal(r.length, 7, r.join(","));
        assert.match(r[0], /^[0-9a-f]{32}$/);
        assert.match(r[1], /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
        assert.match(r[4], /^\d+$/);
        assert.match(r[5], /^\d+$/);
        assert.ok(r[2] === "stage" ? r[6] === "" : r[2] === "unit" && /^(true|false)$/.test(r[6]), r.join(","));
    }
    // Newest boot first; six stages per boot, in boot order, back to back.
    const boots = [...new Set(data.map((r) => r[0]))];
    assert.deepEqual(boots, ["a31f71902f6b45c7913eef8ab8b529a7", "5c2e9a10111142228333944455556666",
        "7d3f0b21aaaa4bbb8ccc9ddddeeeefff"]);
    for (const id of boots) {
        const stages = data.filter((r) => r[0] === id && r[2] === "stage");
        assert.deepEqual(stages.map((r) => r[3]), BT.STAGES);
        stages.slice(1).forEach((r, i) => assert.equal(+r[4], +stages[i][4] + +stages[i][5], "stages follow each other"));
    }
    const latest = data.filter((r) => r[0] === boots[0]);
    assert.equal(latest.filter((r) => r[2] === "stage").map((r) => +r[5]).join(), "3735,958,950,1316,1946,4145");
    // Units: only for the latest boot, by start time, on the power-on clock.
    const units = data.filter((r) => r[2] === "unit");
    assert.ok(units.length > 50);
    assert.ok(units.every((r) => r[0] === boots[0]));
    units.slice(1).forEach((r, i) => assert.ok(+r[4] >= +units[i][4], "by start time"));
    const nm = units.find((r) => r[3] === "NetworkManager.service");
    // critical-chain printed "NetworkManager.service @1.633s +228ms", counted from userspace (2266 ms).
    assert.ok(Math.abs(+nm[4] - (3735 + 958 + 2266 + 1633)) <= 1, nm.join(","));
    assert.ok(Math.abs(+nm[5] - 228) <= 1, nm.join(","));
    assert.equal(nm[6], "true");
    assert.equal(units.find((r) => r[3] === "coolercontrold.service")[6], "false");
    assert.ok(units.some((r) => r[3] === "dev-nvme0n1p2.device"), "devices on the critical chain are kept");
    assert.ok(!units.some((r) => r[3].endsWith(".target") || r[3].endsWith(".slice")));
});

test("report: the critical chain is an ordered list, from the login screen back", () => {
    const md = sampleReport();
    const chain = md.split("## Critical chain\n\n")[1].split("\n\n## ")[0].split("\n\n")[1].split("\n");
    assert.equal(chain[0], "1. `plasmalogin.service`");
    assert.equal(chain[1], "2. `systemd-user-sessions.service`");
    chain.forEach((l, i) => assert.match(l, new RegExp(`^${i + 1}\\. \`[^\`]+\`$`)));
});

test("report: without unit timings it says so and keeps the stages", () => {
    const md = sampleReport(false);
    assert.match(md, /## Critical chain\n\nNot available: /);
    assert.match(md, /- No unit rows: /);
    const rows = csvBlock(md).slice(1);
    assert.equal(rows.length, 3 * BT.STAGES.length);
});

test("report: helpers", () => {
    assert.equal(BT.isoTime(0, 0), "");
    assert.equal(BT.isoTime(1797500000, 0), "2026-12-17T09:33:20+00:00");
    assert.equal(BT.isoTime(1797500000, 330), "2026-12-17T15:03:20+05:30");
    assert.equal(BT.isoTime(1797500000, -570), "2026-12-17T00:03:20-09:30");
    assert.equal(BT.journalBootId("a31f7190-2f6b-45c7-913e-ef8ab8b529a7"), "a31f71902f6b45c7913eef8ab8b529a7");
    assert.equal(BT.csvField("plain"), "plain");
    assert.equal(BT.csvField('a,"b"'), '"a,""b"""');
    assert.equal(BT.csvField(null), "");
    assert.equal(BT.markdownTable(["A", "Bb"], [["x|y", "1"]]), "| A    | Bb  |\n| ---- | --- |\n| x\\|y | 1   |");
    assert.deepEqual(BT.parseReportInfo(INFO_OUTPUT + SERVICES),
        { os: "Garuda Linux", kernel: "7.3.9-1-garuda", systemd: "262 (262.2-1-arch)" });
    assert.equal(BT.wrapText("aaa bbb", "- ", "  "), "- aaa bbb");
    assert.equal(BT.wrapText(Array(30).fill("word").join(" "), "- ", "  ").split("\n")
        .map((l) => l.length).join(), "76,76");
    assert.deepEqual(BT.parseReportInfo(""), { os: "", kernel: "", systemd: "" });
    assert.ok(BT.parseServices(INFO_OUTPUT + SERVICES).ok, "service timings still parse after the info lines");
});

test("the export command only reads data", () => {
    assert.ok(BT.EXPORT_COMMAND.endsWith(BT.SERVICES_COMMAND));
    assert.doesNotMatch(BT.EXPORT_COMMAND, /sudo|pkexec|\brm\b|>\s*\/(?!dev\/null)|\. \/etc/);
});

// docs/sample-report.md is the reference for the format. Regenerate it with
// UPDATE_SAMPLE=1 make test after a deliberate change (and bump REPORT_FORMAT).
test("report: matches docs/sample-report.md", () => {
    const url = new URL("../docs/sample-report.md", import.meta.url);
    if (process.env.UPDATE_SAMPLE) {
        writeFileSync(url, sampleReport());
    }
    assert.equal(sampleReport(), readFileSync(url, "utf8"));
});

test("bar parts and shared scale: pure domain projections over boot entries", () => {
    const a = { id: "a", epoch: 1, loginMs: 15, ms: [1, 2, 3, 4, 5, 99] };
    const b = { id: "b", epoch: 2, loginMs: 30, ms: [10, 0, 5, 5, 10, 50] };
    assert.deepEqual(BT.barParts(a).map((p) => p.key), ["system", "initrd", "kernel", "loader", "firmware"]);
    assert.deepEqual(BT.barParts(null), []);
    assert.equal(BT.maxBarMs([a, b]), 30);
    assert.equal(BT.maxBarMs([]), 0);
    assert.equal(BT.kernelOffsetMs(SAMPLE_BOOT.segments), 3735 + 958);
    assert.equal(BT.kernelOffsetMs([]), 0);
});

test("store sync and service recording: pure persistence rules without mutating inputs", () => {
    const oldHistory = [histEntry("b1", 1), histEntry("b2", 2)];
    const cached = BT.compactServices(SAMPLE_SERVICES);
    const oldStore = { [SAMPLE_BOOT.bootId]: cached, stale: cached };

    const synced = BT.syncBootStores(oldHistory, oldStore, SAMPLE_BOOT);
    assert.equal(synced.history[0].id, SAMPLE_BOOT.bootId);
    assert.equal(synced.history.length, 3);
    assert.deepEqual(Object.keys(synced.serviceStore), [SAMPLE_BOOT.bootId]);
    assert.deepEqual(synced.cachedServices, cached);
    assert.equal(oldHistory.length, 2, "input history is untouched");
    assert.deepEqual(Object.keys(oldStore).sort(), [SAMPLE_BOOT.bootId, "stale"], "input store is untouched");

    // Unfinished boot leaves stores unchanged.
    const unfinished = { ...SAMPLE_BOOT, finished: false };
    const untouched = BT.syncBootStores(oldHistory, oldStore, unfinished);
    assert.deepEqual(untouched.history, oldHistory);
    assert.deepEqual(untouched.serviceStore, oldStore);
    assert.equal(untouched.cachedServices, null);

    // Recording services keeps the boot even if history has not been persisted yet.
    const recorded = BT.recordBootServices([], {}, SAMPLE_BOOT, SAMPLE_SERVICES);
    assert.deepEqual(Object.keys(recorded), [SAMPLE_BOOT.bootId]);
    assert.equal(recorded[SAMPLE_BOOT.bootId].units.length, 80);
    assert.deepEqual(BT.recordBootServices(oldHistory, oldStore, unfinished, SAMPLE_SERVICES), oldStore);
});

test("waterfall axis and fraction: domain bounds and clamped ratios", () => {
    const stages = BT.stageRows(SAMPLE_BOOT);
    const rows = BT.buildWaterfall(SAMPLE_SERVICES, { endMs: SAMPLE_BOOT.marks.finish, minMs: 150 });
    const axis = BT.waterfallAxis(SAMPLE_BOOT, stages, rows);
    assert.equal(axis.hasLogin, true);
    assert.deepEqual(axis.unitStages, ["initrd", "system", "after"]);
    assert.equal(axis.offsetMs, 3735 + 958);
    assert.equal(axis.fromMs, stages[0].startMs);
    assert.equal(axis.endMs, SAMPLE_BOOT.marks.finish);
    assert.equal(axis.loginMs, SAMPLE_BOOT.marks.login);
    assert.equal(axis.showLoginMarker, true);

    // Without a login screen, no login marker and only two unit stages.
    const noLogin = BT.computeReport(BT.parseKeyValues(SAMPLE.replace(/^DM.*$/gm, "")));
    const noLoginAxis = BT.waterfallAxis(noLogin, BT.stageRows(noLogin), []);
    assert.equal(noLoginAxis.hasLogin, false);
    assert.deepEqual(noLoginAxis.unitStages, ["initrd", "system"]);
    assert.equal(noLoginAxis.showLoginMarker, false);

    // Fallback start time from service rows when stage rows are empty.
    const rowOnlyAxis = BT.waterfallAxis(SAMPLE_BOOT, [], [{ startMs: 1250 }, { startMs: 430 }]);
    assert.equal(rowOnlyAxis.fromMs, 400);

    // Clamped 0..1 position along the axis.
    assert.equal(BT.axisFraction(-500, 0, 1000), 0);
    assert.equal(BT.axisFraction(250, 0, 1000), 0.25);
    assert.equal(BT.axisFraction(1500, 0, 1000), 1);
    assert.equal(BT.axisFraction(0, 0, 0), 0);
});

test("diagnostics: classifies missing tools, non-systemd init and transient errors", () => {
    const noSystemctl = BT.computeReport(BT.parseKeyValues("DiagError=no-systemctl\n"));
    assert.equal(noSystemctl.ok, false);
    assert.equal(noSystemctl.error, "no-systemctl");
    assert.equal(noSystemctl.retryable, false);

    const notSystemd = BT.computeReport(BT.parseKeyValues("DiagError=not-systemd\n"));
    assert.equal(notSystemd.ok, false);
    assert.equal(notSystemd.error, "not-systemd");
    assert.equal(notSystemd.retryable, false);

    const ctlFailed = BT.computeReport(BT.parseKeyValues("DiagError=systemctl-failed\n"));
    assert.equal(ctlFailed.ok, false);
    assert.equal(ctlFailed.error, "systemctl-failed");
    assert.equal(ctlFailed.retryable, true);

    const noData = BT.computeReport(BT.parseKeyValues(""));
    assert.equal(noData.error, "no-data");
    assert.equal(noData.retryable, true);

    // Service diagnostics distinguish missing/old tools from transient startup errors.
    const noAnalyze = BT.parseServices("DiagError=no-systemd-analyze\n");
    assert.equal(noAnalyze.ok, false);
    assert.equal(noAnalyze.error, "no-systemd-analyze");
    assert.equal(noAnalyze.retryable, false);

    const oldSystemd = BT.parseServices("DiagError=old-systemd\n");
    assert.equal(oldSystemd.ok, false);
    assert.equal(oldSystemd.error, "old-systemd");
    assert.equal(oldSystemd.retryable, false);

    const notFinished = BT.parseServices("Bootup is not yet finished");
    assert.equal(notFinished.ok, false);
    assert.equal(notFinished.error, "boot-not-finished");
    assert.equal(notFinished.retryable, true);

    const analyzeFailed = BT.parseServices("DiagError=analyze-failed\n");
    assert.equal(analyzeFailed.ok, false);
    assert.equal(analyzeFailed.error, "analyze-failed");
    assert.equal(analyzeFailed.retryable, true);

    // Missing BootId still shows the running boot in the list without saving it.
    const noBootId = BT.computeReport(BT.parseKeyValues(SAMPLE.replace(/^BootId=.*$/m, "")));
    assert.equal(noBootId.ok, true);
    assert.equal(noBootId.bootId, "");
    const listed = BT.bootsWithLive([], noBootId);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].id, "current");
});
