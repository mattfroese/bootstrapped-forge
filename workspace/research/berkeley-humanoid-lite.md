# Berkeley Humanoid Lite (BHL): build summary

Researched 2026-12-11. Prices in USD unless stated. "(unverified)" means I could not confirm it from a primary source. "(guess)" means my own estimate.
Why we care: BHL is the closest open reference to our `actuator_v1`. It uses a printed PLA cycloidal gearbox, a bought drone BLDC, a bought FOC board and a magnetic encoder. All parts fit a 200 mm cube, so they fit our A1 (256 mm bed).

## Sources
- Paper: "Demonstrating Berkeley Humanoid Lite: An Open-source, Accessible, and Customizable 3D-printed Humanoid Robot", Chi, Liao, Long, Huang, Shao, Nikolic, Li, Sreenath. RSS 2025. https://arxiv.org/abs/2504.17249 (HTML: https://arxiv.org/html/2504.17249v1; RSS: https://roboticsproceedings.org/rss21/p062.html)
- Project site: https://lite.berkeley-humanoid.org
- Docs (GitBook): https://berkeley-humanoid-lite.gitbook.io/docs (page index: https://berkeley-humanoid-lite.gitbook.io/docs/llms.txt)
- Code: https://github.com/HybridRobotics/Berkeley-Humanoid-Lite
- Motor controller firmware (Recoil / BESC): https://github.com/T-K-233/Recoil-Motor-Controller-BESC
- Cycloid geometry notes by a BHL author (T-K-233): https://tk233.gitbook.io/notes/mechanical/mad-cycloidal-actuator
- Press: https://hackaday.com/2026/08/30/lower-cost-humanoid-robot-leverages-diy-actuators/ , https://www.eweek.com/news/berkeley-humanoid-lite-3d-printed-robot/

## The robot
| Item | Value | Source |
|---|---|---|
| Height | 0.8 m. Press says "about 1 m". | arXiv HTML |
| Mass | 16 kg | arXiv HTML |
| DoF | 22 actuators: 10 x "6512" in the legs, 12 x "5010" in the arms and grippers. That suggests 5-DoF legs. Each arm is 5-DoF plus a gripper. | arXiv BOM table; leg DoF count inferred (unverified) |
| Variant | An adult-scale variant uses a 7-DoF leg and a dexterous hand | arXiv HTML |
| Power | 6S 4000 mAh LiPo, about 30 min. Can also run tethered. | arXiv HTML |
| Build time | About 3 days of assembly. About 1 week of printing and 1 week of shipping. | arXiv HTML |
| Printer | Bambu Lab X1C | docs, 3D printing page |
| Material | PLA. Recommended filaments are Bambu PLA Basic and Hatchbox PLA. | docs, BOM page |
| Total BOM | $4,312 US / $3,236 CN. Paper claims "< $5,000". | arXiv Table |

Full BOM (US): mini PC $129, 4x USB-CAN $68, 2x USB hub $36, BNO085 IMU $13, battery $70, 10x 6512 actuators $1,880, 12x 5010 actuators $1,632, 2 grippers $72, aluminium extrusion $39, printed parts $200, misc structural $50, misc electronic $123.
Actuators are 82% of the BOM. Printed plastic is under 5%.

## Actuators (the part we care about)
| | 6512 (legs) | 5010 (arms) |
|---|---|---|
| Motor | MAD Components M6C12 150KV drone motor | 5010 drone motor. Docs characterise 110KV, 140KV and 310KV variants. |
| Measured Kt | 0.0919 Nm/A (measured kV 127 vs 150 on the label) | 0.1176 Nm/A for the 110KV |
| Phase R / L | 0.1886 ohm / 0.0325 mH | 0.6193 ohm / 0.085 mH (110KV) |
| Winding / poles | Delta, 14 pole pairs | Delta, 14 pole pairs |
| Gearbox | Printed PLA cycloidal | Printed PLA cycloidal |
| Ratio | 15:1. The docs' reflected-inertia calculation multiplies by 15²; the paper text I read gives no ratio. | same |
| Output bearing | 6811ZZ (55x72x9 mm). This bearing sets the actuator size. | smaller (unverified) |
| Driver | ST B-G431B-ESC1 | same |
| Encoder | AS5600 (12-bit, I2C), motor side, with a diametric magnet hot-glued to the rotor shaft | same |
| Cost | $188 US / $157 CN. Motor $129, driver $19, encoder $3, bearings $23, fasteners $5, prints $4, misc $5. | $136 US / $94 CN |
| Peak torque | Not published in the paper or docs. Secondary sources say ~20 Nm (6512) and ~12 Nm (5010) (unverified). Theory: 2.64 Nm motor max x 15 x 0.9 = 35.6 Nm, from a blog calculation, not measured. | |

