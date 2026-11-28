// ABOUTME: Lexical tests for SKILL.md: feature mode must run plan, every task, then the close workflow.
// ABOUTME: Added in round 1 after tip-001: B's session stopped after a verifier FAIL, as the
// ABOUTME: old headless note told it to ("Do not relaunch on your own" + report partial).
// ABOUTME: These checks only prove the instructions exist; the scripts enforce the stage order.
// ABOUTME: Round 2 adds the debug-and-fix route (pm-login-002) and code-audit args (fix-ctx-002).
// ABOUTME: Run: node ~/.claude/skills/lead-orchestrator2/tests/test-skill-doc.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { WORKFLOWS, test, report } from './harness.mjs'

const doc = readFileSync(join(WORKFLOWS, '..', 'SKILL.md'), 'utf8')
const feature = doc.split('## MODE: feature')[1].split('## MODE: backlog')[0]

await test('1. Feature mode names lo-feature-run.js as primary, fallback has plan/task/close', async () => {
  // Check primary path: lo-feature-run.js is mentioned
  assert.match(feature, /lo-feature-run\.js/, 'feature section must mention lo-feature-run.js')

  // Check fallback section exists and has the three scripts in order
  const fallback = feature.split('### Manual fallback')[1] || feature.split('## Manual fallback')[1]
  assert.ok(fallback, 'feature section must have Manual fallback heading')

  const a = fallback.indexOf('lo-feature-plan.js')
  const b = fallback.indexOf('lo-feature-task-d.js')
  assert.ok(a >= 0, 'fallback must name lo-feature-plan.js')
  assert.ok(b > a, 'fallback must name lo-feature-task-d.js after plan')

  // Close must use close: true (not the TDD script name)
  assert.match(fallback, /close:\s*true/, 'fallback close must use close: true')
})

await test('2. The close workflow is mandatory, whatever the task statuses', async () => {
  assert.match(feature, /lo-feature-task-d\.js/)
  assert.match(feature, /close:\s*true/)
  assert.match(feature, /ALWAYS run the feature close/i)
})

await test('3. Headless escalate does not end the run before the close workflow', async () => {
  const headless = doc.split('**Headless note:**')[1].split('\n\n')[0]
  assert.match(headless, /close:\s*true/)
  assert.ok(!/report it as a `partial` result with the stage and reason, commit only the verified work, and continue/i.test(headless),
    'the old headless text that ended the run is still there')
})

const routing = doc.split('### Mode routing')[1].split('### Parameters')[0]
const audit = doc.split('## MODE: investigate-audit')[1].split('## MODE: live-debug')[0]

await test('4. Routing names the debug-and-fix route: independent diagnoser first, then feature with lo-feature-run.js', async () => {
  const row = routing.split('\n').find((l) => /debug/i.test(l) && /fix/i.test(l) && /tests?/i.test(l) && l.startsWith('|'))
  assert.ok(row, 'no routing row for a debug + fix with tests ask')
  assert.match(row, /diagnos/i)
  assert.match(row, /lo-feature-run\.js/)
  assert.match(doc, /### Debug and fix/)
  const dbg = doc.split('### Debug and fix')[1].split('\n## ')[0]
  assert.match(dbg, /opus/)
  assert.match(dbg, /never diagnose in the session|not in the session/i)
  assert.match(dbg, /every area/i)
  assert.match(routing, /live-debug[^\n]*browser|browser[^\n]*live-debug/i)
})

await test('5. Code audits pass repo, test_dir and test_cmd, and lanes split by failure path', async () => {
  assert.match(audit, /repo/)
  assert.match(audit, /test_dir/)
  assert.match(audit, /test_cmd/)
  assert.match(audit, /failure path|data flow/i)
  assert.match(audit, /writers/)
  assert.match(audit, /critic/i)
  assert.match(audit, /probe/i)
})

report('skill-doc')
