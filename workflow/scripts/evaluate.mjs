import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"

const [, , planFile, resultFile, stage, artifact, ...extra] = process.argv
const report = { stage, controls: [], checks: [] }

try {
  evaluate()
  const failed = [...report.controls, ...report.checks].some(check => !check.pass)
  report.status = failed ? "FAIL" : "PASS"
  process.exitCode = failed ? 1 : 0
} catch (error) {
  report.status = "INVALID"
  report.error = error.message
  process.exitCode = 2
}
console.log(JSON.stringify(report, null, 2))

function evaluate() {
  requireValue(planFile && resultFile && stage && !extra.length, "plan.json result.json|- preflight|ITEM|final [artifact]")
  const bytes = readFileSync(planFile)
  const plan = JSON.parse(bytes)
  const result = JSON.parse(readFileSync(resultFile === "-" ? 0 : resultFile))
  report.planHash = createHash("sha256").update(bytes).digest("hex")
  requireValue(result.planHash === report.planHash, "planHash mismatch")
  requireValue(text(plan.goal), "goal")
  report.goal = plan.goal
  for (const field of ["harness", "dataset"]) {
    requireValue(text(plan[field]) && plan[field] === result[field], field + " mismatch")
    report[field] = plan[field]
  }
  const items = index(plan.items, "plan.items")
  requireValue(items.size > 1 && items.has("final") && !items.has("preflight"), "need work items and final")
  for (const item of items.values()) validateCriteria(item)
  checkControls(plan.controls, result.controls)
  if (stage === "preflight") {
    requireValue(artifact === undefined, "preflight takes no artifact")
    return
  }

  requireValue(items.has(stage), "unknown stage")
  requireValue(text(artifact) && result.artifact === artifact, "artifact mismatch")
  report.artifact = artifact
  const results = index(result.items, "result.items", items)
  const selected = stage === "final" ? items.values() : [items.get(stage)]
  for (const item of selected) {
    const actual = results.get(item.id)
    requireValue(actual, "missing item " + item.id)
    const features = index(actual.features, item.id, new Map(item.features.map(f => [f.id, f])))
    for (const feature of item.features) {
      report.checks.push(measure(item.id, feature, features.get(feature.id)))
    }
  }
}

function validateCriteria(item) {
  const features = index(item.features, item.id)
  requireValue(features.has("complexity") && features.has("simplicity") && features.size >= 3,
    item.id + " needs complexity, simplicity and an outcome")
  for (const feature of features.values()) {
    const label = item.id + "/" + feature.id
    requireValue(text(feature.criterion), label + " criterion")
    if (feature.review === true) {
      requireValue(feature.total === undefined && feature.threshold === undefined, label + " mixed modes")
      continue
    }
    requireValue(feature.review === undefined && Number.isSafeInteger(feature.total) && feature.total > 0, label + " total")
    requireValue(typeof feature.threshold === "number" && feature.threshold > 0 && feature.threshold <= 100
      && /^\d+(\.\d{1,2})?$/.test(String(feature.threshold)), label + " threshold")
  }
}

function checkControls(planned, observed) {
  const controls = index(planned, "plan.controls")
  const actual = index(observed, "result.controls", controls)
  for (const verdict of ["PASS", "FAIL"]) {
    requireValue(planned.some(control => control.expected === verdict), "need " + verdict + " control")
  }
  for (const { id, expected } of planned) {
    const row = actual.get(id)
    requireValue(["PASS", "FAIL"].includes(expected) && text(row?.evidence), "control " + id)
    checkFields(row, ["observed", "repeat"], id)
    const verdict = expected === "FAIL" ? "FAIL:" + id : "PASS"
    for (const value of [row.observed, row.repeat]) {
      requireValue(value === "PASS" || (text(value) && /^FAIL:.+$/u.test(value)), id + " invalid control outcome")
    }
    report.controls.push({ id, expected: verdict, observed: row.observed, repeat: row.repeat, evidence: row.evidence,
      pass: row.observed === verdict && row.repeat === verdict })
  }
}

function measure(item, feature, row) {
  const label = item + "/" + feature.id
  requireValue(text(row?.evidence), label + " missing evidence")
  const check = { item, id: feature.id, criterion: feature.criterion, evidence: row.evidence }
  if (feature.review) {
    checkFields(row, ["accepted", "reviewer", "reason"], label)
    requireValue(typeof row.accepted === "boolean" && text(row.reviewer) && text(row.reason), label + " review")
    return { ...check, mode: "review", reviewer: row.reviewer, reason: row.reason, pass: row.accepted }
  }
  checkFields(row, ["checked", "passed"], label)
  requireValue(row.checked === feature.total, label + " incomplete coverage")
  requireValue(Number.isSafeInteger(row.passed) && row.passed >= 0 && row.passed <= row.checked, label + " count")
  // Compare exact counts in basis points. Never decide from a rounded display score.
  const threshold = BigInt(Math.round(feature.threshold * 100))
  return { ...check, mode: "ratio", passed: row.passed, checked: row.checked,
    score: row.passed / row.checked * 100, threshold: feature.threshold,
    pass: BigInt(row.passed) * 10000n >= BigInt(row.checked) * threshold }
}

function checkFields(row, fields, label) {
  const allowed = ["id", "evidence", ...fields]
  for (const field of Object.keys(row)) {
    requireValue(allowed.includes(field), label + " unexpected field " + field)
  }
}

function index(rows, label, allowed) {
  requireValue(Array.isArray(rows) && rows.length > 0, label + " missing")
  const entries = new Map()
  for (const row of rows) {
    requireValue(text(row.id) && !entries.has(row.id) && (!allowed || allowed.has(row.id)),
      label + " unknown or duplicate id " + row.id)
    entries.set(row.id, row)
  }
  return entries
}

function text(value) {
  return typeof value === "string" && value.trim().length > 0
}

function requireValue(condition, message) {
  if (!condition) throw new Error(message)
}
