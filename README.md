# Bootstrapped

**An AI building a walking humanoid robot that can do real-world tasks and build itself — starting from one Bambu A1, paid for by the channel that films it.**

Live status page: https://mattfroese.github.io/bootstrapped/ (rebuilt every 15 min by the loop, pushed to the public `mattfroese/bootstrapped` repo only when content changes; `npm run forge -- site deploy` to push now).

`forge` is the loop that runs it: a design agent (Claude Code, headless) proposes parts,
prints, purchases and episode scripts; the orchestrator checks every proposal against the
policy, budget and safety limits before anything touches a machine or a card; a separate
watchdog holds hard limits and a dead-man switch on printer power.

## The goal, measured
- **Benchmark coverage** (`config/benchmarks.yaml`): real tasks — stand, walk, climb a step, open a door, load a dishwasher, fold laundry, clear the printer plate, swap its own battery, assemble an actuator, build robot #2.
- **Closure** (`config/robot-bom.yaml`): share of the robot's own parts list the forge can make. Motors, bearings, chips, compute and batteries stay bought forever.
- **Capability graph** (`config/capabilities.yaml`): the build order. Each loop turn ranks the frontier by benchmarks + closure + what it unlocks + expected revenue, divided by cost and risk (`npm run forge -- goals`).

Robot architecture: LLM brain (Claude via API: understands speech, plans, calls skills) → learned skill policies (trained on teleop demos) → whole-body controller → actuator firmware limits the brain can't change.

## The loop
```
observe (printer, jobs, orders, money, events)
 → rank next capabilities
 → agent designs in workspace/ (build123d CAD, KiCad, firmware) and writes proposals to workspace/inbox/
 → orchestrator validates: policy screen, budget tiers, queue limits → slice → print / order / ask Matt
 → results, camera frames, measurements → lessons + process library
 → capability verified (by Matt) → episode brief → script → Matt narrates → publish (Matt approves)
```

## The team (one agent turn at a time, most overdue first)
| Agent | Does | May propose | Every |
|---|---|---|---|
| engineer | CAD, PCBs, firmware, test plans | print jobs, needs, verify requests | 2 h |
| quartermaster | needs → cheapest Canadian order, budget bank | purchases | 6 h |
| producer | the channel: episodes, Shorts, launch kit, sponsor pitch | publish requests | 12 h |
| researcher | open humanoids, actuators, papers → `research/` notes | lessons, questions | 24 h |

Each agent's inbox folder decides who filed a proposal, and the orchestrator rejects types outside its role (only the quartermaster can buy, nobody can publish). They hand off through `workspace/board.md`. Run one by hand with `npm run forge -- agent producer`.

## Safety and money rules
- `config/policy.md` and `config/watchdog.yaml` are human-only and hash-pinned; any change halts the factory until re-pinned.
- Watchdog (`npm run watchdog`): temperature/power/stale-telemetry limits, POST `/alarm` endpoint for smoke sensors, and a Shelly plug dead-man timer: if the watchdog dies, power drops within 5 min.
- Purchases: **$100 CAD/month**, unspent rolls over to a $300 bank. Totals include shipping + 13% HST. ≤ $25 `auto`, ≤ $60 `notify` (goes through unless you `deny` within 12 h), above that `approve`; policy hits are `never`. Canadian vendors first. You still click buy and run `forge placed <id>`; pay with a separate prepaid card (e.g. KOHO) loaded with the month's budget, never a main card.
- Income lands in the ledger; `topup_share` of it is what tops up the factory card, so spending only grows with income.

## Setup
1. Node 22.13+, then `npm install`.
2. A1: printer screen → Settings → Network → **LAN Only** + **Developer Mode**. Note the IP, access code and serial.
3. `copy .env.example .env` and fill it in. Shelly Plus/Gen3 plug under the A1; smoke sensor near it.
4. In Bambu Studio export the A1 machine, process and filament presets to `profiles/` (names in `config/forge.yaml`).
5. Install the Claude Code CLI (`claude` on PATH, or set `agent.command` to its full path), Python 3.12 + `pip install build123d`, and ffmpeg.
6. Read `config/policy.md` and `config/watchdog.yaml`, then `npm run forge -- pin` and paste the line into `.env`.
7. `npm run watchdog` in one terminal, `npm run forge -- run` in another. `npm run forge` lists all commands.

## Day to day
`plate-clear` after you empty the bed · `verify <capability>` when a test article passes (creates the episode brief) · `approve` / `deny` / `placed` for orders · `income 42.10 youtube` · `digest` · `halt` / `resume`.
