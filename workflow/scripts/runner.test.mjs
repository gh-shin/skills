import { strictEqual, match } from "node:assert"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { test } from "node:test"

const runner = fileURLToPath(new URL("runner.mjs", import.meta.url))
const harness = fileURLToPath(new URL("fixtures/check.mjs", import.meta.url))

function project(t, options = {}) {
  const cwd = mkdtempSync(join(tmpdir(), "workflow-run-"))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const write = (name, value) => writeFileSync(join(cwd, name), value)
  const read = name => readFileSync(join(cwd, name), "utf8")
  const plan = {
    goal: "Preserve key mappings and links", harness: "check.mjs", dataset: "input.json",
    sources: ["contract.txt"], protectedFiles: ["exclusions.txt"], targets: ["output.json", "later.txt"],
    controls: [{ id: "normal", expected: "PASS" }, { id: "duplicate", expected: "FAIL" }],
    items: ["keys", "final"].map(id => ({
      id, scope: ["a", "b"], counterMetric: "unique",
      targets: id === "keys" ? ["output.json"] : undefined,
      features: ["accuracy", "unique", "complexity", "simplicity"].map(feature => ({
        id: feature, criterion: feature, total: 1, threshold: 100
      }))
    }))
  }
  options.prepare?.(plan)
  write("plan.json", JSON.stringify(plan))
  write("contract.txt", "Preserve both keys without aliases")
  write("exclusions.txt", "none")
  write("check.mjs", readFileSync(harness))
  write("input.json", '["a","b"]')
  function cli(code, ...args) {
    const proc = spawnSync(process.execPath, [runner, ...args], { cwd, encoding: "utf8" })
    strictEqual(proc.status, code, proc.stdout + proc.stderr)
    return JSON.parse(proc.stdout)
  }
  const g0 = cli(options.expected ?? 0, "preflight", "plan.json", "g0")
  write("output.json", '["a","b"]')
  const run = (code, stage = "final", dir = "g2") =>
    cli(code, "run", "plan.json", stage, dir, "g0", g0.digest)
  const verify = (code, digest, dir = "g2") =>
    cli(code, "verify", "plan.json", "final", dir, "g0", g0.digest, digest)
  write("later.txt", "linked")
  return { write, read, cli, g0, run, verify, remove: file => rmSync(join(cwd, file)) }
}

test("G0 before target exists, G1, G2 and offline verification", t => {
  const p = project(t)
  p.remove("later.txt")
  p.run(0, "keys", "g1")
  p.run(2)
  p.write("later.txt", "linked")
  const receipt = p.run(0)
  const report = p.verify(0, receipt.digest)
  strictEqual(report.status, "PASS")
  strictEqual(report.checks.length, 8)
  strictEqual(report.controls.length, 2)
  match(p.read("g2/stderr.log"), /ran final/)
  p.verify(2, receipt.digest, "g1")
  p.verify(2, p.g0.digest)
  p.run(2)
})

for (const file of ["contract.txt", "input.json", "check.mjs", "exclusions.txt", "plan.json"]) {
  test("changed baseline blocks execution: " + file, t => {
    const p = project(t)
    p.write(file, p.read(file) + " ")
    p.run(2)
  })
}

for (const file of ["output.json", "later.txt", "g0/raw/check.json", "g2/manifest.json", "g2/stdout.json", "g2/stderr.log", "g2/raw/check.json"]) {
  test("stale evidence rejected: " + file, t => {
    const p = project(t)
    const receipt = p.run(0)
    p.write(file, p.read(file) + " ")
    p.verify(2, receipt.digest)
  })
}

test("nonzero harness exit retains logs but cannot pass", t => {
  const p = project(t)
  p.write("output.json", "broken")
  p.run(2)
  match(p.read("g2/stderr.log"), /SyntaxError/)
})

for (const row of ['["a"]', '["a","c"]', '["b","b"]']) {
  test("scope drift: " + row, t => {
    const p = project(t)
    p.write("output.json", row)
    p.run(2)
  })
}

test("real mismatch with complete scope fails rather than disappearing", t => {
  const p = project(t)
  p.write("output.json", '["b","a"]')
  strictEqual(p.run(1).status, "FAIL")
})

test("a missing counter-metric cannot enter G0", t => {
  const p = project(t, { prepare: plan => delete plan.items[0].counterMetric, expected: 2 })
  match(p.g0.error, /counter-metric/)
})

test("a missed defect blocks the next run", t => {
  const p = project(t, { prepare: plan => plan.controls[1].id = "other", expected: 1 })
  match(p.run(2).error, /G0 did not pass/)
})

test("missing and empty raw evidence cannot be replayed", t => {
  const p = project(t)
  const receipt = p.run(0)
  p.write("g2/raw/check.json", "")
  match(p.verify(2, receipt.digest).error, /empty evidence/)
  p.remove("g2/raw/check.json")
  match(p.verify(2, receipt.digest).error, /ENOENT/)
})
