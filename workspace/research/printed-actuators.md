# Printed robot actuators: cycloidal vs planetary (for `actuator_v1`)

Researched 2026-12-11. Prices in USD unless stated. "(unverified)" means I could not confirm it from a primary source. "(guess)" means my own estimate.
Test article for `actuator_v1`:
- 15 Nm peak
- < 1° backlash
- 30 min at rated load without overheating

Constraints: Bambu A1 (open frame; PLA/PETG/TPU), CAD 100/month.
See also `berkeley-humanoid-lite.md` and `toddlerbot.md`.

## 1. Measured results (comparison table)
"Peak" is measured unless marked. Holding or stall torque is not continuous torque.

| Project | Gearbox, ratio | Motor / driver / encoder | Peak torque | Cont. torque | Backlash | Efficiency | Other | Material | Cost |
|---|---|---|---|---|---|---|---|---|---|
| **Berkeley Humanoid Lite 6512** [1] | Cycloidal, 1 stage, 15:1 (from docs) | MAD M6C12 150KV / B-G431B-ESC1 / AS5600 | not published; ~20 Nm (unverified) | n/a | max 0.0229 rad (1.31°), std 0.24°, 6 fresh units | ~90%, drops when hot | stiffness 319 Nm/rad; 60 h at ~2.5 Nm, no failure | PLA, Bambu X1C | $188 |
| BHL 5010 [1] | Cycloidal 15:1 | 5010 110KV / same | ~12 Nm (unverified) | n/a | n/a | n/a | | PLA | $136 |
| **Urs et al. 2022 (Michigan)** 7.5:1 [2] | Planetary 7.5:1 | T-Motor RI50 | 19.1 Nm for 2 s; 7.5 Nm for 20 s | 4.4 Nm | +26 mrad growth over 57 h | -2 to 3.5%, then recovered | 482 g; 420k-stride test, no failures, plastic dust | FDM PLA, plus **SLA high-temp resin next to the motor** | < $200 |
| Urs et al. 15:1 [2] | Bilateral / Wolfrom (3K-type) 15.04:1 | RI50 | 38.2 Nm for 2 s; 15 Nm for 20 s | 8.8 Nm | n/a | n/a | 536 g; two $5 fans cut thermal resistance 3.5x | same | < $200 |
| **COMPAct SSPG** (ICRA 2026) [3] | Single-stage planetary 7.2:1 | T-Motor MN8014 | tested to 18 to 20 Nm (no failure rating) | n/a | 0.59° | 60 to 80% (96% predicted) | 243 Nm/rad | PLA, 100% infill, X1C | n/a |
| COMPAct CPG [3] | Compound planetary 14:1 | MAD M6C12 | n/a | n/a | 2.6° | ~60% | 202 Nm/rad | same | n/a |
| **OpenQDD v1** (Aaed Musa) [4] | Helical planetary 9:1 | Eaglepower 8308 90KV / ODrive S1 (onboard encoder) | 16.36 Nm holding | n/a | n/a | n/a | 935 g; author later says parts "repeatedly broke under load" (SLA prints) | PLA (Instructables) | $247 |
| OpenCycloid (Aaed Musa) [5] | Cycloidal 20:1, 2 discs, high eccentricity | Eaglepower 90KV / ODrive S1 | 55 Nm holding; 29.4 Nm "working" | n/a | n/a | n/a | built because OpenQDD lacked torque | printed | n/a |
| Caden Kraft QDD [6] | Cycloidal-profile planetary | hand-wound ironless Halbach stator / cheap integrated controller | 29.4 Nm at 50 A (test stopped, no failure) | n/a | n/a | n/a | | printed, brass inserts | < $80 (with controller) |
| Koshiro KRC actuator [7] | Cycloidal 9:1 | BLDC / custom STM32G431 + DRV8323 + CAN / MT6816 | 10.6 Nm at 7.1 A (62% of ideal 17.2 Nm) | n/a | n/a | ~62% at peak | 12 used in a quadruped | printed, resin housing | n/a |
| scferro quadruped [8] | Cycloidal 19:1 (highest ratio that stayed backdrivable) | 5008 / ODrive / AS5045B | > 12 Nm static (driver-current limited) | n/a | n/a | n/a | 454 g; loosened during break-in | printed | < $60 |
| HowToMechatronics [9] | Cycloidal 15:1 vs 2-stage planetary 16:1 vs belt 16:1 | NEMA17 stepper | cyc 1.6 to 1.8 Nm; planet 2.9 to 3.5 Nm | n/a | cyc 60 to 150 arcmin; planet 30 to 60 arcmin | cyc 60 to 66%; planet 78 to 95% | **cycloid failed after ~2 h** (PLA disc wear); planetary survived 10 h | PLA | ~$25 |
| PLA vs Al cycloid, 24:1 [10] | Cycloidal 24:1 | n/a | PLA 18.3 Nm vs Al 31.5 Nm max | n/a | n/a | n/a | | PLA | n/a |
| Twente MSc (Volbeda 2024) [11] | Printed cycloidal QDD plus anti-backlash (conical disc / split disc) | n/a | n/a | n/a | backlash 2 to 3x lower with preload | friction < 2x higher | | mostly printed | n/a |
| MIT Mini Cheetah (metal reference) [12] | Planetary ~6:1 (6:1 widely quoted; MIT page says 5.8:1 for Cheetah) (unverified) | modified hobby outrunner | > 17 Nm | n/a | n/a | ~70% (blog) | ~0.44 to 0.48 kg (unverified) | aluminium/steel | ~$300 (Hackaday) |

