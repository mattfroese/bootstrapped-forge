# JLCPCB + KiCad headless workflow (for `pcb_outsourced`)

Researched 2026-12-11. Prices in USD unless stated. "(unverified)" means I could not confirm it from a primary source. "guess" means my own estimate.
Goal: the engineer agent produces a KiCad project, then a script runs ERC/DRC and exports Gerber/drill/BOM/CPL. A human uploads the files to JLCPCB. A simple board arrives assembled and passes bring-up.

## 1. Headless KiCad: `kicad-cli` (v8/v9; KiCad 10 is out)

Source: KiCad 9 CLI reference https://docs.kicad.org/9.0/en/cli/cli.html (KiCad 10 docs: https://docs.kicad.org/10.0/ca/cli/cli.html).
On Windows the binary is `C:\Program Files\KiCad\9.0\bin\kicad-cli.exe`. Pin one KiCad major version in config, because the file formats change between versions.

```sh
P=board                      # board.kicad_sch / board.kicad_pcb
OUT=out/jlc; mkdir -p $OUT

# ERC. Exit code 0 = clean, 5 = violations (only when --exit-code-violations is passed)
kicad-cli sch erc --format json --severity-error --exit-code-violations -o $OUT/erc.json $P.kicad_sch

# DRC with schematic parity check. Same exit-code convention (0 / 5)
kicad-cli pcb drc --format json --schematic-parity --severity-error --exit-code-violations \
  --units mm -o $OUT/drc.json $P.kicad_pcb

# Gerbers. Use `gerbers` (plural): `gerber` is deprecated and removed in KiCad 10
kicad-cli pcb export gerbers -o $OUT/gerber/ \
  -l F.Cu,B.Cu,F.Paste,B.Paste,F.Silkscreen,B.Silkscreen,F.Mask,B.Mask,Edge.Cuts \
  $P.kicad_pcb
#  (or --board-plot-params to reuse the plot settings saved in the .kicad_pcb)

# Drill files (Excellon, metric, decimal format)
kicad-cli pcb export drill -o $OUT/gerber/ --format excellon -u mm \
  --excellon-zeros-format decimal --drill-origin absolute --excellon-oval-format alternate \
  --generate-map --map-format gerberx2 $P.kicad_pcb

# Position (CPL) file, SMD only, in mm (the default unit is inches!)
kicad-cli pcb export pos --format csv --units mm --side both --smd-only --exclude-dnp \
  -o $OUT/pos.csv $P.kicad_pcb

# BOM in the column names JLC expects. Needs an `LCSC` field on every symbol
kicad-cli sch export bom --exclude-dnp \
  --fields 'Value,Reference,Footprint,LCSC' \
  --labels 'Comment,Designator,Footprint,LCSC Part #' \
  --group-by 'LCSC,Value,Footprint' --ref-range-delimiter '' \
  -o $OUT/bom.csv $P.kicad_sch
```
- `--ref-range-delimiter ''` turns off "R1-R5" range collapsing, because JLC wants "R1,R2,...". The flag is in KiCad 8+ (unverified). Check the output either way.
- The DRC/ERC JSON contains a `violations[]` array with `severity`, `type`, `description` and `items[]` (shape from memory, unverified). Have the agent parse that rather than grepping the text report.
- KiCad 9+ adds **jobsets**: `kicad-cli jobset run --stop-on-error -f fab.kicad_jobset board.kicad_pro`. One file can hold all the outputs above. That is attractive, but it is less transparent than plain commands.
- **CPL header fix.** `pos.csv` has the columns `Ref,Val,Package,PosX,PosY,Rot,Side`. JLC wants `Designator,Val,Package,Mid X,Mid Y,Rotation,Layer` (its uploader can also map columns manually). Rename the headers with a small script, and apply the rotation corrections at the same step (section 2).
- Zip `gerber/` (Gerbers plus drill files) as `gerber.zip`. Upload `bom.csv` and `cpl.csv` separately.
- Prior art for plain-CLI pipelines: Hackaday log https://hackaday.io/project/205732-vertical-led-digit-display-boards/log/247882-generating-pcb-production-files-with-kicad-cli, obra/kicad-git-tools Makefile (`make fabrication-outputs-jlcpcb`) https://github.com/obra/kicad-git-tools, and KiForge (KiCad 10, GitHub Action/CLI) https://github.com/alphaseneca/kiforge (not reviewed).

## 2. Converting to JLCPCB format: tools, headless support, licences

