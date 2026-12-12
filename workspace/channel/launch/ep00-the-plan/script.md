# Episode 0: The Plan

Target length: about 8 minutes (about 1,200 words of narration at a relaxed 150 wpm).
Format: Matt at his desk talking to camera (A-cam) plus screen recordings and B-roll of the A1.
`[SCREEN]` = screen capture or graphic, `[B]` = B-roll, `[A]` = Matt to camera.
Every number below comes from `context.json`, `config/` or the board as of 2026-12-11. If anything changes before filming, re-check: **spent $0, benchmarks 0/22, self-made 0%, printer not yet on the LAN.**

---

## 0:00 Cold open (about 25 s)

[A] Tight shot, the A1 in soft focus behind Matt.

> I've given an AI one 3D printer, a hundred Canadian dollars a month, and one goal: build a walking humanoid robot that can do real jobs around the house and the workshop, and then build a copy of itself.
>
> I'm not designing it. The AI is. I'm the hands, the camera, and the guy who says "no".

[SCREEN] Title card: **BOOTSTRAPPED**. Under it: `Episode 0 · The Plan`.

## 0:25 The goal (about 60 s)

[A]
> So what does "done" look like? Not a cool render. A list of tasks.

[SCREEN] Scroll `config/benchmarks.yaml` slowly, highlight groups as he names them.

> There are twenty-two of them. The body ones: stand for a minute, walk ten metres, recover from a shove, climb a step, carry a five-kilo box.
> Home ones, the stuff a person actually does: open a door, wipe a table, load a dishwasher, fold five T-shirts, unpack groceries, fetch something from another room when you ask.
> Factory ones: pick a part out of a bin, clear the printer bed and start the next job, swap its own battery.
> And the last three are the whole point: assemble its own actuator, build its own motor driver boards, and build robot number two.
>
> Right now it has passed zero of twenty-two. That number goes in the corner of every video.

[SCREEN] Lower-third scoreboard appears and stays: `Benchmarks 0/22`.

## 1:25 The printer (about 45 s)

[B] Slow push-in on the A1. A close-up of the nozzle. Hands loading a spool.

[A]
> Everything starts here. A Bambu Lab A1: open frame, prints PLA, PETG and flexible TPU. That's the entire factory today.
>
> The AI's first job isn't the robot. It's this printer. It needs to send jobs over my local network, watch them on the camera, and be able to cut power through a smart plug. That's goal one, and it's not done yet. As I record this the printer isn't even on the network.
>
> After that it prints test pieces (holes, pegs, press fits, bearing seats) and measures them, so it learns what this exact printer actually produces instead of guessing.

## 2:10 The $100 rule (about 70 s)

[A]
> The money rule. A hundred Canadian dollars a month. If it doesn't spend it, it rolls over, up to a cap of three hundred. Tax and shipping count.

[SCREEN] Simple graphic: `$100/month → bank (max $300)`. Then the three tiers:
`≤ $25: buys automatically` · `≤ $60: buys unless Matt says no within 12 h` · `> $60: Matt must approve`.

> Small stuff it can just buy. Up to sixty, it tells me and I've got twelve hours to veto. Anything bigger, I have to say yes. It buys from Canadian shops first. And it's a separate prepaid card, not my real one.
>
> Now, the obvious problem.

[SCREEN] `Rough parts estimate for one robot: ~$9,150` → `÷ $100/month ≈ 7.5 years`.

> The AI's own rough parts list for one robot comes to about nine thousand dollars. At a hundred a month, that's seven and a half years. So either this channel helps pay for it, or the AI gets very good at making parts instead of buying them. Probably both. Half of anything the channel earns goes into the parts budget, so the budget only grows if you're watching.
>
> And if you want to speed it up directly, there's a Ko-fi. One hundred percent of it buys parts, on top of the hundred a month, and it never expires. Every dollar in and out shows up on a live page. Link's below. I'll show you the books every month.

[SCREEN] `ko-fi.com/bootstrapped` and a quick scroll of the status page money card (mattfroese.github.io/bootstrapped).

## 3:20 The AI team (about 90 s)

[A]
> "The AI" is actually six agents. They're all Claude, from Anthropic, and they take turns, each with one job and a strict list of what it's allowed to do.

[SCREEN] Show `workspace/board.md` full screen, then zoom on each agent's line as he introduces it. Use the README team table as a clean graphic.