Not useful for numbers:
- **ToddlerBot** uses Dynamixels: about 0.25° backlash, about 58% efficiency, 1 to 3 Nm. It is a precision target only [13].
- **Stanford Doggo** uses MN5212 motors with 3:1 belts; there is no printed gearbox [14].
- **Stanford Pupper v2** uses DJI M2006 motors with metal 36:1 gearheads (unverified).
- **James Bruton's openDog v3** switched from belts to printed cycloidal drives with ODrives, about $2k per robot. I found no published torque or backlash numbers [15].
- **Skyentific's** printed planetary arm actuators: I found no measured numbers [16].
- **Scott Bezek** is not relevant (smart-knob haptics, not gearboxes).

Sources:
- [1] https://arxiv.org/html/2504.17249v1 , https://berkeley-humanoid-lite.gitbook.io/docs/in-depth-contents/motor-characterization.md
- [2] https://arxiv.org/html/2202.12395
- [3] https://arxiv.org/html/2510.07197v2 (code https://github.com/singhaman1750/COMPAct)
- [4] https://github.com/aaedmusa/openqdd-v1 , https://www.instructables.com/OpenQDD-V1-3D-Printed-Robotic-Actuator , https://hackaday.io/project/192122-tops/log/221565-qdd-actuators
- [5] https://www.instructables.com/OpenCycloid-3D-printed-Open-Source-Robotic-Actuato (numbers via search snippet, unverified)
- [6] https://hackaday.com/2025/07/14/a-budget-quasi-direct-drive-motor-inpired-by-mits-mini-cheetah (generator: https://github.com/CKraft11/pygeartrain, MIT)
- [7] https://circuitdigest.com/news/robot-dog-gets-12-homemade-actuators-each-with-a-custom-foc-driver-and-3d-printed-gearbox , https://github.com/KoshiroRobot/KRC-Actuator (MIT)
- [8] https://scferro.github.io/projects/03-actuator
- [9] https://howtomechatronics.com/how-it-works/what-is-the-best-3d-printed-drive-for-your-next-robotic-project/
- [10] https://www.scientific.net/AST.181.419 (abstract only)
- [11] https://essay.utwente.nl/fileshare/file/103595/103595_Volbeda_MA_EEMCS.pdf
- [12] https://dspace.mit.edu/bitstream/handle/1721.1/118671/1057343368-MIT.pdf , https://biomimetics.mit.edu/research/1a9ba04b-d200-4743-b8fc-bf231f3231f0
- [13] https://arxiv.org/html/2502.00893v4
- [14] https://arxiv.org/pdf/1905.04254
- [15] https://hackaday.com/2021/12/18/opendog-version-3-is-ready-to-go-walkies
- [16] https://hackaday.com/2021/11/19/cheap-big-servo-for-robot-arm

## 2. What the evidence says

