# Boot Time report

Boot timings recorded by the Boot Time widget for KDE Plasma. All times are
whole milliseconds.

## System

| Field            | Value                     |
| ---------------- | ------------------------- |
| Report format    | `boot-time-report/1`      |
| Widget version   | 0.4.0                     |
| Exported at      | 2026-12-18T10:20:00-03:00 |
| Operating system | Garuda Linux              |
| Kernel           | 7.3.9-1-garuda            |
| systemd          | 262 (262.2-1-arch)        |

## Latest boot

| Field                        | Value                              |
| ---------------------------- | ---------------------------------- |
| Boot ID                      | `a31f71902f6b45c7913eef8ab8b529a7` |
| Kernel started at            | 2026-12-17T06:33:20-03:00          |
| Login screen                 | `plasmalogin.service`              |
| Power on to login screen     | 8905 ms                            |
| Power on to startup finished | 13050 ms                           |

## Critical chain

From `systemd-analyze critical-chain`, latest boot. Each unit waited for the one
after it, from the login screen back to the earliest.

1. `plasmalogin.service`
2. `systemd-user-sessions.service`
3. `network.target`
4. `NetworkManager.service`
5. `basic.target`
6. `dbus-broker.service`
7. `dbus.socket`
8. `sysinit.target`
9. `systemd-update-utmp.service`
10. `systemd-tmpfiles-setup.service`
11. `systemd-journal-flush.service`
12. `var-log.mount`
13. `dev-nvme0n1p2.device`

## Columns

| Column        | Meaning                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------ |
| `boot_id`     | Boot ID, as `journalctl --list-boots` prints it; `journalctl -b <boot_id>` shows that boot's log |
| `boot_time`   | When the kernel started, ISO 8601 with the UTC offset                                            |
| `kind`        | `stage` for a boot stage, `unit` for a systemd unit                                              |
| `name`        | Stage key (see Stages) or systemd unit name                                                      |
| `start_ms`    | Milliseconds from power on to the start                                                          |
| `duration_ms` | Milliseconds it took                                                                             |
| `critical`    | Units only: `true` when the unit is on the critical chain, otherwise `false`                     |

## Stages

| Key        | Stage                                                                                   |
| ---------- | --------------------------------------------------------------------------------------- |
| `firmware` | UEFI or BIOS starts the hardware                                                        |
| `loader`   | The bootloader (GRUB or systemd-boot) loads the kernel                                  |
| `kernel`   | The Linux kernel starts the hardware drivers                                            |
| `initrd`   | The initramfs finds and mounts the root file system                                     |
| `system`   | systemd starts services until the login screen (or until startup finished, without one) |
| `after`    | Services still starting after the login screen appeared                                 |

## Notes

- Rows are grouped by boot, newest first. Each boot lists its six stages in boot
  order, then its units by start time.
- A stage of 0 ms did not happen or was not recorded, for example a boot without
  an initramfs.
- Unit rows exist only for the latest boot (80 rows): services, mounts, swaps,
  sockets and automounts that took 1 ms or more, and devices on the critical
  chain.
- Older boots come from the widget's own history, so boots where the widget did
  not run are missing.

## Data