| Tool | What it does | Headless? | Licence |
|---|---|---|---|
| Bouni kicad-jlcpcb-tools https://github.com/Bouni/kicad-jlcpcb-tools | KiCad plugin. Searches the JLC parts DB, assigns LCSC numbers, writes Gerber/drill/BOM/CPL, has a rotation-correction manager. Supports KiCad 7-10 | **No.** GUI only. Its "standalone mode" is for debugging and uses stub data | MIT |
| Fabrication Toolkit (bennymeg) https://github.com/bennymeg/Fabrication-Toolkit | One-click JLC Gerber/BOM/CPL/IPC netlist zip | **Yes:** `python -m plugins.cli -p board.kicad_pcb` (on Windows, run under KiCad's Python). Has flags such as `--autoFill` and `--excludeDNP` | Apache-2.0 |
| KiBot https://github.com/INTI-CMNB/KiBot | YAML-driven CI exporter. Has a built-in JLCPCB template and `_rot_footprint` / `_rot_footprint_jlcpcb` rotation filters. Docker images for KiCad 5-10 | **Yes** (designed for CI) | AGPL-3.0 (we only run it as a tool, so that's fine) |
| easyeda2kicad https://github.com/uPesy/easyeda2kicad.py | Fetches symbol, footprint and 3D model by LCSC ID: `easyeda2kicad --full --lcsc_id=C2913974 --output libs/lcsc` | Yes | AGPL-3.0 |
| JLC2KiCad_lib https://github.com/TousstNicolas/JLC2KiCad_lib | Same idea: `JLC2KiCadLib C2913974 -dir libs/jlc`. The author calls it "completed" (bug fixes only) | Yes | MIT |
| matthewlai JLCKicadTools https://github.com/matthewlai/JLCKicadTools | The original rotation DB and BOM/CPL script | Yes | GPL-3.0, **deprecated** (points to Fabrication Toolkit) |

