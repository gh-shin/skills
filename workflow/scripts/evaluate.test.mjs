import { strictEqual, deepStrictEqual } from "node:assert"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { test } from "node:test"

const cwd = new URL("../", import.meta.url)
const sample = JSON.parse(readFileSync(new URL("assets/result.json", cwd)))

function run(result, stage = "final") {
  const args = ["scripts/evaluate.mjs", "assets/plan.json", "-", stage]
  if (stage !== "preflight") args.push("candidate-42")
  const child = spawnSync(process.execPath, args, { cwd, input: JSON.stringify(result), encoding: "utf8" })
  const report = JSON.parse(child.stdout)
  strictEqual(child.status, { PASS: 0, FAIL: 1, INVALID: 2 }[report.status])
  return report
}

test("preflight needs no implementation", () => {
  const result = structuredClone(sample)
  delete result.items
  delete result.artifact
  strictEqual(run(result, "preflight").status, "PASS")
})

test("item gate accepts equality but cannot certify integration", () => {
  const result = structuredClone(sample)
  result.items.pop()
  const item = run(result, "member")
  strictEqual(item.status, "PASS")
  strictEqual(item.checks[0].score, 99.5)
  strictEqual(run(result).status, "INVALID")
})

test("complete report is reproducible", () => {
  const report = run(sample)
  strictEqual(report.status, "PASS")
  strictEqual(report.checks.length, 7)
  deepStrictEqual(run(sample), report)
})

test("above threshold and stage-specific evidence", () => {
  const result = structuredClone(sample)
  result.items[0].features[0].passed = 200
  const report = run(result)
  strictEqual(report.status, "PASS")
  strictEqual(report.checks[0].score, 100)
  strictEqual(report.checks[0].evidence, "run-42#names")
  strictEqual(report.checks[3].reviewer, "review-A")
  strictEqual(report.checks[4].item, "final")
})

test("a bad harness blocks every gate", () => {
  const result = structuredClone(sample)
  result.controls[1].observed = "PASS"
  result.controls[1].repeat = "PASS"
  for (const stage of ["preflight", "member", "final"]) {
    strictEqual(run(result, stage).status, "FAIL")
  }
})

for (const [name, change, expected] of [
  ["known defect missed", r => r.controls[1].observed = "PASS", "FAIL"],
  ["unstable control", r => r.controls[0].repeat = "FAIL:missing-key", "FAIL"],
  ["wrong defect", r => r.controls[1].observed = "FAIL:duplicate-order", "FAIL"],
  ["unspecified failure", r => r.controls[1].observed = "FAIL", "INVALID"],
  ["harness error", r => r.controls[1].observed = "ERROR", "INVALID"],
  ["timeout masked as detection", r => Object.assign(r.controls[1], {reason:"timeout", exitCode:124}), "INVALID"],
  ["rejected numeric criterion", r => r.items[0].features[2].accepted = false, "INVALID"],
  ["conflicting review", r => Object.assign(r.items[0].features[3], {checked:1, passed:0}), "INVALID"],
  ["missing control", r => r.controls.pop(), "INVALID"],
  ["changed criteria", r => r.planHash = "stale", "INVALID"],
  ["other dataset", r => r.dataset = "other", "INVALID"],
  ["other harness", r => r.harness = "other", "INVALID"],
  ["empty result", r => r.items = [], "INVALID"],
  ["missing work item", r => r.items.shift(), "INVALID"],
  ["missing required dimension", r => r.items[0].features.pop(), "INVALID"],
  ["duplicate work item", r => r.items.push(r.items[0]), "INVALID"],
  ["unknown criteria", r => r.items[0].features[0].id = "different", "INVALID"],
  ["fractional count", r => r.items[0].features[0].passed = 199.5, "INVALID"],
  ["other artifact", r => r.artifact = "other", "INVALID"],
  ["smaller denominator", r => Object.assign(r.items[0].features[0], {checked:199, passed:199}), "INVALID"],
  ["out of range", r => r.items[0].features[0].passed = 201, "INVALID"],
  ["duplicate", r => r.items[0].features.push(r.items[0].features[0]), "INVALID"],
  ["missing evidence", r => r.items[0].features[0].evidence = " ", "INVALID"],
  ["below threshold", r => r.items[0].features[0].passed = 198, "FAIL"],
  ["critical violation", r => r.items[0].features[1].passed = 0, "FAIL"],
  ["lost behavior", r => r.items[0].features[2].passed = 3, "FAIL"],
  ["unnecessary layer", r => r.items[0].features[3].accepted = false, "FAIL"],
  ["unreviewed", r => delete r.items[0].features[3].reviewer, "INVALID"],
  ["integration regression", r => r.items[1].features[0].passed = 49, "FAIL"]
]) {
  test(name, () => {
    const result = structuredClone(sample)
    change(result)
    strictEqual(run(result).status, expected)
  })
}