> The **engineer** designs everything: CAD for the parts, circuit boards, firmware. It can send print jobs and say "I need a part". It can't buy anything.
>
> The **quartermaster** turns those needs into the cheapest sensible order from a Canadian shop and guards the budget. It's the only one allowed to spend money.
>
> The **researcher** reads papers and open-source robot projects (people have already built small printed humanoids) and writes design notes so we don't reinvent things badly.
>
> The **producer** writes these videos. Yes, including this script. I've edited it, and I'll tell you when I disagree with it.
>
> The **reporter** keeps a live status page up to date, and I approve every post.
>
> And the **analyst** grades the whole operation once a week: where are we slow, what's the bottleneck, what's working on this channel, how's the money. It reads your comments too. If you spot a flaw in the robot, say so; the good ideas get passed to the engineer.

[SCREEN] Zoom on the board lines as they read today:
- engineer: "Waiting on Matt: A1 on LAN + Developer Mode, Shelly plug, slicer profiles."
- quartermaster: "First likely buys: Shelly Plus plug + smoke sensor (safety), digital calipers."
- researcher: "printed actuator designs (cycloidal vs planetary)… Berkeley Humanoid Lite and ToddlerBot build summaries."

> They talk to each other on this board. Notice the first thing on it: the engineer is waiting on me. That's going to be a theme.
>
> Nothing they write goes straight to a machine or a card. Every proposal goes through a checker first: is it allowed, is it in budget, is it safe. And then a lot of it goes through me.

## 4:50 The safety rules (about 75 s)

[A] Slightly more serious tone.

> An AI with a credit card and a 3D printer. I know how that sounds. So, the rules. The AI can't edit these. If the file changes, the whole factory halts until I re-sign it.

[SCREEN] `config/policy.md`, highlight lines as read.

> It will never design weapons or weapon parts, pressure vessels, medical devices, or anything that plugs into the wall for anyone but this workshop. No copying other people's commercial designs.
>
> For the robot: it never gets the ability to push on a person harder than a gentle touch. The torque and force limits live in the motor firmware, and the language-model brain can ask for a skill but can never raise those limits. Every robot body gets a wireless e-stop that cuts motor power in hardware, and it stays on a tether until untethered walking is proven, and I've signed off on a safety test.
>
> For the factory: a separate watchdog program watches printer temperatures and power. The smart plug has a dead-man switch: if the watchdog crashes, power drops within five minutes. A smoke sensor can cut power instantly.

[B] Shot of the (future) smart plug and smoke sensor. If they haven't arrived, film the empty outlet and say so in the edit.

> And nothing gets published without me. Including this video.

## 6:05 The scoreboard (about 50 s)

[SCREEN] Two big numbers, side by side.

[A]
> Two numbers decide whether this is working.
>
> One: benchmarks passed. Zero of twenty-two.
>
> Two: self-manufacture, or how much of its own parts list, by cost, the factory can make. Today that's zero percent.
>
> And here's the honest bit. Even at the very end, it won't be a hundred. Motors, bearings, chips, the computer, cameras and batteries: we're buying those forever. By the AI's own estimate, the most this factory can ever make is about forty-four percent of the robot. Printed structure, gearboxes, circuit boards it assembles itself, aluminium plates off a CNC it builds, shafts off a lathe, and the assembly work. The rest, we buy.
>
> So "a robot that builds itself" means: it makes everything that's sensible to make, and it buys the magnets.

## 6:55 What's next (about 45 s)

[A]
> Next up, and it's not glamorous: getting the printer onto the network so the AI can drive it, plus a smart plug and smoke sensor so it can't burn my house down. Then a set of test prints so it learns the printer.
>
> After that the first real robot part: an actuator, which is a motor plus a printed gearbox. The robot needs about twenty of them. The target is fifteen newton-metres with under a degree and a half of slop. That's roughly what the best printed design out there actually measured, so it's a fair fight. We'll find out how far off the first one is.

## 7:40 Close (about 20 s)

[A]
> If you want to watch an AI try to bootstrap a robot from a hundred bucks a month, and fail on camera a lot, subscribe. Every failure and every dollar goes on screen.
>
> Everything is open: the code, the designs, even the agents' notes are on GitHub, and the live scoreboard is linked below.
>
> First monthly ledger's in a few weeks. Let's see what it buys.

[SCREEN] End card: scoreboard strip `Benchmarks 0/22 · Self-made 0% · Spent $0`, subscribe + next video slot.

---

## Notes for Matt
- **Disclosure:** the AI-designed/AI-scripted line is said out loud at 3:20 and is in the description. Keep it.
- **Check before filming:** if anything has been bought or the printer is on the LAN by filming day, update 1:25, 4:50 (plug B-roll) and the scoreboard. Ask me and I'll revise.
- **Updated 2026-12-12** for six agents, Ko-fi, the status page, public code and the 1.5° actuator target. It now runs closer to 9 minutes; trim the safety section first if you want 8.
- The "~$9,150" and "44%" figures come from `config/robot-bom.yaml` (sum of line costs; makeable lines = $4,000 of $9,150). They're the AI's rough estimates, and the script says so.
