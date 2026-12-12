# ToddlerBot (Stanford, 2025): build summary

Researched 2026-12-11. Prices in USD unless stated. "(unverified)" means I could not confirm it from a primary source. "(guess)" means my own estimate.
Why we care: we won't use Dynamixels. But ToddlerBot is the best open example of a cheap, printed, ML-first humanoid. Its sim2real tooling carries over to any actuator: motor sysID, zero-point jigs, MuJoCo/MJX RL, and fast repair.

## Sources
- Paper: "ToddlerBot: Open-Source ML-Compatible Humanoid Platform for Loco-Manipulation", Haochen Shi, Weizhuo Wang, Shuran Song, C. Karen Liu. arXiv 2502.00893 (v4, Oct 2025), CoRL 2025 (PMLR v305). https://arxiv.org/abs/2502.00893 , https://arxiv.org/html/2502.00893v4 , https://proceedings.mlr.press/v305/shi25a.html
- Project site: https://toddlerbot.github.io
- Code: https://github.com/hshi74/toddlerbot
- Docs: https://hshi74.github.io/toddlerbot
  - zero-point calibration: https://hshi74.github.io/toddlerbot/tools/01_zero_point_calibration.html
  - sysID: https://hshi74.github.io/toddlerbot/tools/02_sysID.html
  - printing: https://hshi74.github.io/toddlerbot/hardware/03_3d_printing.html
- MakerWorld print files: v1 at https://makerworld.com/models/1068768 , v2.0 at https://makerworld.com/models/1733983

## The robot
| Item | Value | Source |
|---|---|---|
| Height | 0.56 m | arXiv v4 |
| Mass | 3.4 kg (3,484 g measured) | arXiv v4 |
| DoF | 30 active: 7 per arm, 6 per leg (3 hip, knee via parallel linkage, 2 ankle), 2 neck, 2 waist (coupled bevel gears) | arXiv v4 |
| End effectors | Parallel-jaw gripper or compliant palm. Swapping takes about 2 min. | arXiv v4 |
| Payload | 1,484 g (about 40% of body mass) | arXiv v4 |
| Cost | < $6,000. About 90% is motors plus computer. No itemized split in the paper; the BOM is a Google Sheet linked from the site. | arXiv v4 |
| Compute | NVIDIA Jetson Orin NX 16 GB | arXiv v4 |
| Sensors | 2 fisheye cameras, IMU, 2 mics, speaker | arXiv v4 |
| Battery | 2,000 mAh LiPo (215 g), or a DIY 4S 21700 pack at 5,000 mAh (330 g). Peak 370 W. About 50 W motor draw when walking. | arXiv v4 |
| Printer / material | Docs recommend Bambu printers "for tolerances". The v1 MakerWorld profile is 0.2 mm layers, 6 walls, 25% infill on strength parts. Filament not stated (PLA (guess)). | docs, MakerWorld |

## Actuators: Dynamixel
| Model | Stall torque @12 V | Used for |
|---|---|---|
| XC330-T288 | 1.0 Nm | neck, waist, hip yaw, gripper |
| XC430-T240BB | 1.9 Nm | shoulder pitch, ankle roll |
| XM430-W210 | 3.0 Nm | knee, ankle pitch |
| 2XL430-W250 (dual) | 1.5 Nm | shoulder roll/yaw, elbow, wrist |
| 2XC430-W250 (dual) | 1.8 Nm | hip roll/pitch |

- Bus: TTL at 2 Mbaud, with full-state feedback from all motors at 50 Hz. A custom 8-channel PCB splits the bus ("PCB 8ch" docs page).
- Encoder: 4096 counts/rev. Backlash about 0.25°. That is the precision our printed gearbox competes with.
- Estimated required joint torques: knee 2.35 Nm, ankle pitch 2.66 Nm, hip pitch 1.77 Nm (at 3.4 kg).
- Measured gearbox behaviour: passive/active torque ratio about 3, i.e. about 58% efficiency. That is far below the ~90% BHL reports for its printed cycloid.

## Sim2real pipeline (MuJoCo / MJX)
- **Motor sysID:**
  - Rig: one motor swings a printed arm loaded with 21700 cells, over ±90°.
  - Excitation: a chirp signal.
  - Fit: 9 parameters per motor model, jointly optimised with Optuna (PostgreSQL dashboard).
  - Example XC330 values: damping 0.0036 Nms/rad, armature 0.0040 kg·m², friction loss 0.036 Nm.
  - Result: 1.3° mean tracking error after fitting. The Dynamixel kp converts to sim kp by a factor of about 150.
  - Also a test bed with active braking up to 5 Nm and 3e-4 Nm torque precision.