```csv
boot_id,boot_time,kind,name,start_ms,duration_ms,critical
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,stage,firmware,0,3735,
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,stage,loader,3735,958,
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,stage,kernel,4693,950,
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,stage,initrd,5643,1316,
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,stage,system,6959,1946,
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,stage,after,8905,4145,
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,dracut-cmdline.service,5759,33,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,dracut-initqueue.service,6030,456,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,dev-nvme0n1p2.device,6077,1587,true
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-hibernate-resume.service,6082,14,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-fsck-root.service,6487,16,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,initrd-parse-etc.service,6813,13,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,dracut-pre-pivot.service,6827,16,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,initrd-cleanup.service,6843,11,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,initrd-udevadm-cleanup-db.service,6863,14,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,initrd-switch-root.service,6878,363,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-journald.service,7241,65,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,dev-hugepages.mount,7251,23,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,dev-mqueue.mount,7252,22,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,proc-sys-fs-binfmt_misc.mount,7252,22,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,sys-kernel-debug.mount,7253,21,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,sys-kernel-tracing.mount,7254,21,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,kmod-static-nodes.service,7264,11,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,lvm2-monitor.service,7264,138,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,sys-fs-fuse-connections.mount,7265,10,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-modules-load.service,7268,117,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-remount-fs.service,7269,121,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-udev-load-credentials.service,7269,30,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-udev-trigger.service,7270,228,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-tmpfiles-setup-dev-early.service,7275,154,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-sysctl.service,7388,19,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-userdbd.service,7389,28,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-random-seed.service,7402,8,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-journalctl.socket,7430,20,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-timesyncd.service,7448,29,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-tmpfiles-setup-dev.service,7449,19,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-udevd.service,7468,66,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-zram-setup@zram0.service,7550,22,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,dev-zram0.swap,7572,106,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,dev-disk-by\x2duuid-fc926476\x2d18c6\x2d42db\x2da3f3\x2d3c4b8b68fead.swap,7666,25,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-fsck@dev-disk-by\x2duuid-CDAD\x2d2659.service,7667,29,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-oomd.service,7696,44,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-rfkill.service,7715,6,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-vconsole-setup.service,7936,41,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,boot-efi.mount,8243,27,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,home.mount,8243,18,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,mnt-1tb.mount,8244,187,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,root.mount,8245,17,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,srv.mount,8252,9,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,tmp.mount,8253,5,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,var-cache.mount,8253,8,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,var-log.mount,8254,8,true
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,var-tmp.mount,8255,7,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-journal-flush.service,8264,205,true
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-binfmt.service,8433,29,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-userdb-load-credentials.service,8434,28,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-tmpfiles-setup.service,8470,71,true
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-update-utmp.service,8543,16,true
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,robowall-https.socket,8563,1,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,dbus-broker.service,8566,24,true
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,NetworkManager.service,8592,229,true
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,alsa-restore.service,8593,36,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,avahi-daemon.service,8603,82,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,bluetooth.service,8604,46,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,dracut-shutdown.service,8605,24,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,garuda-pacman-lock.service,8605,24,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,linux-modules-cleanup.service,8608,1529,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,lm_sensors.service,8609,144,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,polkit.service,8610,142,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,rasdaemon.service,8613,139,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,smartd.service,8614,138,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-logind.service,8617,71,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-machined.service,8618,24,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,virtlogd.service,8620,166,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-hostnamed.service,8664,88,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,user-runtime-dir@1000.service,8704,62,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,ModemManager.service,8756,87,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,coolercontrold.service,8822,4226,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,cups.service,8823,73,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,dnsmasq.service,8824,77,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,libvirtd.service,8840,754,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,systemd-user-sessions.service,8841,8,true
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,plasmalogin.service,8851,55,true
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,user@1000.service,8851,195,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,rtkit-daemon.service,10660,9,false
a31f71902f6b45c7913eef8ab8b529a7,2026-12-17T06:33:20-03:00,unit,upower.service,11093,161,false
5c2e9a10111142228333944455556666,2026-12-16T10:00:00-03:00,stage,firmware,0,3740,
5c2e9a10111142228333944455556666,2026-12-16T10:00:00-03:00,stage,loader,3740,720,
5c2e9a10111142228333944455556666,2026-12-16T10:00:00-03:00,stage,kernel,4460,1880,
5c2e9a10111142228333944455556666,2026-12-16T10:00:00-03:00,stage,initrd,6340,2020,
5c2e9a10111142228333944455556666,2026-12-16T10:00:00-03:00,stage,system,8360,2940,
5c2e9a10111142228333944455556666,2026-12-16T10:00:00-03:00,stage,after,11300,4100,
7d3f0b21aaaa4bbb8ccc9ddddeeeefff,2026-12-15T10:06:40-03:00,stage,firmware,0,3700,
7d3f0b21aaaa4bbb8ccc9ddddeeeefff,2026-12-15T10:06:40-03:00,stage,loader,3700,900,
7d3f0b21aaaa4bbb8ccc9ddddeeeefff,2026-12-15T10:06:40-03:00,stage,kernel,4600,1000,
7d3f0b21aaaa4bbb8ccc9ddddeeeefff,2026-12-15T10:06:40-03:00,stage,initrd,5600,1500,
7d3f0b21aaaa4bbb8ccc9ddddeeeefff,2026-12-15T10:06:40-03:00,stage,system,7100,3000,
7d3f0b21aaaa4bbb8ccc9ddddeeeefff,2026-12-15T10:06:40-03:00,stage,after,10100,0,
```
