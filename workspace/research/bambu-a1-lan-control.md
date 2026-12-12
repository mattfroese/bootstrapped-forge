# Bambu Lab A1: local (LAN) control for forge

Researched 2026-12-11 for goal `remote_control`. Note: wiki.bambulab.com refused automated fetches (HTTP 402), so I took wiki facts from search snippets and secondary sources and say so where it matters. I did not test anything on our printer.

**Bottom line:** third-party local control of an A1 on current firmware works, but only with **LAN-only mode + Developer Mode** on. That turns off Bambu Cloud and the Handy app. Without Developer Mode, MQTT commands from forge will be rejected (status reads may still work).

---

## 1. Firmware state: LAN-only, Authorization Control, Developer Mode

- **Authorization Control** reached the A/P series in 2025. From **A-series 01.05.00.00** (P1 01.08.02.00) the printer refuses control commands from unofficial software. Sources: [All3DP](https://all3dp.com/4/bambu-labs-controversial-authorization-control-hits-budget-3d-printers/), [Tom's Hardware](https://www.tomshardware.com/3d-printing/bambu-lab-removes-third-party-app-support-for-p-and-a-series-3d-printers), [Bambu blog: auth system](https://blog.bambulab.com/p/a1a5ea3f-ee11-4788-90b0-35f3420713cc/). A rejected command shows up as HMS `0500-0500-0001-0007`, "MQTT command verification failed" ([wiki snippet](https://wiki.bambulab.com/en/x1/troubleshooting/hmscode/0500_0500_0001_0007), [forum](https://forum.bambulab.com/t/mqtt-verification-failed/187612)).
- **Bambu's three options** ([Bambu blog](https://blog.bambulab.com/updates-and-third-party-integration-with-bambu-connect)):
  - stay on old firmware;
  - update and send everything through Bambu Connect;
  - update and turn on **Developer Mode**, which keeps "the MQTT channel, live stream, and FTP open".
  - Bambu does not support Developer Mode. Bambu PR says it does not void the warranty ([Tom's Hardware](https://www.tomshardware.com/3d-printing/bambu-lab-removes-third-party-app-support-for-p-and-a-series-3d-printers)).
- **What Developer Mode does:** per the wiki (via search snippet), "authorization and authentication functions are disabled, and the printer will accept all control commands without verifying their source" ([wiki: enable developer mode](https://wiki.bambulab.com/en/knowledge-sharing/enable-developer-mode)). It only exists inside LAN-only mode, and **you cannot use it with Bambu Cloud at the same time**.
- **How to enable it on the A1** ([SimplyPrint guide](https://help.simplyprint.io/en/article/bambu-lab-lan-only-mode-and-developer-mode-how-to-enable-xa0hch/)):
  1. On the printer: Settings > WLAN/Network > turn on **LAN-only Mode**, then power-cycle.
  2. Go back to the same menu and turn on **Developer Mode**. This needs firmware 01.05.00.00 or later.
  3. Read the access code from the LAN-only screen. If it shows all zeros, turn LAN-only off and on again.
- **What you lose:**
  - the Handy app and cloud printing;
  - OTA firmware updates through Handy. Update offline from microSD instead, or switch modes briefly.
  - **Prints and file transfers need a microSD card in the printer.**
- **Latest firmware (A1):** a public beta, **V01.08.01.26**, was posted 2026-10-27. It requires offline-upgrading first to the "bridge firmware" **01.08.01.00**, and its notes list a "security upgrade" ([forum](https://forum.bambulab.com/t/a1-series-firmware-v01-08-01-26-now-in-public-beta/261620)).
  - The notes do not mention Developer Mode or MQTT. I could not confirm that Developer Mode behaves the same on 01.08.x (unverified).
- **Risks:**
  - A future firmware could narrow Developer Mode. Policy: **turn off auto-update**, write down the working version in the ledger, and test each new firmware by hand before keeping it.
  - The bridge-firmware step suggests downgrades may be one-way (guess).
  - Bambu has threatened legal action against a project that bypassed auth ([Tom's Hardware](https://tomshardware.com/3d-printing/developer-re-enables-3d-printer-features-that-bambu-lab-disabled-firm-promptly-threatens-legal-action-orcaslicer-bambulab-project-now-shuttered)). Use only the official Developer Mode path; never spoof auth.
  - Developer Mode leaves the LAN unauthenticated apart from the access code. Keep the printer on a trusted LAN or VLAN.

## 2. MQTT

Main references: [OpenBambuAPI mqtt.md](https://github.com/Doridian/OpenBambuAPI/blob/main/mqtt.md) and [ha-bambulab commands.py](https://github.com/greghesp/ha-bambulab/blob/main/custom_components/bambu_lab/pybambu/commands.py).

- **Connection:**
  - Broker: `mqtts://<printer-ip>:8883` (TLS). User `bblp`, password = LAN access code.
  - Subscribe to `device/<SERIAL>/report`. Publish to `device/<SERIAL>/request`.
- **Certificate:** the printer uses a cert signed by Bambu's own CA.
  - ha-bambulab bundles the CA and sets `check_hostname=False`.
  - Simpler Node clients use `rejectUnauthorized: false` ([bambu-mcp mqtt-client.ts](https://github.com/schwarztim/bambu-mcp/blob/main/src/mqtt-client.ts)).
  - Recommendation: pin the CA, or at least the cert fingerprint.
- **Connection settings in ha-bambulab:**
  - MQTT v3.1.1, `keepalive=30`, random client id, `clean_session=True`, TLS max 1.2.
  - A watchdog fires after 60 s without messages and sends `pushing.start` ([bambu_client.py](https://github.com/greghesp/ha-bambulab/blob/main/custom_components/bambu_lab/pybambu/bambu_client.py)).
- **Deltas (A1 quirk):**
  - X1 sends full state. **P1 and A1 send only changed fields.**
  - Send `{"pushing":{"sequence_id":"0","command":"pushall"}}` once on connect, then deep-merge each delta into a local state object.
  - Do a deep merge. bambu-mcp's shallow merge clobbers nested objects like `ams`.
- **Rate limit:** OpenBambuAPI warns against pushall more often than **every 5 min on the P1P** (lags the hardware). bambulabs_api enforces at least 60 s. Assume the A1 is similar (unverified).
- **Client limit (unverified):** the broker reportedly accepts only a few concurrent clients. Keep forge to one connection, and avoid running Studio or HA alongside it.
- **Start a print from SD** (`print.project_file`):

```json
{"print":{"sequence_id":"0","command":"project_file",
  "param":"Metadata/plate_1.gcode",          // plate N inside the 3MF
  "url":"file:///sdcard/job.gcode.3mf",      // or "ftp:///job.gcode.3mf"
  "file":"job.gcode.3mf", "subtask_name":"job",
  "project_id":"0","profile_id":"0","task_id":"0","subtask_id":"0",
  "md5":"", "bed_type":"auto", "timelapse":false,
  "bed_leveling":true, "flow_cali":true, "vibration_cali":true, "layer_inspect":false,
  "use_ams":false, "ams_mapping":[0]}}
```

- **Notes on those fields:**
  - URL forms in use:
    - `file:///sdcard/<f>` is used by bambu-mcp, which says it covers A1/P1/X1.
    - `ftp:///<f>` is used by [bambulabs_api](https://github.com/BambuTools/bambulabs_api/blob/main/bambulabs_api/mqtt_client.py).
    - OpenBambuAPI shows `file:///mnt/sdcard`.
    - Try `file:///sdcard/` first and fall back to `ftp:///`.
  - Bed levelling key: `bed_leveling` (ha-bambulab, bambulabs_api) vs `bed_levelling` (OpenBambuAPI). Which one the A1 honours is unverified; sending both is harmless (guess).
  - `ams_mapping` is a 5-slot array filled from the right (`[-1,-1,-1,-1,X]` for 1 colour). A wrong mapping pauses the print.
  - With no AMS Lite (external spool), use `use_ams:false`.
- **Pause / resume / stop:** `{"print":{"sequence_id":"0","command":"pause|resume|stop","param":""}}`, QoS 1. The reply echoes `sequence_id` with `result:"success"`.
- **Raw G-code:** `{"print":{"command":"gcode_line","param":"G28\n","sequence_id":"0"}}`. Useful for light or fan moves only. Never send heater commands without a watchdog.
- **Report fields** (in `print.*`):
  - `gcode_state`: one of `IDLE | PREPARE | RUNNING | PAUSE | FINISH | FAILED` ([bambulabs_api states_info.py](https://github.com/BambuTools/bambulabs_api/blob/main/bambulabs_api/states_info.py)).
  - `mc_percent` (%), `mc_remaining_time` (minutes, per ha-bambulab; unverified), `layer_num`, `total_layer_num`.
  - `print_error` (int; 0 = OK), `mc_print_error_code`.
  - `nozzle_temper`, `bed_temper` and their `*_target_temper`.
  - `stg_cur` (stage: 1 bed level, 2 bed preheat, 7 hotend heat, 255 idle...).
  - `gcode_file`, `subtask_name`.
  - `hms[]` entries are `{attr, code}` ints. ha-bambulab formats them as `HMS_AAAA_AAAA_CCCC_CCCC` from the hex halves of attr and code (unverified exact layout), which maps to wiki pages `wiki.bambulab.com/en/x1/troubleshooting/hmscode/<code>`.
  - **`FINISH` stays latched until the next job.** Detect completion by the edge `RUNNING -> FINISH`, not by the level.
- **A1 temperature quirk:** bambulabs_api uses M140/M104 on A1 firmware ≤01.04 and M190/M109 above that. Avoid ad-hoc temperature G-code.

## 3. File upload (FTPS)

- **Connection:** implicit FTPS `ftps://<ip>:990`, user `bblp` / access code ([OpenBambuAPI ftp.md](https://github.com/Doridian/OpenBambuAPI/blob/main/ftp.md)).
  - The SD card root is `/`. Upload to `/job.gcode.3mf`, which matches the `file:///sdcard/job.gcode.3mf` URL in section 2.
  - Timelapses land in `/timelapse` (unverified for A1).
  - **No SD card means no FTP.**
- **Gotchas:**
  - The server **requires TLS session reuse on the data channel**. Python clients override `ntransfercmd` with `session=self.sock.session` ([bambulabs_api ftp_client.py](https://github.com/BambuTools/bambulabs_api/blob/main/bambulabs_api/ftp_client.py)).
  - Python clients also skip `unwrap()` after STOR because it "causes timeout" (ha-bambulab).
  - **Node `basic-ftp` already reuses the session.** Its `transfer.ts` passes `session: ftp.tlsSessionStore ?? ftp.socket.getSession()` ([source](https://github.com/patrickjuchli/basic-ftp/blob/master/src/transfer.ts)). Licence: MIT.
- **Correct basic-ftp setting:** `client.access({host, port: 990, user: "bblp", password, secure: "implicit", secureOptions: {rejectUnauthorized: false /* or pinned CA */, maxVersion: "TLSv1.2"}})`.
  - **Use `secure: "implicit"`, not `true`.** `true` means explicit AUTH TLS ([basic-ftp README](https://github.com/patrickjuchli/basic-ftp)).
  - bambu-mcp uses `secure: true` on port 990 and keeps a curl fallback, which suggests the `true` setting fails. Don't copy that.
  - `maxVersion` TLS 1.2 mirrors ha-bambulab (guess that it is needed).
- Always `close()` in `finally`. Upload with passive mode (basic-ftp's default). After STOR, check the file with `size()` before sending MQTT start.

## 4. Camera (A1/P1: TLS JPEG stream on port 6000)

- Source: [OpenBambuAPI video.md](https://github.com/Doridian/OpenBambuAPI/blob/main/video.md). X1/P2S/H2 use RTSPS on port 322 instead.
- **Stream:** TLS to `<ip>:6000`, 1280x720 JPEG frames, all integers little-endian. Expect a low frame rate, roughly 1 fps or less (guess).
- **Auth packet (80 bytes):**
  - 16-byte header: `u32 0x40` (payload length = 64), `u32 0x3000`, `u32 0`, `u32 0`.
  - Then `"bblp"` null-padded to 32 bytes.
  - Then the access code null-padded to 32 bytes.
- **Frame:**
  - 16-byte header: `u32 payload_size`, `u32 itrack=0`, `u32 flags=1`, `u32 0`.
  - Then `payload_size` bytes of JPEG (`FF D8 ... FF D9`), arriving in chunks of about 4 KB.
- Node implementation (about 40 lines): [bambu-mcp src/tools/camera.ts](https://github.com/schwarztim/bambu-mcp/blob/main/src/tools/camera.ts). It uses `tls.connect({port:6000, rejectUnauthorized:false})`, `Buffer.alloc(80)`, `writeUInt32LE`, and validates SOI/EOI.
- Robust Python version: ha-bambulab `ChamberImageThread`. It reconnects after 30 s of stall and retries forever with backoff.
- For forge, keep one persistent socket per job, save every Nth frame plus first, last and error frames, and reconnect on stall.

## 5. Open-source references

| Project | Lang | Licence | Use for |
|---|---|---|---|
| [greghesp/ha-bambulab](https://github.com/greghesp/ha-bambulab) (bundles **pybambu**) | Python | MIT | **Best overall protocol reference**: commands.py, models, HMS, watchdog, FTPS and camera quirks. Very active (2.5k stars). |
| [Doridian/OpenBambuAPI](https://github.com/Doridian/OpenBambuAPI) | docs | GFDL-1.3 | **Protocol spec** for MQTT, FTP and video. Read first. |
| [BambuTools/bambulabs_api](https://github.com/BambuTools/bambulabs_api) | Python | MIT | Clean `start_print`, FTPS session-reuse class, state enums. |
| [schwarztim/bambu-mcp](https://github.com/schwarztim/bambu-mcp) | TypeScript | MIT | **Closest Node analogue** (mqtt.js + basic-ftp + raw TLS camera). Copy structure; fix its FTPS `secure` flag and shallow merge. |
| [AndrewLemons/bambu-js](https://github.com/AndrewLemons/bambu-js) | TypeScript | MIT | Small MQTT+FTP lib. Last push 2025-08, so possibly stale. |
| [fdm-monster](https://github.com/fdm-monster/fdm-monster) | TypeScript | AGPL-3.0 | Farm manager with Bambu support. **Read only; don't copy code** (AGPL). |
| [jneilliii/OctoPrint-BambuPrinter](https://github.com/jneilliii/OctoPrint-BambuPrinter) | Python | AGPL-3.0 | Shows the job-lifecycle mapping. Read only. |
| [TFyre/bambu-farm](https://github.com/TFyre/bambu-farm) | Java | Apache-2.0 | Multi-printer web UI with upload, start and camera. |
| [DMontgomery40/bambu-printer-mcp](https://github.com/DMontgomery40/bambu-printer-mcp) | TS | GPL-2.0 | Includes headless slicing docs. Read only. |
| BambuStudio + network plugin | C++ | AGPL-3.0 (Studio); **plugin is a closed binary** | Not usable as a library. |

**For Node:** write our own thin client on `mqtt` (mqtt.js) + `basic-ftp` + `node:tls`. Use OpenBambuAPI and ha-bambulab as the spec, and bambu-mcp (MIT) as a code skeleton.

## 6. Headless slicing

- **BambuStudio CLI** ([wiki: Command-Line-Usage](https://github.com/bambulab/BambuStudio/wiki/Command-Line-Usage)):
  `bambu-studio --orient --arrange 1 --load-settings "machine.json;process.json" --load-filaments "filament.json" --slice 1 --export-3mf out.gcode.3mf model.stl`
  - `--slice 0` slices all plates; `--slice i` slices plate i.
  - Override any key with `--key=value`, e.g. `--curr-bed-type="Textured PEI Plate"`.
  - The exported 3MF contains `Metadata/plate_1.gcode`, which is what `param` points to.
  - The settings JSONs must be **full configs, not the built-in `inherits` stubs**.
- **OrcaSlicer CLI** uses the same flag family ([Orca wiki](https://www.orcaslicer.com/wiki/cli/cli_mode)): `orca-slicer model.stl --load-settings "printer.json;process.json" --load-filaments filament.json --arrange 1 --slice 0 --export-3mf out.3mf`.
- **Known pain** ([forum, late 2025](https://forum.bambulab.com/t/cli-cannot-apply-external-presets/197842)):
  - External presets were silently ignored (`filament_id: unknown`).
  - The Flatpak build rejected the flags.
  - The AppImage needs a display (glfw error) on a headless server.
  - We run on Windows with a desktop session, so the display problem matters less.
- **Plan:** get flattened configs. Either export the A1 + PLA + 0.20mm presets from the GUI, or try `bambu-studio --export-settings settings.json template.3mf` (guess that this yields a flat config). Then **check the output**: unzip the 3MF, confirm `Metadata/plate_1.gcode` exists and `slice_info.config` shows a non-zero filament weight. Fallback: slice in the GUI once and reuse the 3MF.

## 7. Shelly Plus Plug (Gen2) local RPC

- Docs: [Switch component](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/Switch).
- **Calls:**
  - On/off: `GET http://<plug>/rpc/Switch.Set?id=0&on=false` returns `{"was_on":true}`. `toggle_after` (s) is optional.
  - Status: `GET http://<plug>/rpc/Switch.GetStatus?id=0` returns `output` (bool), `apower` (W), `voltage`, `current`, `aenergy.total` (**Wh**), `aenergy.by_minute` (**mWh**, last 3 full minutes), `temperature.tC`.
  - If plug auth is enabled, requests need HTTP digest auth.
- **Config:**
  - `initial_state`: set to `"off"` so the printer stays off after a mains outage (our choice).
  - `auto_off`: leave false.
  - `power_limit` (W): an overpower trip. Something like 500 W is a guess for a 120 V A1.
- **A1 draw** ([Bambu power page via search](https://wiki.bambulab.com/en/general/power-consumption), [forum](https://forum.bambulab.com/t/power-consumption-for-a1-printer/92095)):
  - idle about 5-6 W; steppers energised about 20 W;
  - PLA printing averages about 95 W;
  - 120 V bed heat peaks about 270-350 W, falling as the bed warms.
- **Heuristic:** `apower < 15 W for 3 min` together with MQTT `IDLE/FINISH` and `nozzle_temper < 50` means safe to cut power. Bambu does not document this; it is our own heuristic, so calibrate it on our unit.
- Power data is a second channel for the watchdog. If MQTT says IDLE but the plug shows over 100 W, flag it.

## 8. Copy / avoid, and the architecture for forge

**Copy:**
- ha-bambulab's watchdog (60 s without messages leads to `pushing.start`, then reconnect) and its backoff.
- pushall once per connect plus a deep-merge state cache.
- bambulabs_api's request/response matching by `sequence_id`.
- bambu-mcp's tiny camera client.
- basic-ftp with `secure:"implicit"`.

**Avoid:**
- frequent pushall;
- multiple MQTT clients;
- shallow merges;
- `secure:true` on port 990;
- copying AGPL/GPL code;
- auto firmware updates;
- anything that spoofs Bambu auth;
- cutting power on a timer alone.

**Job sequence** (one state machine per job, logged to ledger/episode):
1. **Slice:** CLI produces `job-N.gcode.3mf`. Verify it contains the plate gcode.
2. **Pre-check (Shelly):** `Switch.GetStatus`. If the plug is off, call `Switch.Set on=true` and wait for MQTT to connect (about 60-90 s boot, guess).
3. **Pre-check (MQTT):** pushall, then require `gcode_state ∈ {IDLE, FINISH, FAILED}`, `print_error==0`, no active HMS, and SD present.
4. **Upload:** FTPS to `/job-N.gcode.3mf`, then check the size.
5. **Start:** publish `project_file`. Expect `result:"success"` and the state to go `PREPARE -> RUNNING` within about 2 min, or else abort and alert.
6. **Monitor:**
   - Merge deltas, log progress/layer/temps every minute, and track HMS.
   - Grab frames: one at start, every N layers, one on any error, one at FINISH.
   - Stall detection: if `layer_num` is unchanged for more than X min while RUNNING, pause and alert.
7. **Finish:** on the edge to `FINISH` (or `FAILED`), take the final frame and record the energy delta from `aenergy.total`.
8. **Cooldown, then power-off:** only when ALL of these hold:
   - state is not RUNNING/PREPARE/PAUSE;
   - `nozzle_temper < 50 °C`;
   - plug `apower < 15 W` sustained for 3 min;
   - no job is queued.
   - Then call `Switch.Set on=false`.

**Safety:**
- Never cut power mid-print or with a hot nozzle. The A1 hotend fan must run to prevent heat creep and clogs.
- A **pause (paused) state** keeps the heaters on. Alert a human and don't power off automatically unless it lasts more than T and the temperatures have dropped.
- The watchdog's emergency path is MQTT `stop`, not power. Use the plug only if MQTT is dead AND power draw shows heaters running with no state reports for more than 10 min. That is a last resort; log it loudly.
- **Test article caveat:** the A1 is a bed-slinger with no part ejection, so someone has to clear the plate between the 3 jobs. Alternative (guess, risky): print 3 small, low parts in separate bed regions and set `bed_leveling:false` on jobs 2-3, because the A1's nozzle-probe levelling may hit earlier parts. Prefer a human plate swap, confirmed through the camera frame.
- Keep the access code in a secrets store, not in config/*.yaml. Keep the printer and plug on the LAN only.
