# Monthly ledger episode: format

Recurring video, filmed in the first week of each month. 6–10 min. Title pattern:
**"Month N: $[spent] spent, [score change]. [one true headline]"**
e.g. "Month 1: $87 spent, 0 → 1 capability. The printer runs itself now" (only if true).

Data sources: `context.json → money`, `orders`, `recent_events`, `scores`, `capabilities[].status`, `jobs`. Run `npm run forge -- digest` the morning you film. Every figure on screen must trace to one of those.

---

## Segment structure

### 1. Scoreboard (30 s)
[SCREEN] Last month vs this month:
| | Last month | This month |
|---|---|---|
| Benchmarks passed | _/22 | _/22 |
| Self-manufacture (closure, by cost) | _% | _% (ceiling 44%) |
| Capabilities verified | _ | _ |
| Print jobs (ok / failed) | _ / _ | _ / _ |

One line from Matt: what moved, or honestly, that nothing did and why.

### 2. Money in (1 min)
| Source | Amount (CAD) |
|---|---|
| YouTube AdSense | |
| Sponsors (cash) | |
| Sponsors (in kind, est.) | |
| MakerWorld / other | |
| **Total in** | |
| Top-up to factory card (topup share) | |

### 3. Money out (2–3 min, the heart of it)
Every order, incl. tax + shipping:
| Date | Vendor | What | Why (need → goal) | Total | Tier (auto/notify/approve) |
|---|---|---|---|---|---|

- Unbox or show each item briefly. If something was a bad buy, say so and why.
- Any orders Matt **denied**, and why. This is good content and shows the human check works.
- Budget bank: started at $__, +$100, −$__ spent = $__ (cap $300).

### 4. What the factory made (1–2 min)
- Time-lapse montage of the month's prints (from forge camera frames)
- Failure of the month: what broke, the lesson it filed (`lessons.md`), the fix
- Parts made in-house vs bought: one sentence

### 5. What the AI wanted vs what happened (1 min)
- Top ranked goal at the start of the month (`next_goals[0]`) vs where it ended
- One board line from each agent, read out or on screen
- Anything the AI asked Matt (`question` proposals) and his answers

### 6. Next month (30 s)
- Next goal + its test article, in plain words
- Planned purchases (open needs) with rough cost
- Close: "See you next month. Spent $__, banked $__."

---

## Fill-in checklist (producer prepares, Matt confirms)
- [ ] Figures pulled from context/digest on __ (date)
- [ ] Every order has a receipt or order screenshot (blur card numbers and home address)
- [ ] Sponsor money disclosed, and any sponsored segment flagged as paid promotion
- [ ] Failure of the month chosen (not hidden)
- [ ] Title backed by footage
