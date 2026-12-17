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
    "PARALLEL_COMMAND", "parseParallel", "buildTimeline", "unitLabel", "stageAt", "longest", "readableOn"];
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
const PARALLEL = readFileSync(new URL("./parallel-sample.txt", import.meta.url), "utf8");

test("parallel: reads unit timings and the critical chain", () => {
    const p = BT.parseParallel(PARALLEL);
    assert.equal(p.ok, true);
    assert.equal(p.units.length, 350);
    assert.equal(p.chain[0], "plasmalogin.service");
    assert.ok(p.chain.includes("NetworkManager.service"));
    assert.ok(p.chain.includes("dev-nvme0n1p2.device"));
    assert.ok(!p.chain.some((n) => n.includes('"')), "explanation lines are not units");
    const nm = p.units.find((u) => u.name === "NetworkManager.service");
    assert.ok(Math.abs(nm.endMs - nm.startMs - 228.7) < 1);
});

test("parallel: broken output is reported, not thrown", () => {
    assert.equal(BT.parseParallel("").ok, false);
    assert.equal(BT.parseParallel("Bootup is not yet finished").ok, false);
    assert.equal(BT.parseParallel("[{broken").ok, false);
});

test("parallel: critical chain in lane 0, others never overlap in a lane", () => {
    const report = BT.computeReport(BT.parseKeyValues(SAMPLE));
    const t = BT.buildTimeline(BT.parseParallel(PARALLEL), { endMs: report.marks.login, minMs: 50, gapMs: 10 });
    const critical = t.bars.filter((b) => b.critical);
    assert.ok(critical.length >= 5);
    assert.ok(critical.every((b) => b.lane === 0));
    assert.ok(t.bars.filter((b) => !b.critical).every((b) => b.lane > 0));
    // Short units are hidden unless they are on the chain.
    assert.ok(t.bars.every((b) => b.critical || b.ms >= 50));
    assert.ok(critical.some((b) => b.ms < 50));
    // Nothing starts after the end of the chart, nothing is drawn past it.
    assert.ok(t.bars.every((b) => b.startMs < report.marks.login && b.endMs <= report.marks.login));
    // No targets, slices or scopes; devices only when critical.
    assert.ok(t.bars.every((b) => !/\.(target|slice|scope)$/.test(b.name)));
    assert.ok(t.bars.every((b) => b.critical || !b.name.endsWith(".device")));
    for (let lane = 1; lane < t.lanes; lane++) {
        const row = t.bars.filter((b) => b.lane === lane).sort((a, b) => a.startMs - b.startMs);
        for (let i = 1; i < row.length; i++) {
            assert.ok(row[i].startMs >= row[i - 1].endMs + 10, `lane ${lane} overlaps`);
        }
    }
});

test("parallel: without a chain, lanes start at 0", () => {
    const p = BT.parseParallel(PARALLEL);
    const t = BT.buildTimeline({ ...p, chain: [] }, { endMs: 8357, minMs: 100, gapMs: 10 });
    assert.ok(t.bars.some((b) => b.lane === 0));
    assert.ok(t.bars.every((b) => !b.critical));
});

test("parallel: stages, labels, ranking and readable text", () => {
    const marks = BT.computeReport(BT.parseKeyValues(SAMPLE)).marks;
    assert.deepEqual(marks, { initrd: 950, userspace: 2266, login: 4212, finish: 8357 });
    assert.equal(BT.stageAt(100, marks), "kernel");
    assert.equal(BT.stageAt(1500, marks), "initrd");
    assert.equal(BT.stageAt(3000, marks), "system");
    assert.equal(BT.stageAt(5000, marks), "after");
    assert.equal(BT.unitLabel("systemd-fsck@dev-disk-by\\x2duuid-CDAD\\x2d2659.service"), "systemd-fsck@dev-disk-by-uuid-CDAD-2659");
    assert.equal(BT.unitLabel("mnt-1tb.mount"), "mnt-1tb.mount");
    const bars = [{ critical: true, ms: 5 }, { critical: true, ms: 50 }, { critical: false, ms: 500 }];
    assert.deepEqual(BT.longest(bars, true, 1), [bars[1]]);
    const white = { r: 1, g: 1, b: 1 };
    const black = { r: 0, g: 0, b: 0 };
    assert.equal(BT.readableOn({ r: 0.95, g: 0.65, b: 0 }, white, black), black);
    assert.equal(BT.readableOn({ r: 0.1, g: 0.1, b: 0.3 }, white, black), white);
});

test("the parallel command only reads data", () => {
    assert.doesNotMatch(BT.PARALLEL_COMMAND, /sudo|pkexec|\brm\b|>\s*\/(?!dev\/null)/);
});
