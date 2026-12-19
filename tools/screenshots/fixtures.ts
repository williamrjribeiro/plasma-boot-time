// SPDX-License-Identifier: GPL-3.0-or-later
// Sample boots for the website screenshots. All data here is made up.

/** One systemd unit: name, start and duration in ms on the kernel clock. */
type Unit = [name: string, startMs: number, durationMs: number];

/** A boot as `systemctl show` and `systemd-analyze` would report it. */
interface Boot {
  firmware: number; // ms before the bootloader
  loader: number; // ms in the bootloader
  kernel: number; // ms from kernel start to the initramfs
  initrd: number; // ms in the initramfs
  login: number; // kernel clock ms when the display manager became active
  finish: number; // kernel clock ms when startup finished
  units: Unit[];
  chain: string[]; // `systemd-analyze critical-chain` lines, top (display manager) first
}

export interface Scenario {
  boot?: keyof typeof BOOTS; // the live boot; omit with bootTxt for error screens
  bootTxt?: string; // raw output of the boot command, replaces `boot`
  servicesTxt?: string; // raw output of the services command
  history: HistoryEntry[]; // previous boots, newest first
  open?: boolean; // open the detail page of the live boot
  light?: boolean; // light theme instead of dark
}

interface HistoryEntry { id: string; epoch: number; loginMs: number; ms: number[] }

const NOW = Date.UTC(2026, 11, 18, 8, 12, 0) / 1000;
const DAY = 86400;
export const LIVE_ID = "c0ffee00000000000000000000000001";

export const BOOTS = {
  // 48.6 s to the login screen: a 5 s GRUB menu, udev-settle in the initramfs,
  // and NetworkManager-wait-online + docker on the critical path.
  slow: {
    firmware: 8400, loader: 5300, kernel: 2600, initrd: 5900, login: 34900, finish: 41200,
    units: [
      ["systemd-udevd.service", 2700, 120], ["systemd-udev-settle.service", 2850, 4300],
      ["systemd-fsck-root.service", 7200, 600], ["sysroot.mount", 7850, 300], ["initrd-switch-root.service", 8200, 250],
      ["systemd-modules-load.service", 8700, 800], ["lvm2-monitor.service", 8650, 2400],
      ["dev-sda2.device", 8500, 380], ["systemd-journal-flush.service", 8900, 1900], ["ldconfig.service", 9000, 3100],
      ["home.mount", 10400, 450], ["systemd-tmpfiles-setup.service", 10850, 650],
      ["dbus-broker.service", 11600, 90], ["systemd-logind.service", 11650, 350], ["polkit.service", 11700, 500],
      ["NetworkManager.service", 11700, 1400], ["smb.service", 12000, 1800],
      ["NetworkManager-wait-online.service", 13100, 18500], ["docker.service", 31650, 2600],
      ["systemd-user-sessions.service", 34300, 60], ["sddm.service", 34840, 60],
      ["bluetooth.service", 35100, 400], ["snapperd.service", 35000, 1200], ["cups.service", 36000, 800],
      ["packagekit.service", 35500, 3400], ["fwupd.service", 36500, 4600],
    ],
    chain: [
      "sddm.service +60ms", "systemd-user-sessions.service @34.300s +60ms", "docker.service @31.650s +2.600s",
      "network-online.target @31.600s", "NetworkManager-wait-online.service @13.100s +18.500s",
      "NetworkManager.service @11.700s +1.400s", "dbus-broker.service @11.600s +90ms", "basic.target @11.550s",
      "sysinit.target @11.500s", "systemd-tmpfiles-setup.service @10.850s +650ms",
      "systemd-journal-flush.service @8.900s +1.900s", "dev-sda2.device",
    ],
  },
  // 6.3 s: systemd-boot without a menu, NVMe, nothing waits on the network.
  fast: {
    firmware: 3100, loader: 120, kernel: 850, initrd: 620, login: 3120, finish: 4900,
    units: [
      ["systemd-udevd.service", 900, 60], ["systemd-fsck-root.service", 1100, 90], ["sysroot.mount", 1220, 80],
      ["initrd-switch-root.service", 1380, 60], ["dev-nvme0n1p2.device", 1470, 40],
      ["systemd-modules-load.service", 1520, 140], ["systemd-journal-flush.service", 1600, 180],
      ["systemd-tmpfiles-setup.service", 1800, 70], ["dbus-broker.service", 1900, 25],
      ["systemd-logind.service", 1930, 110], ["NetworkManager.service", 1930, 1050], ["polkit.service", 1940, 160],
      ["systemd-user-sessions.service", 2990, 8], ["sddm.service", 3000, 120],
      ["bluetooth.service", 3200, 180], ["udisks2.service", 3200, 450], ["cups.service", 3300, 300],
      ["snapperd.service", 3400, 500], ["packagekit.service", 3500, 1300],
    ],
    chain: [
      "sddm.service +120ms", "systemd-user-sessions.service @2.990s +8ms", "network.target @2.985s",
      "NetworkManager.service @1.930s +1.050s", "dbus-broker.service @1.900s +25ms", "basic.target @1.895s",
      "sysinit.target @1.890s", "systemd-tmpfiles-setup.service @1.800s +70ms",
      "systemd-journal-flush.service @1.600s +180ms", "dev-nvme0n1p2.device",
    ],
  },
} satisfies Record<string, Boot>;