**Rotation offsets (the classic failure).** KiCad's footprint zero-orientation often differs from JLC's footprint library. SOT-23, SOT-223, QFN, electrolytic caps and diodes are the usual offenders. Bottom-side parts add a mirroring issue, and JLC has changed its bottom convention several times (KiBot issue https://github.com/INTI-CMNB/KiBot/issues/510).
The fixes people use:
- **Per-part field.** Fabrication Toolkit reads `FT Rotation Offset` / `Rotation Offset` / `RotOffset` and `FT Position Offset` ("x,y"). KiBot reads `JLCPCB Rotation Offset` / `JLCRotOffset`. Put this in the footprint/symbol field so it travels with the part.
- **Pattern DB.** Footprint-name regex → rotation, as in Bouni's rotation manager (importable CSV, `CORRECTIONS.md`), KiBot `rotations_and_offsets`, or Matthew Lai's DB.
- **Check JLC's DFM preview.** After upload, JLC renders the parts on the board, and you can pay $0.45 for "confirm parts placement" so an engineer checks it (https://jlcpcb.com/help/article/pcb-assembly-price). For us: **a human looks at the JLC preview before paying, every time.** The agent should also render its own overlay.
- My recommendation: a tiny in-repo Python post-processor (pos.csv → cpl.csv) with our own `rotations.csv` (regex,deg,dx,dy). It is easy for the agent to own, test and extend. Optionally seed it from Bouni's/Matthew's tables (check those tables' licences before copying the data).

## 3. JLCPCB cost model (as of late 2026)

Official price page (updated Oct 22, 2026): https://jlcpcb.com/help/article/pcb-assembly-price. Prototype page: https://jlcpcb.com/solutions/pcb-prototype-assembly

| Item | Economic PCBA | Standard PCBA |
|---|---|---|
| Qty assembled | **2 to 50** | 2 to 80k |
| Sides | one side (top or bottom) | single or double |
| Setup fee | **$8.18** | $25.56 single / $51.12 double |
| Stencil | **$1.53** | $8.21 / $16.42 |
| SMT joints | $0.0016/joint | $0.0016/joint, then tiers |
| Extended part feeder loading | **$3.07 per unique extended part** | $1.53 (basic or extended) |
| Basic parts | no loading fee | no loading fee |
| "Preferred extended" | no loading fee on Economic | fee applies |
| Hand-soldering (THT) | $3.58/order + $0.0164/joint | same |
| Min package / pitch | 0402, 0.4 mm IC pitch, 0.5 mm BGA | 0201, 0.35 mm |
| Layers | 2/4/6 | 1-32 |

- The FAQ https://jlcpcb.com/help/article/pcb-assembly-faqs says "$3 per extended". A third-party post claims a 2025-12-19 cut to ~$1.50 (https://techoverflow.net/2024/04/09/jlcpcb-pcba-assembly-price-overview/), but the official page still shows $3.07 for Economic. **Use $3.07.**
- Bare 2-layer boards up to 100x100 mm, 5 pcs: ~$2 (the long-running promo, e.g. https://lcsc.com/pcba). With PCBA, JLC fabs 5 and assembles ≥2 of them. The board cost stays roughly $2-5 (unverified; it depends on colour/finish; keep green HASL or lead-free HASL).
- Parts are charged at LCSC price, with **minimum buy quantities and attrition**. Passives often come in 20-100 pcs minimum lots, but at fractions of a cent each. You pay for spare parts, which then sit in your JLC parts inventory.
- A "PCBA Prototype" $16 coupon is shown to new accounts (30 days). Its terms are unclear (unverified). Claim it before the first order.
- Economic PCBA lead time is 1-3 days plus PCB fab ~2-3 days.

### Worked estimate: tiny first board (~10 basic part types, 1-2 extended, 5 PCBs, 2 assembled)
| Line | USD |
|---|---|
| PCB 2-layer, ≤50x50 mm, 5 pcs, green HASL | 2.00 (guess 2-5) |
| Economic setup | 8.18 |
| Stencil | 1.53 |
| Extended loading, 2 × 3.07 | 6.14 |
| SMT joints, 2 boards × ~40 joints × 0.0016 | 0.13 |
| Parts: basic passives (min lots) ~1.00, MT6701CT ×2 (+attrition) ~4.00, connector ~0.50 | ~5.50 |
| Confirm parts placement (optional, recommended first time) | 0.45 |
| **Subtotal** | **~24 USD** |
| Shipping, Global Standard Direct Line (economy, ~7-12 days) | ~6-10 (guess) |
| Shipping, DHL Express (3-5 days) | ~18-25 (guess; one Canadian report: $19 DHL, https://www.eevblog.com/forum/eda/bad-experience-with-jlcpcb-and-dhl-things-you-should-know-before-ordering-pcbs/msg3337630/) |
| **Total with Global Standard** | **~30-34 USD ≈ CAD 42-48** (USD→CAD ≈1.38-1.40, guess; check the rate at order time) |
| GST/HST on import (value > CAD 20) | 5% GST (AB) to 13-15% HST → ~CAD 2-7 |
| Courier brokerage (DHL may bill a separate duty/tax processing fee; reports of ~$17-20) | 0-20 (unverified) |
| **Landed, economy shipping** | **~CAD 47-55** (guess). DHL could reach CAD 70-90 with brokerage |

If the $16 coupon applies, the landed total drops to ~CAD 25-35.

**Canadian import rules:**
- The CUSMA thresholds (CAD 150 duty / CAD 40 tax) apply **only to courier shipments from the US or Mexico** (https://www.cbsa-asfc.gc.ca/services/cusma-aceum/lvs-efv-eng.html).
- For goods from China, the threshold is **CAD 20** for both courier and post (JLC's own table also says 20 CAD: https://jlcpcb.com/help/article/Customs,-Duties-and-Taxes). Above that, GST/HST is due.
- CBSA Customs Notice 26-13 (June 2026) changed CLVS/CARM procedure only, not the thresholds: https://www.cbsa-asfc.gc.ca/publications/cn-ad/cn26-13-eng.html.
- Customs duty on bare PCBs (HS 8534) and on these assemblies is likely 0% MFN (unverified). As far as I know, Canada's China surtaxes (EVs/steel/aluminum) don't cover PCBs (unverified). So expect **tax plus handling, not duty**.
- JLC: "duties and taxes are the customer's responsibility". No DDP for Canada was found. If Canada Post delivers, it may add a handling fee (~CAD 10, unverified).
- **Budget rule:** the first order should come in under ~CAD 60 landed, leaving ≥CAD 40 of the month's CAD 100.

## 4. Design rules (JLC standard 2-layer, which is what Economic PCBA uses)
From https://jlcpcb.com/capabilities/pcb-capabilities:
- Trace/space min 0.10/0.10 mm (4 mil) at 1 oz. Some sources say 5 mil (0.127 mm) on outer layers (KiCad forum https://forum.kicad.info/t/understanding-the-jlcpcb-com-design-rules/59699/1).
- **Our rule: 0.15 mm / 0.15 mm (6 mil)** for margin and the cheapest tier.
- Via: min drill 0.15 mm, pad 0.25 mm (cheapest pricing needs ≥0.3 mm drill). **Our rule: 0.3 mm drill / 0.6 mm pad.**
- PTH annular ring: min 0.18 mm, recommended 0.25 mm. Hole-to-hole: 0.2 mm (vias), 0.45 mm (pads).
- Copper to board edge ≥0.2 mm routed (≥0.4 mm V-cut). Our rule: 0.3 mm.
- Solder mask bridge 0.10 mm (green). Silkscreen line ≥0.15 mm, text height ≥1.0 mm.
- DRC rule files (`.kicad_dru`; copy into the project as `<project>.kicad_dru`):
  - **Cimos/KiCad-CustomDesignRules** (maintained; KiCad 8 syntax, forward-compatible with 9/10; includes a test board): https://github.com/Cimos/KiCad-CustomDesignRules
  - labtroll/KiCad-DesignRules (KiCad 7 origin): https://github.com/labtroll/KiCad-DesignRules
  - sethfischer gist (2- and 4-layer): https://gist.github.com/sethfischer/ca4ad368097fd965f45e7bf84c99179d
  - Also set the board-setup constraints (min track/via/clearance) to our rules, so that `kicad-cli pcb drc` enforces them even without the .dru file.

## 5. Recommended first board: MT6701 magnetic encoder breakout ("ENC-1")

This is the part the actuator needs. Berkeley Humanoid Lite pairs a B-G431B-ESC1 driver with an AS5600 encoder on each actuator (https://arxiv.org/html/2504.17249v1). An encoder board is the first custom PCB we would make anyway. The MT6701 is pin-friendlier and faster than the AS5600 (14-bit, SSI/I2C/ABZ/UVW/analog). Bring-up is easy: read the angle over I2C/SSI from any MCU or the ESC1, spin a diametric magnet by hand, and log the result.

- Shape: Ø25 mm round (or 25x25), 2-layer, 1.6 mm, green HASL. The sensor sits centred on the top side, with 2-4 M2 mounting holes matched to a printed motor-back mount.
- BOM (≈10 lines). Check each LCSC number's stock/type in the JLC parts library at design time:
  - U1 **MT6701CT-STD** SOP-8, LCSC **C2856764** (~$1.92 @1, extended). SOP-8 is chosen over the QFN version (C2913974) for hand-reworkability.
  - C1 100 nF 0402/0603 (basic), C2 1 µF (basic). Supply decoupling.
  - R1/R2 4.7 kΩ I2C pull-ups (basic, DNP-able). R3 10 kΩ for mode/config pins as per datasheet (basic).
  - D1 LED 0603 + R4 1 kΩ power indicator (basic). Optional, but it gives instant visual bring-up.
  - Optional U2 3.3 V LDO (e.g. a basic-library XC6206/AMS1117-type, check which is basic) so it runs from 5 V.
  - J1 JST-SH 1.0 mm 6-pin SMD (likely extended; this is the 2nd extended part). Or skip it and use 2.54 mm pads hand-soldered at home, which keeps it to 1 extended part.
  - Test pads for VCC, GND, SDA/SSI_CLK, SCL/SSI_DO, A, B, Z.
- Panel option: also add the same board with a CAN transceiver (e.g. TJA1051/SN65HVD230-class, check basic) later as ENC-2. Keep v1 minimal.
- **Pass criteria (test article):** 2 assembled boards arrive. Visual check that U1's pin-1 orientation matches. Current draw within spec. I2C angle register responds. A 360° hand rotation reads monotonic 0→16383. Optional: compare against the printer's stepper position.
- Alternatives considered:
  - CAN transceiver breakout: useful, but cheap modules already exist.
  - Enclosure sensor board (SHT4x + thermistor): useful to the watchdog, but less on the critical path.
  - AS5047P: SPI, more expensive, usually extended and sometimes out of stock.

## 6. Open-source FOC drivers to learn from later

| Board | Licence | Notes / cost |
|---|---|---|
| **B-G431B-ESC1** (ST, off-the-shelf) | ST eval board (schematics/Gerbers published; not OSHW) | ~USD 19 (BHL paper); DigiKey.ca ~CAD 61 seen (https://www.digikey.ca/en/products/detail/stmicroelectronics/B-G431B-ESC1/10321670). STM32G431 + L6387 + MOSFETs, CAN pads. The **baseline to beat** at ~20 boards |
| **moteus** (mjbots) https://github.com/mjbots/moteus | Apache-2.0 for fw + hw ("unless otherwise noted") | r4.11/c1/n1/x1. Gold-standard actuator controller; dense 4-layer. Commercial board ~USD 70-150 (unverified) |
| **SimpleFOC Mini** https://github.com/simplefoc/SimpleFOCMini | MIT | DRV8316, 5-35 V, 8 A; EasyEDA design with JLC BOM/CPL in repo; "~5 EUR" at JLC. Driver only (no MCU) |
| **MESC / MP2** https://davidmolony.github.io/MESC_Firmware/MP2/INTRO.html, https://github.com/badgineer/MP2-ESC | Firmware BSD-3; hardware licence unverified | High-power (100 A+) ESC, overkill for joints. F405 pill companion has a KiCad BOM with JLC links (https://github.com/davidmolony/F405_pill) |
| **ODrive v3.x** https://github.com/odriverobotics/ODriveHardware | MIT for ≤v3.5 files; v3.6+ is closed | Learning reference only; NRND |
| **foc8313** https://www.github.com/williamhaarhoff/foc8313 | see repo (unverified) | DRV8313 small FOC board; ~USD 20/board at qty 10 via JLC |
| **Berkeley Humanoid Lite** https://github.com/HybridRobotics/Berkeley-Humanoid-Lite | Code MIT, hardware CC BY-SA 4.0 | Uses **off-the-shelf B-G431B-ESC1 + AS5600** with its own firmware, over CAN 2.0 at 1 Mbps. Actuator BOM ~USD 136-188 |

Takeaway: a credible path is the ESC1 off the shelf now, then our encoder board (section 5), then a custom G431 + DRV83xx board designed from SimpleFOC Mini/moteus patterns. Expect ~USD 15-30/board at qty 20 with JLC assembly (guess).

## 7. What to copy / what to avoid

**Copy:**
- **LCSC number as a symbol field (`LCSC`) on every placed part**, chosen from the JLC parts library with a preference for *Basic* or *Preferred Extended* parts. The pipeline fails if any non-DNP part lacks it.
- Generate footprints for anything non-generic with easyeda2kicad/JLC2KiCad_lib, **from the exact LCSC part that will be placed**. That way the footprint, pinout and orientation match JLC's library.
- A deterministic script: ERC → DRC (exit code 5 = stop) → exports → CPL fixer → zip. All outputs go to `out/jlc/<git-sha>/`.
- A pre-order **stock check**: query the JLC/LCSC stock for each LCSC number at order time. Stock changes daily. JLC's own BOM upload also flags shortages.
- Human review of JLC's 3D/DFM placement preview, plus $0.45 placement confirmation on the first orders.
- Pin-1 marks and polarity marks in silkscreen. Test pads on every net that matters. A version/date and git sha in copper or silkscreen.
- Generous rules (6/6 mil, 0.3 mm vias), one-sided SMD, 0603 where possible. Stay well inside Economic limits.

**Avoid:**
- **Rotation errors.** These are the most common PCBA failure (SOT-23, QFN, polarised parts). Use the per-part offset field or regex table, and check the preview.
- Wrong footprint variant: e.g. MT6701**CT** (SOP-8) vs **QT** (QFN-16) are different LCSC numbers, C2856764 vs C2913974. Also SOT-23-3 vs SOT-23-5, and 0402 vs 0603.
- Missing or blank LCSC fields. JLC silently skips those parts, so the board arrives with them unpopulated.
- **Letting JLC substitute parts** without review. When an ordered part is out of stock, the order-flow suggestions can swap in a different value/package. Reject any substitution the agent didn't approve.
- Too many extended parts: each one costs $3.07 on Economic. Prefer basic-library equivalents for passives, LEDs, LDOs and diodes.
- Using `--units in` by accident in the pos export (the default!). Mixing `--use-drill-file-origin` in one export but not another, which offsets the CPL against the Gerbers.
- Through-hole connectors in the assembled BOM: they trigger the hand-soldering fee ($3.58 + joints). Solder them at home.
- Double-sided placement, which forces Standard PCBA ($25.56+ setup).
- Ordering several designs separately: each order pays setup again. Batch designs into one order when possible, though the panel fee is $8.18 × (designs−1).
