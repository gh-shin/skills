import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, writeFileSync } from "node:fs"
import { basename, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { isDeepStrictEqual } from "node:util"

const evaluator = fileURLToPath(new URL("evaluate.mjs", import.meta.url))
const [mode, planFile, ...args] = process.argv.slice(2)

try {
  const report = main()
  console.log(JSON.stringify(report, null, 2))
  process.exitCode = report.status === "PASS" ? 0 : 1
} catch (error) {
  console.log(JSON.stringify({ status: "INVALID", error: error.message }))
  process.exitCode = 2
}

function main() {
  const plan = JSON.parse(readFileSync(planFile))
  const baseline = snapshot(plan)
  if (mode === "preflight" && args.length === 1) {
    return run(plan, baseline, "preflight", args[0])
  }
  const [stage, dir, ...pins] = args
  if (mode === "verify" && stage === "preflight" && pins.length === 1) {
    return verify(plan, baseline, stage, dir, pins[0])
  }
  const [g0Dir, g0Hash, digest] = pins
  if (plan.items.some(item => item.id === stage) && g0Dir && g0Hash) {
    const preflight = verify(plan, baseline, "preflight", g0Dir, g0Hash)
    requireValue(preflight.status === "PASS", "G0 did not pass")
    if (mode === "run" && pins.length === 2) return run(plan, baseline, stage, dir, g0Hash)
    if (mode === "verify" && pins.length === 3) return verify(plan, baseline, stage, dir, digest, g0Hash)
  }
  throw new Error("preflight PLAN DIR | run PLAN STAGE DIR G0_DIR G0_HASH | verify PLAN STAGE DIR [G0_DIR G0_HASH] HASH")
}

function snapshot(plan) {
  requireValue(Array.isArray(plan.items) && plan.items.length, "items required")
  const allTargets = new Set(scope(plan.targets))
  for (const item of plan.items) {
    requireValue(item.features.some(f => f.id === item.counterMetric), item.id + " needs a counter-metric")
    scope(item.scope)
    if (item.targets !== undefined) {
      requireValue(item.id !== "final" && scope(item.targets).every(file => allTargets.has(file)),
        item.id + " invalid target subset")
    }
  }
  return {
    plan: hashFile(planFile), runner: hashFile(fileURLToPath(import.meta.url)),
    evaluator: hashFile(evaluator), node: process.version,
    sources: files(plan.sources), harness: files([plan.harness]), dataset: files([plan.dataset]),
    protectedFiles: plan.protectedFiles === undefined ? [] : files(plan.protectedFiles)
  }
}

function targets(plan, stage) {
  if (stage === "preflight") return []
  const item = plan.items.find(entry => entry.id === stage)
  return files(item.targets ?? plan.targets)
}

function run(plan, baseline, stage, dir, preflight = null) {
  const subject = targets(plan, stage)
  mkdirSync(dir, { mode: 0o700 })
  const raw = resolve(dir, "raw")
  mkdirSync(raw)
  const stdout = openSync(join(dir, "stdout.json"), "wx")
  const stderr = openSync(join(dir, "stderr.log"), "wx")
  const started = new Date().toISOString()
  const command = [process.execPath, resolve(plan.harness)]
  const child = spawnSync(command[0], command.slice(1), {
    stdio: ["ignore", stdout, stderr],
    env: { ...process.env, WF_STAGE: stage, WF_PLAN: resolve(planFile), WF_RAW: raw,
      WF_ARTIFACT: hash(JSON.stringify(subject)), WF_PLAN_HASH: baseline.plan }
  })
  closeSync(stdout)
  closeSync(stderr)
  const execution = { command, cwd: process.cwd(), started, ended: new Date().toISOString(),
    exit: child.status, signal: child.signal, error: child.error?.message ?? null }
  save(dir, "execution.json", execution)
  requireValue(child.status === 0 && !child.error, "harness failed; see execution.json and stderr.log")
  requireValue(isDeepStrictEqual(baseline, snapshot(plan)) && isDeepStrictEqual(subject, targets(plan, stage)),
    "inputs changed during execution")
  const manifest = inspect(plan, baseline, stage, dir, preflight)
  save(dir, "manifest.json", manifest)
  return { ...manifest.report, digest: hashFile(join(dir, "manifest.json")) }
}

function verify(plan, baseline, stage, dir, digest, preflight = null) {
  const path = join(dir, "manifest.json")
  requireValue(hashFile(path) === digest, "manifest digest mismatch")
  const saved = JSON.parse(readFileSync(path))
  requireValue(saved.stage === stage && isDeepStrictEqual(saved.baseline, baseline), "stage or baseline changed")
  const current = inspect(plan, baseline, stage, dir, preflight)
  requireValue(isDeepStrictEqual(saved, current), "stale target, evidence or verdict")
  return { ...current.report, digest }
}

// Replay the bundled evaluator only. Never execute commands recorded in evidence.
function inspect(plan, baseline, stage, dir, preflight) {
  const subject = targets(plan, stage)
  const output = join(dir, "stdout.json")
  const result = JSON.parse(readFileSync(output))
  const args = [evaluator, planFile, output, stage]
  if (stage !== "preflight") {
    args.push(hash(JSON.stringify(subject)))
    checkScope(plan, result, stage)
  }
  const evaluated = spawnSync(process.execPath, args, { encoding: "utf8" })
  const report = JSON.parse(evaluated.stdout)
  requireValue([0, 1].includes(evaluated.status), report.error ?? "invalid evaluation")
  const names = new Set([...report.controls, ...report.checks].map(row => row.evidence))
  const raw = [...names].sort().map(name => {
    requireValue(basename(name) === name && ![".", ".."].includes(name), "expected raw evidence filename")
    const file = join(dir, "raw", name)
    requireValue(lstatSync(file).size > 0, "empty evidence " + name)
    return [name, hashFile(file)]
  })
  return { baseline, preflight, stage, subject, raw, report,
    execution: JSON.parse(readFileSync(join(dir, "execution.json"))),
    stdout: hashFile(output), stderr: hashFile(join(dir, "stderr.log")) }
}

function checkScope(plan, result, stage) {
  const items = stage === "final" ? plan.items : plan.items.filter(item => item.id === stage)
  requireValue(result.items.length === items.length, "unexpected item count")
  for (const item of items) {
    const observed = result.items.find(row => row.id === item.id)
    requireValue(isDeepStrictEqual(scope(item.scope), scope(observed?.scope)), item.id + " scope mismatch")
  }
}

function scope(ids) {
  requireValue(Array.isArray(ids) && ids.length && ids.every(id => typeof id === "string" && id.trim())
    && new Set(ids).size === ids.length, "missing or duplicate scope IDs")
  return ids.toSorted()
}

function files(paths) {
  return scope(paths).map(path => [path, hashFile(path)])
}

function hashFile(path) {
  requireValue(lstatSync(path).isFile(), "regular file required: " + path)
  const digest = createHash("sha256")
  const buffer = Buffer.allocUnsafe(65536)
  const fd = openSync(path, "r")
  try {
    for (let size = readSync(fd, buffer); size; size = readSync(fd, buffer)) {
      digest.update(buffer.subarray(0, size))
    }
    return digest.digest("hex")
  } finally {
    closeSync(fd)
  }
}

function hash(bytes) {
  return createHash("sha256").update(bytes).digest("hex")
}

function save(dir, name, value) {
  writeFileSync(join(dir, name), JSON.stringify(value, null, 2) + "\n", { flag: "wx" })
}

function requireValue(condition, message) {
  if (!condition) throw new Error(message)
}