// Stage durations [firmware, loader, kernel, initrd, system, after], as the widget saves them.
const FAST_MS = [3100, 120, 850, 620, 1650, 1780];
const SLOW_MS = [8400, 5300, 2600, 5900, 26400, 6300];
const scale = (ms: number[], f: number) => ms.map((v) => Math.round(v * f));
/** A previous boot, `daysAgo` days before the live one. */
const past = (daysAgo: number, ms: number[]): HistoryEntry => ({
  id: `b0075a1e${String(daysAgo).padStart(24, "0")}`,
  epoch: NOW - daysAgo * DAY,
  loginMs: ms.slice(0, 5).reduce((a, b) => a + b, 0),
  ms,
});

/** Output file name (without .png) → what to show. */
export const SCENARIOS: Record<string, Scenario> = {
  "list-slow": { boot: "slow", history: [past(1, scale(SLOW_MS, 0.66)), past(2, scale(SLOW_MS, 0.41)),
    past(3, scale(FAST_MS, 1.6)), past(4, scale(FAST_MS, 1.03))] },
  "list-regression": { boot: "slow", history: [0.98, 1.03, 1.0, 1.05].map((f, i) => past(i + 1, scale(FAST_MS, f))) },
  "list-fast": { boot: "fast", history: [past(1, scale(FAST_MS, 1.02)), past(2, scale(FAST_MS, 0.99)),
    past(3, scale(SLOW_MS, 0.98)), past(4, scale(SLOW_MS, 1.01))] },
  "detail-slow": { boot: "slow", history: [past(1, FAST_MS)], open: true },
  "detail-fast": { boot: "fast", history: [past(1, SLOW_MS)], open: true },
  "error-boot": { bootTxt: "DiagError=no-systemctl\n", servicesTxt: "", history: [] },
  "error-services": { boot: "fast", servicesTxt: "DiagError=old-systemd\n", history: [past(1, FAST_MS)], open: true },
  "list-light": { boot: "fast", light: true, history: [past(1, scale(FAST_MS, 1.02)), past(2, SLOW_MS),
    past(3, scale(FAST_MS, 0.97)), past(4, scale(FAST_MS, 1.04))] },
};

const us = (ms: number) => Math.round(ms * 1000);

/** Output of the widget's boot command (`systemctl show …`). */
export function bootText(s: Scenario): string {
  if (s.bootTxt !== undefined) return s.bootTxt;
  const b: Boot = BOOTS[s.boot!];
  return [
    `FirmwareTimestampMonotonic=${us(b.firmware + b.loader)}`, `LoaderTimestampMonotonic=${us(b.loader)}`,
    `InitRDTimestampMonotonic=${us(b.kernel)}`, `UserspaceTimestampMonotonic=${us(b.kernel + b.initrd)}`,
    `FinishTimestampMonotonic=${us(b.finish)}`, "DMId=sddm.service", `DMActiveEnterTimestampMonotonic=${us(b.login)}`,
    `BootId=${LIVE_ID}`, `BootEpoch=${NOW}`, "",
  ].join("\n");
}

/** Output of the widget's services command (`systemd-analyze plot --json=short` + critical chain). */
export function servicesText(s: Scenario): string {
  if (s.servicesTxt !== undefined) return s.servicesTxt;
  const b: Boot = BOOTS[s.boot!];
  const plot = b.units.map(([name, start, dur]) => ({
    name, activating: us(start), activated: us(start + dur), time: us(dur), deactivated: 0, deactivating: 0,
  }));
  const chain = b.chain.map((line, i) => (i === 0 ? line : `${"  ".repeat(i - 1)}└─${line}`));
  return `${JSON.stringify(plot)}\n\n${chain.join("\n")}\n`;
}