Measured performance (6512 unless noted; all from arXiv HTML):
- Efficiency is about 90% across most operating points. It drops at high torque and speed "due to heat".
- Transmission stiffness is 319.49 Nm/rad, measured between 4 and 10 Nm. The authors note this is far below the 1468 Nm/rad of a CF-PA cycloid. At 15 Nm that is about 0.047 rad (2.7°) of elastic wind-up (my calculation).
- Backlash on six fresh units: max 0.0229 rad (1.31°), standard deviation 0.0042 rad (0.24°). **This is above our < 1° target.**
- Torque tracking error across six units from two printers stays within ±0.5 Nm.
- Durability: a 60 h pendulum test (0.5 kg at 0.5 m, -45° to +90°, 0.5 Hz). Peak gravity torque is only about 2.5 Nm (my calculation). Efficiency dipped and then recovered. Backlash grew slightly from wear. No failure.
- Design tricks: through-screws, plus brass hex standoffs embedded in the printed input shaft, to stop failure along layer lines. They chose cycloidal because the load spreads over many lobes and it tolerates desktop-printer resolution.
- Cycloid geometry (from the author's notes, tk233 gitbook): N = 16 ring pins with 15 lobes gives 15:1.
  - "RI-70" (M6C12) size: housing radius 36 mm, ring rollers 8 mm, eccentricity 2 mm, output holes on a 20 mm radius.
  - "RI-60" (5010) size: housing radius 29 mm, 5 mm rollers, e = 1.25 mm.
  - This is design intent, not confirmed against the release CAD (unverified).

## Electronics
- Low-level compute: an Intel N95 mini PC. The RL policy runs onboard at 25 Hz. The actuator and IMU loops run at 250 Hz.
- Bus: one CAN 2.0 bus per limb at 1 Mbps (4 buses). They connect through USB-CAN adapters. CAN IDs are 1 to 63.
- Firmware: Recoil (BESC), built with STM32CubeIDE.
  - Flashing takes four passes, toggling config flags.
  - Electrical offset calibration is done with the actuator unloaded.
  - Bring-up starts with small kP, kD and torque limits.
  - Source: https://berkeley-humanoid-lite.gitbook.io/docs/getting-started-with-hardware/flashing-the-motor-controllers.md
- IMU: they started with a BNO085 on an Arduino over USB. The docs compare it with an "IM10A" USB IMU, which has a USB interface and much lower accelerometer zero drift (±20 to 40 mg vs ±150 mg). The BNO085 has less noise. Source: https://berkeley-humanoid-lite.gitbook.io/docs/in-depth-contents/imu-comparision.md
- Wiring: 14 AWG silicone for power, 30 AWG for CAN.

## Sim-to-real pipeline
- Training: the paper says Isaac Gym, while the repo is laid out as Isaac Lab extensions. It uses PPO and treats the problem as a POMDP.
- Observations: base angular velocity, projected gravity, joint positions and velocities, velocity command, and the previous action.
- Actions: joint position targets, fed to PD control in the actuators. The policy is an MLP at 25 Hz.
- Transfer: zero-shot to hardware, with no extra state estimation. Walking uses about 30% of the actuator torque limit.
- Sim2sim check in MuJoCo before hardware. Gamepad, policy and physics run in separate threads that talk over UDP, mimicking deployment. Source: https://berkeley-humanoid-lite.gitbook.io/docs/getting-started-with-software/sim2sim-validation.md
- Teleop: SteamVR trackers with IK from Pink and Pinocchio. Arm repeatability is 3.4 mm (std). Demos include writing, box packing, a Rubik's cube and pick-and-place.
- There is also LeRobot integration (docs page "lerobot-integration").
- Domain randomization details are not in the paper text I read. Check the repo configs (unverified).

## What failed / limitations they report
- The ESC1 CAN solder pads are "very fragile". They lift off the FR4 under cable strain, so cables need strain relief.
- The encoder and CAN pads are hard to solder (use extra flux). The AS5600 board needs resistor swaps.
- Heat: efficiency falls at high torque and speed. The long-term effects of heat and wear on printed PLA were not studied (paper limitations). Walking is "imperfect" (press).
- The durability test is light duty (about 2.5 Nm peak). Nothing shows PLA surviving sustained high torque.
- Stiffness is 4.6x lower than a CF-PA cycloid. That lowers bandwidth and adds compliance the controller has to tolerate.
- The motor-side encoder means output position is only known modulo 1/15 turn after power-up. They must zero at a known pose. How they zero is not documented in what I read (unverified).

## Licence
- Code: MIT. "Other assets" (CAD, docs): CC BY-SA 4.0. Source: the GitHub README.
- CC BY-SA allows commercial use but is share-alike: derivatives of their CAD must also be CC BY-SA, with attribution.
- The paper itself is under the arXiv non-exclusive licence.

## What we should copy / avoid
Copy:
1. **The 6512 actuator recipe almost exactly as our `actuator_v1` baseline:** 15:1 single-stage PLA cycloid, M6C12-class 150KV motor, B-G431B-ESC1, magnetic encoder, 6811 output bearing.
   - It is proven on a walking humanoid, printed on a Bambu printer, and fits our bed.
   - The licence lets us fork it (share-alike).
2. Recoil firmware plus CAN at 1 Mbps, 250 Hz joint loop, 25 Hz policy. That is a known-good timing budget for a cheap PC.
3. Embedded brass hex standoffs and through-bolts across layer lines in the input shaft and carrier.
4. Their actuator test protocol:
   - Backlash on N units from more than one printer.
   - Stiffness from a torque ramp.
   - Efficiency map.
   - A long pendulum endurance test.
   - Our `actuator_rig` should reproduce it so our numbers are comparable.
5. Measure motor Kt, R and L ourselves, as they did. Label kV was 15% off.
6. Sim2sim in MuJoCo before hardware.

Avoid / watch:
1. Expect about 1.3° worst-case backlash from a straight copy. Our "< 1°" test article needs tighter lobe clearance plus break-in, a preload trick, or a spec relaxed to about 1.5°. Decide before printing.
2. "30 min at rated load" was never shown by BHL. Their endurance load was about 2.5 Nm.
   - Define "rated" (suggest 5 Nm, about 1/3 of peak (guess)).
   - Log motor and housing temperature; PLA softens near 55 to 60 °C.
3. Cost: $188 US is about CAD 260+ (guess at about 1.39 CAD/USD plus shipping). That is more than one month of budget. Buy the parts across two months, or find a cheaper motor with the same Kt.
4. Add strain relief on the ESC1 CAN pads from day one.
5. Don't rely on the 6512 "20 Nm peak" figure. It is unverified; measure it on our rig.
