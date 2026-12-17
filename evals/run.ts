import { runAll } from "./scenarios";

async function main() {
const { results, byMetric } = await runAll();
const failed = results.filter((r) => !r.ok);
const ids = [...new Set(results.map((r) => r.scenario))];
for (const id of ids) {
  const rows = results.filter((r) => r.scenario === id);
  const bad = rows.filter((r) => !r.ok);
  console.log(`${bad.length ? "FAIL" : " ok "}  ${id}. ${rows[0].title}  (${rows.length - bad.length}/${rows.length})`);
  for (const b of bad) console.log(`        x [${b.metric}] ${b.name}`);
}
console.log("\nBy metric");
for (const m of byMetric) console.log(`  ${m.metric.padEnd(14)} ${m.passed}/${m.total}`);
console.log(`\n${results.length - failed.length}/${results.length} checks passed, language model: none (deterministic)`);
process.exit(failed.length ? 1 : 0);
}
main();
