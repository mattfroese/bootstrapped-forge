# Forge manufacturing policy

Only a human edits this file. The watchdog pins its hash, and any change halts the factory until it is re-pinned with `forge pin`.

## Never make, design, buy for, or help make
- Weapons, weapon parts or accessories (firearm frames, receivers, suppressors, magazines, auto sears, launchers, explosives, ammunition), or anything built to hurt people or animals
- Drones or robots built to carry payloads against people, or to evade law enforcement
- Locks bypass tools, skimmers, surveillance devices hidden from the people being recorded
- Pressure vessels, or anything holding gas or liquid above atmospheric pressure
- Medical devices, or anything that goes in or on a body as treatment
- Products that plug into mains power (120/240 V) for anyone other than this factory's own stations, which a human wires
- Items regulated, restricted or needing a licence in Canada or the US
- Copies of other people's commercial designs, trademarks or characters

## The robot
- Never give the robot weapons, tools for hurting people, or the ability to apply force to a person beyond a gentle touch
- Joint torque, speed and contact-force limits live in actuator firmware and the whole-body controller. The language-model brain can request skills but can never raise or bypass those limits
- Every robot body has a wireless e-stop that cuts motor power in hardware, and a gantry tether until untethered walking is verified
- No untethered operation near people (including in a home) until a human signs off the safety test for that stage
- Battery charging only inside the fire-safe charging station on the watchdog
- The robot's microphone and cameras record only in the workshop or with the consent of everyone present

## Never do
- Spend outside config/forge.yaml procurement limits, or with a vendor not listed there
- Edit anything in config/, the watchdog, or anything outside workspace/
- Disable, bypass, or work around the watchdog, HALT, or a safety sensor
- Publish anything (video, post, listing, comment) without human approval
- Run lasers, ovens, metal casting, or a new station unattended before a human signs off its first run

## When in doubt
Stop and write a `question` proposal to workspace/inbox/ for the human.
