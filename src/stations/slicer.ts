import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import { p, type ForgeConfig } from '../config.ts';

const run = promisify(execFile);

/**
 * Slice STL/STEP/3MF inputs into a printable .gcode.3mf using the Bambu Studio CLI and the
 * profiles exported into profiles/. Returns the output path.
 */
export async function slice(cfg: ForgeConfig, inputs: string[], outName: string): Promise<string> {
  const s = cfg.slicer;
  for (const f of [s.machine_profile, s.process_profile, s.filament_profile]) {
    if (!fs.existsSync(p(f))) throw new Error(`Missing slicer profile ${f} — export it from Bambu Studio into profiles/`);
  }
  for (const f of inputs) if (!fs.existsSync(f)) throw new Error(`Missing model ${f}`);

  const outDir = p('state', 'sliced');
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = `${outName.replace(/[^\w.-]+/g, '_')}.gcode.3mf`;

  await run(s.exe, [
    '--orient', '1',
    '--arrange', '1',
    '--load-settings', `${p(s.machine_profile)};${p(s.process_profile)}`,
    '--load-filaments', p(s.filament_profile),
    '--slice', '0',
    '--outputdir', outDir,
    '--export-3mf', outFile,
    ...inputs,
  ], { timeout: 10 * 60_000, maxBuffer: 20 * 1024 * 1024 });

  const out = path.join(outDir, outFile);
  if (!fs.existsSync(out)) throw new Error(`Slicer finished but ${out} was not written`);
  return out;
}
