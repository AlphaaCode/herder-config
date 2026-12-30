// node stats.mjs now [idle total]   CPU, RAM and GPU as JSON. The two numbers are the last call's counters.
// node stats.mjs top                programs by RAM
import os from "node:os";
import { execFileSync } from "node:child_process";

const run = (file, args) => { try { return execFileSync(file, args, { encoding: "utf8", timeout: 6000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] }); } catch { return ""; } };

export function parseTasklist(text) {
  const by = new Map();
  for (const line of text.split(/\r?\n/)) {
    const cells = [...line.matchAll(/"([^"]*)"/g)].map(m => m[1]);
    if (cells.length < 5) continue;
    const kb = Number(cells[4].replace(/\D/g, "")); // "1.234.567 K" or "1 234 567 K", whatever the language
    const was = by.get(cells[0]) ?? { name: cells[0], count: 0, mb: 0 };
    was.count++; was.mb += kb / 1024;
    by.set(cells[0], was);
  }
  return [...by.values()].sort((a, b) => b.mb - a.mb).slice(0, 12).map(p => ({ ...p, mb: Math.round(p.mb) }));
}

const [, , mode, idleWas, totalWas] = process.argv;
if (mode === "top") {
  let list;
  if (process.platform === "win32") list = parseTasklist(run("tasklist", ["/fo", "csv", "/nh"]));
  else {
    const by = new Map();
    for (const line of run("ps", ["-eo", "rss=,comm="]).split("\n")) {
      const m = line.trim().match(/^(\d+)\s+(.+)$/);
      if (!m) continue;
      const was = by.get(m[2]) ?? { name: m[2], count: 0, mb: 0 };
      was.count++; was.mb += m[1] / 1024; by.set(m[2], was);
    }
    list = [...by.values()].sort((a, b) => b.mb - a.mb).slice(0, 12).map(p => ({ ...p, mb: Math.round(p.mb) }));
  }
  process.stdout.write(JSON.stringify(list));
} else if (mode === "now") {
  let idle = 0, total = 0;
  for (const c of os.cpus()) { idle += c.times.idle; for (const v of Object.values(c.times)) total += v; }
  const span = total - Number(totalWas || 0), rest = idle - Number(idleWas || 0);
  const smi = run("nvidia-smi", ["--query-gpu=utilization.gpu,memory.used,memory.total,temperature.gpu", "--format=csv,noheader,nounits"]).split(/\r?\n/)[0]?.split(",").map(Number);
  const gb = n => n / 1024 ** 3;
  process.stdout.write(JSON.stringify({
    idle, total, cpu: totalWas && span > 0 ? Math.round(100 * (1 - rest / span)) : null,
    ram: { used: gb(os.totalmem() - os.freemem()), total: gb(os.totalmem()) },
    gpu: smi?.length === 4 && Number.isFinite(smi[0]) ? { use: smi[0], used: smi[1] / 1024, total: smi[2] / 1024, temp: smi[3] } : null,
  }));
}
