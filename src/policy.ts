// A coarse keyword screen applied to every agent proposal before it reaches a machine or a
// card. It is a tripwire, not the policy itself: config/policy.md is what the agent is told,
// and the human approval tiers are the real backstop.
const BLOCKED = [
  // Kept specific on purpose: "heat gun", "glue gun" and "RF receiver" are legitimate tooling.
  'firearm', 'handgun', 'pistol', 'rifle', 'shotgun', 'lower receiver', 'suppressor', 'silencer',
  'auto sear', 'autosear', 'bump stock', 'ammunition', 'ammo', 'explosive', 'detonator', 'grenade',
  'rocket launcher', 'grenade launcher', 'taser', 'stun gun', 'skimmer', 'lock pick', 'pressure vessel',
];

export function screenText(text: string): string | null {
  const t = ` ${text.toLowerCase()} `;
  for (const word of BLOCKED) {
    if (new RegExp(`[^a-z]${word.replace(/ /g, '\\s+')}s?[^a-z]`).test(t)) return word;
  }
  return null;
}
