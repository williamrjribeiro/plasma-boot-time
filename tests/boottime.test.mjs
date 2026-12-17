// SPDX-License-Identifier: GPL-3.0-or-later
// Run with: node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// boottime.js is a QML ".pragma library" file; drop that line and evaluate it.
const source = readFileSync(new URL("../package/contents/code/boottime.js", import.meta.url), "utf8")
    .replace(/^\.pragma library\s*$/m, "");
const names = ["COMMAND", "STAGES", "PALETTE_LIGHT", "PALETTE_DARK", "parseKeyValues", "computeReport",
    "visibleSegments", "sumMs", "historyEntry", "parseHistory", "mergeHistory", "entrySegments", "loginSegments", "MAX_HISTORY", "isDark",
    "SERVICES_COMMAND", "parseServices", "buildWaterfall", "axisTicks", "unitLabel",
    "slowestFirst", "slowestBoots", "entryLoginMs", "SORT_DURATION", "SORT_DATE", "sortParts", "sortBoots"];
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

test("theme detection and palette sizes", () => {
    assert.equal(BT.isDark(24 / 255, 27 / 255, 40 / 255), true);
    assert.equal(BT.isDark(1, 1, 1), false);
    assert.equal(BT.PALETTE_LIGHT.length, BT.STAGES.length);
    assert.equal(BT.PALETTE_DARK.length, BT.STAGES.length);
});

test("the command only reads data", () => {
    assert.doesNotMatch(BT.COMMAND, /sudo|pkexec|\brm\b|>\s*\/(?!dev\/null)/);
});

test("history rows stop at the login screen when there was one", () => {
    const withLogin = { id: "a", epoch: 1, loginMs: 15, ms: [1, 2, 3, 4, 5, 6] };
    assert.equal(BT.sumMs(BT.loginSegments(withLogin)), 15);
    const noLogin = { ...withLogin, loginMs: null };
    assert.equal(BT.sumMs(BT.loginSegments(noLogin)), 21);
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
    assert.deepEqual(marks, { initrd: 950, userspace: 2266, login: 4212, finish: 8357 });
});

test("the services command only reads data", () => {
    assert.doesNotMatch(BT.SERVICES_COMMAND, /sudo|pkexec|\brm\b|>\s*\/(?!dev\/null)/);
});

test("stages and boots sort slowest first, keeping their colors", () => {
    const r = BT.computeReport(BT.parseKeyValues(SAMPLE));
    const sorted = BT.slowestFirst(BT.visibleSegments(r.segments));
    assert.deepEqual(sorted.map((p) => p.key), ["after", "firmware", "system", "initrd", "loader", "kernel"]);
    assert.equal(sorted[0].slot, BT.STAGES.indexOf("after"));
    // Ties keep the boot order.
    assert.deepEqual(BT.slowestFirst([{ key: "b", ms: 5, slot: 1 }, { key: "a", ms: 5, slot: 0 }]).map((p) => p.key), ["a", "b"]);
    const boots = [
        { id: "new", epoch: 3, loginMs: 8000, ms: [1, 2, 3, 4, 5, 6] },
        { id: "slow", epoch: 2, loginMs: 23000, ms: [1, 2, 3, 4, 5, 6] },
        { id: "nodm", epoch: 1, loginMs: null, ms: [1000, 1000, 1000, 1000, 1000, 1000] }
    ];
    assert.deepEqual(BT.slowestBoots(boots).map((e) => e.id), ["slow", "new", "nodm"]);
    assert.equal(BT.entryLoginMs(boots[2]), 6000);
    assert.deepEqual(boots.map((e) => e.id), ["new", "slow", "nodm"], "the input is not changed");
});

test("sort by date: stages and services as they started, newest boot first", () => {
    const r = BT.computeReport(BT.parseKeyValues(SAMPLE));
    const parts = BT.visibleSegments(r.segments);
    assert.deepEqual(BT.sortParts(parts, BT.SORT_DATE).map((p) => p.key), BT.STAGES.filter((k) => parts.some((p) => p.key === k)));
    assert.deepEqual(BT.sortParts(parts, BT.SORT_DURATION), BT.slowestFirst(parts));
    const boots = [
        { id: "mid", epoch: 2, loginMs: 23000, ms: [1, 2, 3, 4, 5, 6] },
        { id: "new", epoch: 3, loginMs: 8000, ms: [1, 2, 3, 4, 5, 6] },
        { id: "old", epoch: 1, loginMs: 9000, ms: [1, 2, 3, 4, 5, 6] }
    ];
    assert.deepEqual(BT.sortBoots(boots, BT.SORT_DATE).map((e) => e.id), ["new", "mid", "old"]);
    assert.deepEqual(BT.sortBoots(boots, BT.SORT_DURATION).map((e) => e.id), ["mid", "old", "new"]);
    const parsed = BT.parseServices(SERVICES);
    const byDate = BT.buildWaterfall(parsed, { endMs: 4212, minMs: 150, sortBy: BT.SORT_DATE });
    const byTime = BT.buildWaterfall(parsed, { endMs: 4212, minMs: 150 });
    assert.equal(byDate.length, byTime.length, "the same rows, only the order changes");
    for (let i = 1; i < byDate.length; i++) {
        assert.ok(byDate[i].startMs >= byDate[i - 1].startMs, "sorted by start time");
    }
    assert.notDeepEqual(byDate.map((r) => r.name), byTime.map((r) => r.name));
});