**Cycloidal (single stage, 9:1 to 20:1)**
- Pros:
  - High ratio in one stage, so a cheaper and smaller motor reaches 15 Nm.
  - Load is shared over many lobes.
  - Stiffer than printed planetaries: 319 vs 202 to 243 Nm/rad, consistent with the BiPathCPG claim (https://arxiv.org/pdf/2611.24142).
  - Tolerant of FDM resolution.
  - BHL got about 90% efficiency and 60 h of life in PLA.
- Cons:
  - Very sensitive to lobe/pin clearance. Too tight and it won't backdrive; too loose and backlash appears (scferro, HowToMechatronics).
  - Wears during break-in.
  - Two discs 180° out of phase are needed to cancel vibration.
  - The ring pins need radial backing (Hackaday commenter).
  - Hobby builds often get 60 to 66% efficiency (HTM, Koshiro), so BHL's 90% reflects careful design, not the default.
**Planetary (single stage, 6:1 to 9:1)**
- Pros:
  - Most backdrivable.
  - Best measured printed backlash: 0.59° (COMPAct SSPG).
  - Efficient when tuned.
  - Proven on Mini Cheetah-style robots.
- Cons:
  - Reaching 15 Nm at 7 to 9:1 needs a big 80 mm-class motor (8308, MN8014, RI50) at 20 to 40 A.
  - The sun gear teeth are the weak point. OpenQDD parts broke; Urs used SLA high-temp resin near the motor.
**Compound / 3K / Wolfrom / split-ring**
- These reach 14 to 16:1 in one housing.
- But measured printed results are worse: COMPAct CPG had 2.6° backlash and ~60% efficiency.
- The exception is Urs' bilateral 15:1, which held 15 Nm for 20 s and 8.8 Nm continuous with fans.
- More meshes means more accumulated FDM error. Use only if cycloidal fails.
**Failure modes seen**
1. Lobe or tooth wear and loosening during break-in (scferro, HTM, BHL backlash growth).
2. Fine plastic dust in the transmission, giving an efficiency dip (Urs).
3. Tooth or part breakage under load (OpenQDD).
4. Delamination along layer lines. Fixed with through-bolts and embedded brass hex (BHL).
5. Heat. PLA's glass transition is about 55 to 60 °C; drone motors easily exceed that at the stator. BHL efficiency drops when hot. Urs moved motor-adjacent parts to high-temp resin and added fans for about 2x continuous torque. A plastic-gear study reports PLA gears failing thermally where ABS/PA failed at the tooth root (https://core.ac.uk/download/344930136.pdf).
6. Creep in press-fit bearing seats under sustained load and heat (forum-level evidence; PETG creeps less than PLA long-term).
7. Electronics: fragile ESC1 CAN pads; drivers that can't supply current (scferro, Caden Kraft).

## 3. Recommendation for `actuator_v1`

**Gearbox: single-stage cycloidal at 15:1 with two discs 180° out of phase.** Fork the BHL 6512 geometry (CC BY-SA 4.0):
- 16 ring pins, 15 lobes
- ~2 mm eccentricity
- 8 mm steel ring rollers
- 6811 output bearing
- Brass hex inserts in the input shaft
- Through-bolts across the stack

It already fits our bed, and its PLA performance is measured.
**Motor: 60 to 65 mm, low-kV (about 110 to 150 KV) drone outrunner**, e.g. MAD M6C12 150KV ($129, Kt 0.092 Nm/A measured).
- 15 Nm out at 15:1 and 90% needs about 1.11 Nm at the motor, i.e. about 12 A (guess). Comfortable for a 40 A driver.
- At an assumed 5 Nm "rated" load: about 4 A, a few watts of copper loss (guess). That should pass 30 min if PLA is kept off the stator.
- Cheaper fallback: a 5010 110 to 140 KV (Kt ~0.09 to 0.12). It reaches 15 Nm at about 9.5 A, but with about 80 W loss at peak (guess), so peak only.
- Avoid high-kV (300 KV+) 5010s, which need 40 A+ for the same torque.
- Avoid gimbal 8108/GBM motors: high resistance and too little torque per amp at our voltage (guess).

**Driver: B-G431B-ESC1** (40 A peak, CAN; distributors $31 to $40, BHL quotes $19).
- Flash Recoil firmware so we inherit BHL's working CAN protocol and calibration scripts.
- SimpleFOC supports this board and is the fallback.
- Upgrade path: moteus-c1 ($69, 20 A peak / 5 A continuous uncooled). It has a nicer toolchain but is lower current.
- ODrive S1 ($149) is too expensive for 12+ joints.
- Strain-relieve the CAN pads.

**Encoder:** start with **AS5600** to match BHL firmware ($3), then move to **MT6701** (14-bit, ABZ/SSI/I2C; SimpleFOC I2C support merged June 2024).
- AS5047P over SPI is awkward on the ESC1 (forum reports).
- All of these are motor-side only. Plan ToddlerBot-style printed zero jigs for homing, or add a cheap output-side AS5600 later.

**Material:**
- PLA (Bambu PLA Basic, as BHL) for the discs and housing on v1.
- **PETG for the motor mount and any part touching the stator**, plus an air gap or standoff.
- Print one set of PETG discs too and compare wear.
- TPU only for bumpers.

**Budget:** about $190 USD, roughly CAD 260 to 290 landed (guess).
- Month 1: driver, encoder, bearings, pins, inserts, plus coupons.
- Month 2: motor.
- Or buy a cheaper 5010 for a first article and an M6C12 later.

**Spec risk to raise now:**
- BHL's fresh-unit backlash maximum is 1.31°, so a straight copy may fail "< 1°".
- Plan a clearance sweep (coupon C below) and break-in, possibly an anti-backlash preload (Twente: 2 to 3x less backlash).
- Or agree to accept ≤ 1.5° for v1.
- Also define "rated load". Suggest 5 Nm, about 1/3 of peak, consistent with BHL walking at about 30% of its limit (guess).

## 4. `process_db` coupons to print first (in order)
Print every coupon in the **same orientation as the real part**: bores axis-vertical (Z), discs flat. Use the actuator print profile; COMPAct used 100% infill on gears. Print in PLA and PETG. Record printer, filament lot, nozzle, profile, and measured vs nominal on every coupon.

A. **Bearing-seat ladders.**
- 6800 (19 mm OD / 10 mm ID) and 6811 (72 mm OD / 55 mm ID).
- Bores at nominal -0.10 to +0.25 mm in 0.05 mm steps.
- Matching shaft pegs for the inner race.
- Record: press / slip / loose, push-in force (luggage scale), radial play with a dial or feeler gauge.
- Repeat after 2 h at 50 °C (warm oven or the motor running) to see creep or loosening.
- This sets the global hole-compensation value for the A1.

B. **Pin-hole ladders** for 8 mm (and 5 mm) steel dowels: ring-pin holes and output-pin holes, -0.1 to +0.2 mm. Also eccentric-bearing bore ladders.

C. **Mini cycloid clearance sweep.**
- A small 15:1 stage at 3 to 4 profile offsets (e.g. 0.00, 0.05, 0.10, 0.15 mm).
- Measure backdrive (breakaway) torque at the input, and backlash at the output with ±1 Nm reversal and a 200 mm pointer or the encoder.
- This one coupon decides whether < 1° is reachable.

D. **Heat-set insert and embedded-hex coupons.**
- M3 brass inserts in PLA/PETG at 2 to 3 hole sizes: pull-out force and strip torque.
- Plus BHL's embedded brass hex standoff (pause-and-insert) torsion test.

E. **Lobe/tooth shear coupon.** Load a single disc segment on a lever to failure. Compare orientation, walls and infill (100% vs 6 walls + 25%). This gives the torque safety factor per lobe.

F. **Heat-soak coupon.** A PLA vs PETG motor-mount ring bolted to the running motor at the rated current for 30 min. Log stator and housing temperature (thermistor or IR) and check bolt preload loss. This de-risks the 30-minute test.

## 5. What we should copy / avoid
Copy:
- BHL's 15:1 PLA cycloid, ESC1 + Recoil, CAN, brass-hex reinforcement, and multi-unit backlash/stiffness/efficiency test protocol.
- Urs' long gait-replay endurance test.
- Urs' "don't put PLA next to the motor" rule, plus optional cheap fans (2x continuous torque).
- scferro's "slightly tight plus break-in" approach.
- ToddlerBot's sysID rig and zero jigs.

Avoid:
- Low-ratio planetary (needs an expensive big motor).
- Compound/3K as a first try (2.6° backlash, 60% efficiency measured).
- High-kV motors.
- Trusting "holding torque" numbers (OpenQDD 16.36 Nm, OpenCycloid 55 Nm) as working torque.
- Printing gears without a clearance sweep.
- Skipping temperature logging.
