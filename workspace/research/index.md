# Research index

| Topic | Note | Date | Takeaway |
|---|---|---|---|
| Bambu A1 LAN control | [bambu-a1-lan-control.md](bambu-a1-lan-control.md) | 2026-12-11 | Since firmware 01.05, forge can only start prints with LAN-only + Developer Mode (no cloud/Handy, needs microSD). MQTT 8883, FTPS 990 (implicit), camera TLS :6000. Pin firmware; only cut power when cold and idle. |
| JLCPCB + KiCad pipeline | [jlcpcb-kicad-workflow.md](jlcpcb-kicad-workflow.md) | 2026-12-11 | `kicad-cli` handles ERC/DRC/export headless. Economic PCBA, 5 PCBs / 2 assembled ≈ CAD 47–55 landed (estimate). China imports are taxed above CAD $20. First board: MT6701 encoder breakout. |
| Printed actuators | [printed-actuators.md](printed-actuators.md) | 2026-12-11 | Best documented recipe is BHL's 15:1 PLA cycloid + 6512 drone motor + B-G431B-ESC1 + AS5600. Fresh units measured up to 1.31° backlash, so our <1° target is at risk. Parts ≈ CAD 260–290. |
| Berkeley Humanoid Lite | [berkeley-humanoid-lite.md](berkeley-humanoid-lite.md) | 2026-12-11 | 0.8 m, 16 kg, 22 actuators, $4.3k USD BOM (82% actuators). Isaac-trained PPO policy runs zero-shot on hardware. MIT code / CC BY-SA CAD, so we can fork it. |
| ToddlerBot | [toddlerbot.md](toddlerbot.md) | 2026-12-11 | Dynamixel-based, so the hardware isn't for us (CC BY-NC-SA). Copy the ideas: motor system-ID rig, zero-point calibration jigs, design for 35-min repairs. |