- **RL walking:**
  - PPO in MJX + Brax: 3e8 steps, 1,024 envs, episode length 1,000, lr 1e-4, gamma 0.97, MLP (512, 256, 128).
  - Runs on the Jetson CPU at 50 Hz. Omnidirectional walking up to 0.25 m/s; turning up to 1 rad/s.
  - Sim vs real tracking: position error 0.082 vs 0.133 m; linear velocity 0.016 vs 0.032 m/s.
- Keyframe-animation tool plus Onshape-to-robot export. Behaviours include push-ups, pull-ups, crawling and cartwheels; the cartwheel success rate is low.

## Zero-point calibration (very reusable)
- Colour-coded 3D-printed jigs (arm, neck, hip, ankle) click into the joints and lock them at a reference pose (arms parallel to the body).
- The knee uses its own hard stop as the reference. The gripper's zero is the open position.
- `calibrate_zero.py` records offsets to `config_motors.json`. `add_configs.py` copies them into the robot config.
- Optional fine-tune: a "calibrate" policy balances with IMU torso-pitch PID. You hit Ctrl+C when it looks upright, and it saves the zero. Hold the robot, because the motors drop.
- About 1 minute once practised (paper).

## Teleop / data collection
- The leader is a second ToddlerBot upper body, with force-sensitive resistors in the grippers. It is driven from a Steam Deck or ROG Ally.
- Throughput: 60 demos in about 20 min.
- The lower body balances with a two-layer PD (CoM plus torso pitch).
- The website adds Meta Quest 2 VR teleop for 2.0.
- Diffusion policy:
  - Inputs: 96x96 RGB with a ResNet backbone, data at 10 Hz.
  - Training: 60 demos per task. Inference uses 3 DDPM steps on the device, about 100 ms.
  - Success: bimanual 90%, full-body 75% (20 trials each).

## Reproducibility
- A CS student with no hardware experience built a second unit in 3 days, including printing.
- Five community replications were reported within a week.
- Policies transfer between units (manipulation 90%, walking works).

## What failed / limitations
- Thermal: about 19 min of walking before motor overheating degrades stability (site). The actuation model ignores motor temperature (paper).
- Breakage: survived up to 7 falls before a part broke. Repair took 21 min of printing plus 14 min of assembly and recalibration. Printed parts break on impact.
- Dynamixel limits on speed, torque and comms bandwidth cap dynamic behaviour (paper limitations).
- 2.0 (2025-08-25) added a thrust bearing in the arm and "various improvements". A 1.0-to-2.0 migration guide is in the GitHub CHANGELOG (details unverified).

## Licence
- Code and docs: MIT.
- Hardware (Onshape CAD, STLs): **CC BY-NC-SA 4.0, non-commercial**. Source: the GitHub README.
- We can study and copy ideas freely, and reuse the code. Do not ship derivatives of their CAD in anything commercial. Ideas like calibration jigs are not covered by copyright; re-model rather than copy if it matters.

## What we should copy / avoid
Copy (actuator-agnostic):
1. **Per-actuator sysID rig plus a fitted actuator model in MuJoCo** (damping, armature, friction loss, kp mapping). Our `actuator_rig` should log chirp responses in a format we can fit the same way. This is the biggest sim2real lever for a printed gearbox, which has more friction and backlash than a Dynamixel.
2. **Printed zero-point jigs** for every joint. They also solve BHL's motor-side-encoder homing problem: our 15:1 actuator only knows position modulo 1/15 turn at boot.
3. Design for repair. Track repair time as a metric; under 40 min is their bar. Print spare "fuse" parts so the cheap part breaks first.
4. MJX + Brax PPO on a single GPU, a 50 Hz policy on a CPU, and the Onshape-to-MJCF export.
5. A leader-arm teleop loop for cheap data collection, later.
6. Their print profile as a starting point: 0.2 mm layers, 6 walls, 25% infill on structural parts.

Avoid / note:
1. Dynamixels: about 90% of a $6k budget, and we can't print or make them. The whole point of our project is a printed gearbox. Use ToddlerBot's numbers only as targets: about 0.25° backlash, 1 to 3 Nm stall at 3.4 kg scale.
2. Thermal blindness. Put a temperature sensor on every actuator and feed it into the model or a watchdog. Their 19-minute overheat is exactly our "30 min at rated load" risk.
3. NC licence on the hardware: don't fork their CAD into our printed-parts library.
4. Scale: ToddlerBot is 3.4 kg with joints under 3 Nm. Our 15 Nm actuator targets a robot roughly 3x heavier (BHL class, 16 kg). Their structure won't scale directly.
