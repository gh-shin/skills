// Isolated CLI test fixture. The same check observes both controls and the target.
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

const { WF_STAGE, WF_RAW, WF_ARTIFACT, WF_PLAN_HASH } = process.env
const plan = JSON.parse(readFileSync("plan.json"))
const expected = JSON.parse(readFileSync(plan.dataset))
const unique = keys => new Set(keys).size === keys.length
const controls = [expected, [...expected, expected[0]]]
const verdict = keys => unique(keys) ? "PASS" : "FAIL:duplicate"
const evidence = "check.json"
const result = {
  planHash: WF_PLAN_HASH, dataset: plan.dataset, harness: plan.harness,
  controls: controls.map((keys, i) => ({
    id: plan.controls[i].id, observed: verdict(keys), repeat: verdict(keys), evidence
  }))
}
const keys = WF_STAGE === "preflight" ? [] : JSON.parse(readFileSync("output.json"))
writeFileSync(join(WF_RAW, evidence), JSON.stringify({ controls, keys }))
console.error("ran " + WF_STAGE)
if (WF_STAGE !== "preflight") {
  result.artifact = WF_ARTIFACT
  const outcomes = {
    accuracy: keys.every((key, i) => key === expected[i]),
    unique: unique(keys),
    complexity: expected.every(key => keys.includes(key)),
    simplicity: keys.length === expected.length
  }
  result.items = plan.items.filter(item => WF_STAGE === "final" || item.id === WF_STAGE).map(item => ({
    id: item.id, scope: keys,
    features: item.features.map(f => ({ id: f.id, passed: Number(outcomes[f.id]), checked: 1, evidence }))
  }))
}
console.log(JSON.stringify(result))
