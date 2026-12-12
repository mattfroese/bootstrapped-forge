# Episode 0: shot list (one evening at the desk, about 3 hours)

Kit: one camera or phone on a tripod (A-cam), phone handheld for B-roll, lav mic, one key light + a practical lamp behind. OBS (or similar) for screen capture at 1440p or higher.
Film everything in **this order**: setup once, then talk, then B-roll, then screens. No other people in frame, and keep family photos and mail with addresses out of shot.

## 1. Setup (20 min)
- [ ] Desk cleared; the A1 visible over Matt's shoulder, slightly out of focus.
- [ ] Monitor out of frame or showing a neutral screen (no email/notifications). Turn on Do Not Disturb.
- [ ] Record 10 s of room tone.

## 2. A-cam talking segments (60–75 min, film sections in script order, 2–3 takes each)
| # | Script section | Framing | Notes |
|---|---|---|---|
| A1 | Cold open | tight (chest up) | Energy up, but no hype words |
| A2 | The goal | medium | Leave space on the right for the benchmark scroll overlay |
| A3 | The printer | medium | Glance/gesture back at the A1 once |
| A4 | The $100 rule | medium | Pause after "the obvious problem" for the graphic |
| A5 | The AI team | medium | Leave room for board.md overlay |
| A6 | Safety rules | tight | Slower, more serious |
| A7 | Scoreboard | medium | |
| A8 | What's next | medium | |
| A9 | Close | tight | Look straight into the lens |
- [ ] Pickup: one clean line of "Nothing gets published without me. Including this video." (useful for a Short)
- [ ] Pickup: "Zero of twenty-two." (for the scoreboard Short)

## 3. B-roll of the A1 (30 min, phone, 4K60 if possible)
- [ ] Slow push-in on the A1 (3 versions: left, centre, right)
- [ ] Macro: the nozzle, the build plate texture, the spool holder
- [ ] Hands loading a spool and feeding filament
- [ ] Printer screen: Settings → Network (shows where LAN Only / Developer Mode will go). **Don't show the access code or serial number.**
- [ ] A short print running, anything small (a calibration cube), shot as 10 s clips + a 20 min phone time-lapse
- [ ] The empty outlet where the smart plug and smoke sensor will go (if they haven't arrived)
- [ ] Wide establishing shot of the desk/workshop corner, lights on then lights off with only the printer LED

## 4. Screen captures (30 min, can be done another night)
- [ ] `config/benchmarks.yaml`: slow scroll top to bottom (for "The goal")
- [ ] `workspace/board.md`: full screen, then each agent's line (for "The AI team")
- [ ] README team table (or I'll build a clean graphic from it)
- [ ] `config/policy.md`: slow scroll, pause on "The robot" section
- [ ] `config/robot-bom.yaml`: pause on the `makeable_with: null` lines (motors, bearings, chips, compute, cameras, battery)
- [ ] A terminal running `npm run forge -- goals` (shows the AI ranking its next goal). **Check nothing in `.env` or any key is on screen.**
- [ ] Optional: a terminal running `npm run forge -- agent producer` (the AI writing this very script)

## 5. Graphics (producer will spec, Matt or editor builds)
- Title card "BOOTSTRAPPED / Episode 0 · The Plan"
- Lower-third scoreboard strip: `Benchmarks 0/22 · Self-made 0% · Spent $0`
- Budget graphic: $100/month → bank max $300; three tiers ($25 auto / $60 notify / >$60 approve)
- "~$9,150 ÷ $100/month ≈ 7.5 years"
- Self-manufacture ceiling bar: 44% makeable (structure, gearboxes, boards, plates, shafts, assembly) vs 56% bought forever (motors, bearings, chips, compute, cameras, battery)
- End card with scoreboard strip

## Thumbnail photo (5 min, at the end)
- Matt beside the A1, neutral or slightly sceptical face, A1 lit. Leave left 40% empty for text. Shoot 10 frames.
