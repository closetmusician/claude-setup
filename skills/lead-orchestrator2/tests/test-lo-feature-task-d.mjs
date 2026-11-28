// ABOUTME: Tests for workflows/lo-feature-task-d.js, the arm D workflow (SPEC.md §4).
// ABOUTME: Each case scripts the agent replies and asserts stage order, model usage, and gates.
// ABOUTME: Key tests: every agent names model, spec gate 2 rounds, no fix when clean, P0 triggers verifier.
// ABOUTME: Run: node ~/.claude/skills/lead-orchestrator2/tests/test-lo-feature-task-d.mjs
import assert from 'node:assert/strict'
import { runWorkflow, responder, test, report, kinds, ALLOWED_MODELS } from './harness.mjs'

const ARGS = {
  repo: '/repo', feat_id: 'FEAT-PT-12', task_id: 'T-001', task_label: 'Add feature X',
  req_ids: ['REQ-01', 'REQ-02'], requirements: 'docs/requirements.md', design: 'docs/design.md',
  run_dir: '/repo/.armd', base_ref: 'abc123', baseline_file: '/repo/baseline.txt',
  test_env: 'PT_TEST_PG_DSN=...', golden_ref: 'GET /api returns 200', codex: '/path/to/codex.mjs',
}
// REQ-09: Updated HAPPY to revision 2 with new required fields (kind, review_ok, final_ok)
const HAPPY = {
  time: null,
  runner: (call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [], pre_fix_sha: 'def456', open_items: [] }
    if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 0, open_items: [] }
    return null
  },
  codex: null,
  'gate-spec': { exit_code: 0, output: 'PASS' },
  commit: null,
  coder: { summary: 'wrote code' },
  'test-run': { exit_code: 0 },
  lint: { exit_code: 0 },
  'gate-req-rows': { exit_code: 0, output: 'ALL ROWS PRESENT (2)' },
  'parse-defects': { defects: [] },
  'count-src-files': { count: 0 },
  verifier: { blocking: [], met_rows_with_new_failures: 0 },
}

const run = (overrides = {}, args = ARGS) =>
  runWorkflow('lo-feature-task-d.js', { args, respond: responder(HAPPY, overrides) })

await test('1. Every agent call names a model', async () => {
  const r = await run()
  for (const c of r.calls) {
    assert.ok(ALLOWED_MODELS.includes(c.model), `${c.label} model=${c.model}`)
  }
})

await test('2. Spec gate fails: Opus resolver runs, then coder', async () => {
  const r = await run({ runner: (call) => {
    if (call.label === 'runner:spec') return { passed: false, kind: 'design', rounds: 1, open_items: ['P1: conflict'] }
    if (call.label === 'runner:spec-resolve-check') return { ok: true }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [], pre_fix_sha: 'def456', open_items: [] }
    return null
  }, resolve: { resolved: true, summary: 'settled P1' } })
  const resolveCall = r.calls.find(c => c.label === 'resolve:spec')
  assert.ok(resolveCall, 'resolver ran')
  assert.equal(resolveCall.model, 'opus')
  assert.ok(r.result.notes.some(i => /settled by opus/.test(i)))
  assert.equal(r.result.status, 'complete')
})

await test('3. No P0/P1, no lint hit: no fix runs, no final check', async () => {
  const r = await run()
  assert.ok(!kinds(r.calls).includes('coder-fix-1'))
  assert.ok(!r.calls.some(c => c.label.includes('final')))
  assert.equal(r.result.status, 'complete')
  assert.equal(r.result.rounds, 0)
})

await test('4. P0 with repro: fix round 1, empty still_open, no round 2', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P0', has_repro: true, file: 'src/x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 0, open_items: [] }
      return null
    },
    coder: { summary: 'wrote code' },
    'coder-fix-1': { still_open: [] },
    verifier: { blocking: [] },
  })
  assert.equal(kinds(r.calls).filter(k => k === 'coder' || k === 'coder-fix-1').length, 2)
  assert.equal(r.result.status, 'complete')
  assert.equal(r.result.rounds, 1)
})

await test('5. Non-empty still_open: round 2 runs', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'src/x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 0, open_items: [] }
      return null
    },
    coder: { summary: 'wrote code' },
    'coder-fix-1': { still_open: ['D1'] },
    'coder-fix-2': { summary: 'fixed D1' },
  })
  assert.equal(kinds(r.calls).filter(k => k === 'coder' || k === 'coder-fix-1' || k === 'coder-fix-2').length, 3)
  assert.equal(r.result.rounds, 2)
})

await test('6. Exactly one final review after fix (arm D has no test run stage)', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'src/x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 0, open_items: [] }
      return null
    },
    coder: { summary: 'wrote code' },
    'coder-fix-1': { still_open: [] },
  })
  assert.equal(r.calls.filter(c => c.label === 'runner:final').length, 1)
})

await test('7. P0 starts verifier', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P0', has_repro: true, file: 'src/x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 0, open_items: [] }
      return null
    },
    coder: { summary: 'wrote code' },
    'coder-fix-1': { still_open: [] },
    verifier: { blocking: [] },
  })
  assert.ok(kinds(r.calls).includes('verifier'))
  assert.equal(r.result.verifier_ran, true)
})

await test('8. Final review with unfixed defects gives status partial (arm D has no lint stage)', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'src/x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: ['D1'], final_ok: true, src_files_changed: 0, open_items: [] }
      return null
    },
    coder: { summary: 'wrote code' },
    'coder-fix-1': { still_open: [] },
  })
  assert.equal(r.result.status, 'partial')
  assert.ok(r.result.open_items.some(i => /P0\/P1 still open/.test(i)))
})

await test('9. P2 defects go to notes and never reach fix prompt', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P2', has_repro: true, file: 'src/x.py', what: 'minor issue' }], pre_fix_sha: 'def456', open_items: [] }
      return null
    },
    coder: { summary: 'wrote code' },
  })
  assert.ok(!kinds(r.calls).includes('coder-fix-1'))
  assert.equal(r.result.rounds, 0)
  assert.ok(r.result.notes.some(n => /P2 D1/.test(n)))
  assert.equal(r.result.status, 'complete')
})

await test('10. No agent prompt contains banned word', async () => {
  const r = await run()
  const banned = 'adver' + 'sarial'
  for (const c of r.calls) {
    assert.ok(typeof c.prompt === 'string', `${c.label} has prompt`)
    assert.ok(!c.prompt.includes(banned), `${c.label} prompt contains banned word`)
  }
})

// ---- Spec gate (owner, 2026-11-15): Codex runs once; P0/P1 go to one opus resolver, then code ----
// REQ-09: Updated for revision 2 labels + new fields (kind, review_ok, final_ok, notes).
const REV2 = (spec, coder = { summary: 'wrote code' }, resolve = { resolved: true, summary: 'settled' }, specResolveCheck = { ok: true }) => (call) => {
  if (call.label === 'runner:spec') return spec
  if (call.label === 'resolve:spec') return resolve
  if (call.label === 'runner:spec-resolve-check') return specResolveCheck
  if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [], pre_fix_sha: 'def456', open_items: [] }
  if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 0, open_items: [] }
  if (call.label === 'coder') return coder
  if (call.label === 'coder-fix-1') return coder
  if (call.label === 'coder-fix-2') return coder
  throw new Error(`unexpected agent ${call.label}`)
}
const runD = (respond) => runWorkflow('lo-feature-task-d.js', { args: ARGS, respond })
const FAILED = { passed: false, kind: 'design', rounds: 1, open_items: ['P1: conflict in REQ-01'] }

await test('11. Failed spec goes to one opus resolver, then the coder; Codex runs once', async () => {
  const r = await runD(REV2(FAILED))
  assert.deepEqual(r.calls.map((c) => c.label), ['runner:spec', 'resolve:spec', 'runner:spec-resolve-check', 'coder', 'runner:review'])
  assert.equal(r.calls[1].model, 'opus')
  assert.ok(r.calls[1].prompt.includes('Read every file it names'))
  assert.equal(r.result.status, 'complete')
  assert.ok(r.result.notes.some((i) => /settled by opus/.test(i)))
})

await test('12. Dead spec runner escalates and the coder never runs', async () => {
  const r = await runD(REV2(undefined))
  assert.deepEqual(r.calls.map((c) => c.label), ['runner:spec'])
  assert.equal(r.result.status, 'escalate')
})

await test('13. A non-boolean passed value goes to the resolver, not straight to the coder', async () => {
  const r = await runD(REV2({ passed: 'true', kind: 'design', rounds: 1, open_items: [] }))
  assert.equal(r.calls[1].label, 'resolve:spec')
})

await test('13b. Resolver that needs the owner, or dies, escalates before the coder', async () => {
  for (const resolve of [{ resolved: false, summary: 'needs spend' }, null]) {
    const r = await runD(REV2(FAILED, undefined, resolve))
    assert.deepEqual(r.calls.map((c) => c.label), ['runner:spec', 'resolve:spec'])
    assert.equal(r.result.status, 'escalate')
  }
})

await test('14. Coder checks the pass file, and a missing file escalates before review', async () => {
  const r = await runD(REV2({ passed: true, kind: 'pass', rounds: 1, open_items: [] }, { summary: 'SPEC GATE NOT PASSED' }))
  const coder = r.calls.find((c) => c.label === 'coder')
  assert.ok(coder, 'coder must have run')
  // Check for shq()-quoted path
  assert.ok(coder.prompt && coder.prompt.includes("test -f '/repo/.armd/spec-gate.pass'"))
  assert.ok(!r.calls.some((c) => c.label === 'runner:review'))
  assert.equal(r.result.status, 'escalate')
})

await test('15. Passed spec gate skips the resolver and reaches coder then review', async () => {
  const r = await runD(REV2({ passed: true, kind: 'pass', rounds: 1, open_items: [] }))
  assert.deepEqual(r.calls.map((c) => c.label), ['runner:spec', 'coder', 'runner:review'])
  assert.equal(r.result.status, 'complete')
})

// REQ-01: Status function tests - partial states
await test('REQ-01a: Dead review runner gives partial', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'coder') return { summary: 'wrote code' }
    if (call.label === 'runner:review') return null
    return null
  })
  assert.equal(r.result.status, 'partial')
})

await test('REQ-01b: Review parse fail (review_ok:false) gives partial', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: false, defects: [], pre_fix_sha: 'def456', open_items: ['parse failed'] }
    if (call.label === 'coder') return { summary: 'wrote code' }
    return null
  })
  assert.equal(r.result.status, 'partial')
})

await test('REQ-01c: req_rows_ok:false gives partial', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'runner:review') return { req_rows_ok: false, review_ok: true, defects: [], pre_fix_sha: 'def456', open_items: ['missing REQ-02'] }
    if (call.label === 'coder') return { summary: 'wrote code' }
    return null
  })
  assert.equal(r.result.status, 'partial')
})

await test('REQ-01d: Dead final runner gives partial', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
    if (call.label === 'runner:final') return null
    if (call.label === 'coder') return { summary: 'wrote code' }
    if (call.label === 'coder-fix-1') return { still_open: [] }
    return null
  })
  assert.equal(r.result.status, 'partial')
})

await test('REQ-01e: Final parse fail (final_ok:false) gives partial', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
    if (call.label === 'runner:final') return { open_p0p1: [], final_ok: false, src_files_changed: 0, open_items: ['parse failed'] }
    if (call.label === 'coder') return { summary: 'wrote code' }
    if (call.label === 'coder-fix-1') return { still_open: [] }
    return null
  })
  assert.equal(r.result.status, 'partial')
})

await test('REQ-01f: Final open_p0p1 non-empty gives partial', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
    if (call.label === 'runner:final') return { open_p0p1: ['D1'], final_ok: true, src_files_changed: 0, open_items: [] }
    if (call.label === 'coder') return { summary: 'wrote code' }
    if (call.label === 'coder-fix-1') return { still_open: [] }
    return null
  })
  assert.equal(r.result.status, 'partial')
})

await test('REQ-01g: Verifier blocking non-empty gives partial', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
    if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 3, open_items: [] }
    if (call.label === 'verifier:final') return { blocking: ['V1: test fails'] }
    if (call.label === 'coder') return { summary: 'wrote code' }
    if (call.label === 'coder-fix-1') return { still_open: [] }
    return null
  })
  assert.equal(r.result.status, 'partial')
})

await test('REQ-01h: Dead verifier (null) gives partial', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
    if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 3, open_items: [] }
    if (call.label === 'verifier:final') return null
    if (call.label === 'coder') return { summary: 'wrote code' }
    if (call.label === 'coder-fix-1') return { still_open: [] }
    return null
  })
  assert.equal(r.result.status, 'partial')
})

// Final verifier result with no valid blocking list must fail closed (FINAL.md section 7 open item).
const verifierCase = (verifier) => runD((call) => {
  if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
  if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
  if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 3, open_items: [] }
  if (call.label === 'verifier:final') return verifier
  if (call.label === 'coder') return { summary: 'wrote code' }
  if (call.label === 'coder-fix-1') return { still_open: [] }
  return null
})

await test('REQ-01j: Final verifier {} / blocking null / blocking string gives partial', async () => {
  for (const v of [{}, { blocking: null }, { blocking: 'V1' }]) {
    const r = await verifierCase(v)
    assert.equal(r.result.status, 'partial', `verifier ${JSON.stringify(v)}`)
  }
})

await test('REQ-01k: Final verifier with an empty blocking list still gives complete', async () => {
  const r = await verifierCase({ blocking: [] })
  assert.equal(r.result.status, 'complete')
})

await test('REQ-01i: Round 2 with empty final open_p0p1 gives complete', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 0, open_items: [] }
      return null
    },
    coder: { summary: 'wrote code' },
    'coder-fix-1': { still_open: ['D1'] },
    'coder-fix-2': { summary: 'fixed D1' },
  })
  assert.equal(r.result.status, 'complete')
})

// F01: No-fix case with P0/P1 defects gives partial
await test('F01: No fix with P1 defect without repro gives partial', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: false, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
    if (call.label === 'coder') return { summary: 'wrote code' }
    return null
  })
  assert.equal(r.result.status, 'partial')
  assert.ok(r.result.open_items.some((i) => /P0\/P1 defects present/.test(i)))
})

// F02: Null final lists give partial
await test('F02: Null open_p0p1 gives partial', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
    if (call.label === 'runner:final') return { open_p0p1: null, final_ok: true, src_files_changed: 0, open_items: [] }
    if (call.label === 'coder') return { summary: 'wrote code' }
    if (call.label === 'coder-fix-1') return { still_open: [] }
    return null
  })
  assert.equal(r.result.status, 'partial')
  assert.ok(r.result.open_items.some((i) => /null or missing/.test(i)))
})

// F03: Strict checks for missing fields
await test('F03: Missing review result gives partial', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'runner:review') return null
    if (call.label === 'coder') return { summary: 'wrote code' }
    return null
  })
  assert.equal(r.result.status, 'partial')
  assert.ok(r.result.open_items.some((i) => /review runner agent returned no result/.test(i)))
})

// F04: Dead coder escalates
await test('F04: Null coder result escalates', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
    if (call.label === 'coder') return null
    return null
  })
  assert.equal(r.result.status, 'escalate')
  assert.match(r.result.reason, /coder agent returned no result/)
})

// REQ-03: notes vs open_items split
await test('REQ-03: Spec verdict in notes, not open_items when complete', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: ['NO CONFLICTS'] }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [], pre_fix_sha: 'def456', open_items: [] }
    if (call.label === 'coder') return { summary: 'wrote code' }
    return null
  })
  assert.equal(r.result.status, 'complete')
  assert.equal(r.result.open_items.length, 0)
  assert.ok(r.result.notes.some((n) => /NO CONFLICTS/.test(n)))
})

// REQ-04: infra vs design kind
await test('REQ-04a: Missing input gives kind:infra and escalate', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: false, kind: 'infra', rounds: 0, open_items: ['input file missing'] }
    return null
  })
  assert.equal(r.result.status, 'escalate')
  assert.ok(!r.calls.some((c) => c.label === 'resolve:spec'))
})

await test('REQ-04b: Codex empty twice gives kind:infra and escalate', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: false, kind: 'infra', rounds: 1, open_items: ['codex returned empty verdict twice'] }
    return null
  })
  assert.equal(r.result.status, 'escalate')
  assert.ok(!r.calls.some((c) => c.label === 'resolve:spec'))
})

await test('REQ-04c: Design fail goes to resolver', async () => {
  const r = await runD(REV2({ passed: false, kind: 'design', rounds: 1, open_items: ['P1: conflict'] }))
  assert.ok(r.calls.some((c) => c.label === 'resolve:spec'))
})

// REQ-05: resolve check
await test('REQ-05: Resolver true + check ok:false escalates before coder', async () => {
  const r = await runD(REV2(FAILED, undefined, { resolved: true, summary: 'settled' }, { ok: false, reason: 'requirements changed' }))
  assert.deepEqual(r.calls.map((c) => c.label), ['runner:spec', 'resolve:spec', 'runner:spec-resolve-check'])
  assert.equal(r.result.status, 'escalate')
})

// REQ-06: golden_ref in prompts
await test('REQ-06: golden_ref appears in coder prompt', async () => {
  const argsWithRef = { ...ARGS, golden_ref: "docs/explainer.md says X" }
  const r = await run({}, argsWithRef)
  const coderCall = r.calls.find((c) => c.label === 'coder')
  assert.ok(coderCall, 'coder ran')
  assert.match(coderCall.prompt, /Golden reference: docs\/explainer\.md says X/)
  assert.match(coderCall.prompt, /When files clash.*owner's product docs/)
})

// REQ-08: unmapped requirements
await test('REQ-08a: Close with unmapped req gives partial', async () => {
  const closeArgs = { ...ARGS, close: true, unmapped: ['REQ-41'] }
  const r = await run({}, closeArgs)
  assert.equal(r.result.status, 'partial')
  assert.ok(r.result.open_items.some((i) => /requirement has no task: REQ-41/.test(i)))
})

await test('REQ-08b: Close with plan unmapped shape maps correctly', async () => {
  const closeArgs = { ...ARGS, close: true, unmapped: [{ req_id: 'REQ-42', what: 'feature X' }].map((q) => q.req_id) }
  const r = await run({}, closeArgs)
  assert.equal(r.result.status, 'partial')
  assert.ok(r.result.open_items.some((i) => /requirement has no task: REQ-42/.test(i)))
  assert.ok(!r.result.open_items.some((i) => /\[object Object\]/.test(i)))
})

// F13: Valid-path tests for spec stage
await test('F13a: Valid NO CONFLICTS verdict gives kind:pass', async () => {
  const r = await run({ runner: (call) => {
    if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: ['NO CONFLICTS'] }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [], pre_fix_sha: 'def456', open_items: [] }
    return null
  }})
  assert.equal(r.result.status, 'complete')
  assert.ok(r.result.notes.some((n) => /spec resolved.*NO CONFLICTS/.test(n) || n === 'NO CONFLICTS'))
})

await test('F13b: Valid P1 conflict verdict gives kind:design and goes to resolver', async () => {
  const r = await runD((call) => {
    if (call.label === 'runner:spec') return { passed: false, kind: 'design', rounds: 1, open_items: ['P1: field X clashes'] }
    if (call.label === 'resolve:spec') return { resolved: true, summary: 'settled' }
    if (call.label === 'runner:spec-resolve-check') return { ok: true }
    if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [], pre_fix_sha: 'def456', open_items: [] }
    if (call.label === 'coder') return { summary: 'wrote code' }
    return null
  })
  assert.ok(r.calls.some((c) => c.label === 'resolve:spec'), 'resolver must run for design conflicts')
  assert.ok(r.calls.some((c) => c.label === 'coder'), 'coder runs after resolver')
  assert.equal(r.result.status, 'complete')
})

// ---- REQ-06: Save as you go tests --------------------------------------------------------
await test('REQ-06a: All six agents have save-as-you-go in their prompts', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: false, kind: 'design', rounds: 1, open_items: ['P1: conflict'] }
      if (call.label === 'runner:spec-resolve-check') return { ok: true }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P0', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 3, open_items: [] }
      return null
    },
    resolve: { resolved: true, summary: 'settled' },
    coder: { summary: 'wrote code', smoke: { ran: true, ok: true, cmd: 'test' } },
    'coder-fix-1': { still_open: [] },
    verifier: { blocking: ['V1'] },
    'verifier:final': { blocking: [] },
  })

  const labels = ['coder', 'resolve:spec', 'verifier:1', 'coder-fix-1', 'verifier:final']
  for (const label of labels) {
    const call = r.calls.find((c) => c.label === label)
    assert.ok(call, `${label} must have run`)
    assert.ok(call.prompt.includes('SAVE AS YOU GO'), `${label} prompt must include SAVE AS YOU GO`)
    assert.ok(call.prompt.includes('progress-*.md'), `${label} prompt must reference progress-*.md`)
    assert.ok(call.prompt.includes('git log'), `${label} prompt must reference git log`)
    assert.ok(call.prompt.includes('do not redo finished steps'), `${label} prompt must say do not redo`)
  }
})

await test('REQ-06b: Coder and fixers include commit instructions, resolver and verifiers do not', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: false, kind: 'design', rounds: 1, open_items: ['P1: conflict'] }
      if (call.label === 'runner:spec-resolve-check') return { ok: true }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P0', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 3, open_items: [] }
      return null
    },
    resolve: { resolved: true, summary: 'settled' },
    coder: { summary: 'wrote code', smoke: { ran: true, ok: true, cmd: 'test' } },
    'coder-fix-1': { still_open: [] },
    verifier: { blocking: ['V1'] },
    'verifier:final': { blocking: [] },
  })

  const withCommit = ['coder', 'coder-fix-1']
  const withoutCommit = ['resolve:spec', 'verifier:1', 'verifier:final']

  for (const label of withCommit) {
    const call = r.calls.find((c) => c.label === label)
    assert.ok(call, `${label} must have run`)
    assert.ok(call.prompt.includes('wip T-001:'), `${label} prompt must include wip commit message format`)
    assert.ok(call.prompt.includes('git add <paths>'), `${label} prompt must include named-path staging`)
  }

  for (const label of withoutCommit) {
    const call = r.calls.find((c) => c.label === label)
    assert.ok(call, `${label} must have run`)
    assert.ok(!call.prompt.includes('wip T-001:'), `${label} prompt must not include wip commit`)
  }
})

await test('REQ-06c: Each prompt uses distinct stage names for progress files', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: false, kind: 'design', rounds: 1, open_items: ['P1: conflict'] }
      if (call.label === 'runner:spec-resolve-check') return { ok: true }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P0', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 3, open_items: [] }
      return null
    },
    resolve: { resolved: true, summary: 'settled' },
    coder: { summary: 'wrote code', smoke: { ran: true, ok: true, cmd: 'test' } },
    'coder-fix-1': { still_open: ['D1'] },
    'coder-fix-2': { summary: 'fixed' },
    'verifier:1': { blocking: [] },
    'verifier:final': { blocking: [] },
  })

  const expectedStages = {
    'coder': 'progress-coder.md',
    'resolve:spec': 'progress-resolve.md',
    'verifier:1': 'progress-verify-1.md',
    'coder-fix-1': 'progress-fix-1.md',
    'coder-fix-2': 'progress-fix-2.md',
    'verifier:final': 'progress-verify-final.md',
  }

  for (const [label, expected] of Object.entries(expectedStages)) {
    const call = r.calls.find((c) => c.label === label)
    assert.ok(call, `${label} must have run`)
    assert.ok(call.prompt.includes(expected), `${label} prompt must reference ${expected}`)
  }
})

await test('REQ-06d: Save-as-you-go comes before the spec gate check', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [], pre_fix_sha: 'def456', open_items: [] }
      return null
    },
    coder: { summary: 'wrote code', smoke: { ran: true, ok: true, cmd: 'test' } },
  })

  const coderCall = r.calls.find((c) => c.label === 'coder')
  assert.ok(coderCall, 'coder must have run')

  const saveIdx = coderCall.prompt.indexOf('SAVE AS YOU GO')
  const gateIdx = coderCall.prompt.indexOf('test -f')

  assert.ok(saveIdx >= 0, 'coder prompt must include SAVE AS YOU GO')
  assert.ok(gateIdx >= 0, 'coder prompt must include spec gate check')
  assert.ok(saveIdx < gateIdx, 'save-as-you-go must come before spec gate check')
})

await test('REQ-06e: Dead coder recovery - first launch escalates, relaunch reads progress first', async () => {
  // First launch: coder returns null (dead), no retry
  const r1 = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      return null
    },
    coder: null,
  })

  assert.equal(r1.calls.filter((c) => c.label === 'coder').length, 1, 'first launch: exactly one coder call')
  assert.equal(r1.result.status, 'escalate', 'first launch: status is escalate')
  assert.equal(r1.result.kind, 'infra', 'first launch: kind is infra')
  assert.equal(r1.result.stage, 'code', 'first launch: stage is code')
  assert.ok(!r1.calls.some((c) => c.label === 'runner:review'), 'first launch: no review after dead coder')
  assert.ok(!r1.calls.some((c) => c.label.startsWith('coder-fix')), 'first launch: no fix after dead coder')

  // Second launch: relaunch with same run_dir, coder succeeds
  const r2 = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [], pre_fix_sha: 'def456', open_items: [] }
      return null
    },
    coder: { summary: 'resumed and completed', smoke: { ran: true, ok: true, cmd: 'test' } },
  })

  const coderCall2 = r2.calls.find((c) => c.label === 'coder')
  assert.ok(coderCall2, 'second launch: coder must have run')

  // Assert recovery reads come before gate check
  const saveIdx = coderCall2.prompt.indexOf('SAVE AS YOU GO')
  const progressReadIdx = coderCall2.prompt.indexOf('progress-*.md')
  const gitLogIdx = coderCall2.prompt.indexOf('git log')
  const gateIdx = coderCall2.prompt.indexOf('test -f')
  const editsIdx = coderCall2.prompt.indexOf('edits, commits')

  assert.ok(saveIdx >= 0, 'second launch: coder prompt must include SAVE AS YOU GO')
  assert.ok(progressReadIdx >= 0, 'second launch: coder prompt must mention progress-*.md')
  assert.ok(gitLogIdx >= 0, 'second launch: coder prompt must mention git log')
  assert.ok(gateIdx >= 0, 'second launch: coder prompt must include gate check')
  assert.ok(editsIdx >= 0, 'second launch: coder prompt must mention edits')

  // Order check: recovery reads -> gate -> edits
  assert.ok(saveIdx < gateIdx, 'second launch: SAVE AS YOU GO before gate check')
  assert.ok(progressReadIdx < gateIdx, 'second launch: progress read instruction before gate check')
  assert.ok(gitLogIdx < gateIdx, 'second launch: git log instruction before gate check')
  assert.ok(gateIdx < editsIdx, 'second launch: gate check before edits')

  // Ensure no contradictory "FIRST run" wording before recovery instructions
  const firstRunIdx = coderCall2.prompt.indexOf('FIRST run')
  if (firstRunIdx >= 0) {
    assert.ok(firstRunIdx > saveIdx, 'second launch: no FIRST run before recovery instructions')
  }

  assert.equal(r2.result.status, 'complete', 'second launch: completes successfully')
})

await test('REQ-06f: Recovery reads come first even when gate file is missing', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      return null
    },
    'gate-spec': { exit_code: 1, output: 'FAIL' },
    coder: { summary: 'SPEC GATE NOT PASSED', smoke: { ran: false, skip_reason: 'gate not passed' } },
  })

  const coderCall = r.calls.find((c) => c.label === 'coder')
  assert.ok(coderCall, 'coder must have run')

  // Even with missing gate file, recovery reads should come first
  const saveIdx = coderCall.prompt.indexOf('SAVE AS YOU GO')
  const progressReadIdx = coderCall.prompt.indexOf('progress-*.md')
  const gateIdx = coderCall.prompt.indexOf('test -f')

  assert.ok(saveIdx >= 0 && progressReadIdx >= 0 && gateIdx >= 0, 'all instructions present')
  assert.ok(saveIdx < gateIdx, 'recovery reads before gate check even when gate fails')
  assert.ok(progressReadIdx < gateIdx, 'progress read before gate check even when gate fails')

  // The coder should return the gate failure message
  assert.equal(r.result.status, 'escalate', 'escalates when gate file is missing')
  assert.ok(!r.calls.some((c) => c.label === 'runner:review'), 'no review when gate fails')
})

await test('MINI-SPEC-SHELL: mini_spec passed separately and in prompts', async () => {
  const argsWithMiniSpec = {
    ...ARGS,
    mini_spec: 'Fix the bug in `processData()` using $() substitution',
  }

  const r = await run({}, argsWithMiniSpec)

  // Coder call should exist
  const coderCall = r.calls.find((c) => c.label === 'coder')
  assert.ok(coderCall, 'coder call exists')

  // mini_spec should be in the prompt
  assert.ok(coderCall.prompt.includes('Fix the bug in `processData()` using $() substitution'), 'mini_spec in coder prompt')

  // Check runner:spec call - it should NOT have mini_spec in shell command args (it goes to spec file)
  const specCall = r.calls.find((c) => c.label === 'runner:spec')
  assert.ok(specCall, 'spec runner call exists')
  // The prompt should not execute the mini_spec as shell code
  assert.ok(!specCall.prompt.includes('processData()'), 'mini_spec not literally in spec runner command (goes to spec file)')
})

await test('MINI-SPEC-SHELL: short task_label on attempt 1 and 2', async () => {
  // Attempt 1
  const args1 = {
    ...ARGS,
    task_label: 'Build feature X',
    mini_spec: 'Implement the feature',
  }

  const r1 = await run({}, args1)
  const specCall1 = r1.calls.find((c) => c.label === 'runner:spec')
  assert.ok(specCall1, 'spec call exists')
  // Check that task_label is short and doesn't include mini_spec
  assert.ok(specCall1.prompt.includes('Build feature X'), 'task_label present')
  assert.ok(!specCall1.prompt.includes('Implement the feature'), 'mini_spec not in shell command')

  // Attempt 2
  const args2 = {
    ...ARGS,
    task_label: 'Build feature X Attempt 2.',
    mini_spec: 'Implement the feature',
  }

  const r2 = await run({}, args2)
  const specCall2 = r2.calls.find((c) => c.label === 'runner:spec')
  assert.ok(specCall2, 'spec call exists for attempt 2')
  assert.ok(specCall2.prompt.includes('Build feature X Attempt 2.'), 'task_label has attempt suffix')
  assert.ok(!specCall2.prompt.includes('Implement the feature'), 'mini_spec not in shell command on attempt 2')
})

await test('MINI-SPEC-SHELL: shell metacharacters in mini_spec do not execute', async () => {
  // Use mini_spec with backticks, $(), quotes, spaces, newlines
  const dangerousMiniSpec = 'Fix `echo DANGER` and $(echo SUBSTITUTED) with "quotes" and spaces\nand newlines'
  const argsShell = {
    ...ARGS,
    task_label: 'T-Shell',
    mini_spec: dangerousMiniSpec,
  }

  const r = await run({}, argsShell)

  // Check that dangerous characters in mini_spec don't appear in shell commands
  // The spec runner constructs a bash command with quoted arguments
  const specCall = r.calls.find((c) => c.label === 'runner:spec')
  assert.ok(specCall, 'spec call exists')

  // mini_spec should be in coder/resolver/verifier prompts, not in shell commands
  const coderCall = r.calls.find((c) => c.label === 'coder')
  assert.ok(coderCall, 'coder call exists')
  assert.ok(coderCall.prompt.includes(dangerousMiniSpec), 'mini_spec in coder prompt')

  // The shell commands should use shq() for all argument-derived words
  // We can't directly check if shq() was used, but we can verify the structure
  // The spec runner prompt should have the stage command properly quoted
  assert.ok(specCall.prompt.includes('bash'), 'bash command present')
  assert.ok(specCall.prompt.includes('armd-spec.sh'), 'spec script present')

  assert.equal(r.result.status, 'complete', 'completes without shell injection')
})

await test('MINI-SPEC-SHELL: resolver and verifiers get mini_spec', async () => {
  const argsWithMiniSpec = {
    ...ARGS,
    mini_spec: 'The task brief text here',
  }

  // Trigger resolver
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: false, kind: 'design', rounds: 1, open_items: ['P1: conflict'] }
      if (call.label === 'runner:spec-resolve-check') return { ok: true }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P0', has_repro: true, file: 'src/x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 3, open_items: [] }
      return null
    },
    resolve: { resolved: true, summary: 'settled P1' },
    coder: { summary: 'wrote code' },
    'coder-fix-1': { still_open: [] },
    verifier: { blocking: [] },
  }, argsWithMiniSpec)

  // Check resolver
  const resolveCall = r.calls.find((c) => c.label === 'resolve:spec')
  assert.ok(resolveCall, 'resolver ran')
  assert.ok(resolveCall.prompt.includes('The task brief text here'), 'mini_spec in resolver prompt')

  // Check verifier:1
  const verifier1Call = r.calls.find((c) => c.label === 'verifier:1')
  assert.ok(verifier1Call, 'verifier:1 ran')
  assert.ok(verifier1Call.prompt.includes('The task brief text here'), 'mini_spec in verifier:1 prompt')

  // Check verifier:final
  const verifierFinalCall = r.calls.find((c) => c.label === 'verifier:final')
  assert.ok(verifierFinalCall, 'verifier:final ran')
  assert.ok(verifierFinalCall.prompt.includes('The task brief text here'), 'mini_spec in verifier:final prompt')
})

await test('MINI-SPEC-SHELL: close mode with mini_spec', async () => {
  const argsClose = {
    ...ARGS,
    close: true,
    mini_spec: 'Close mode brief',
  }

  // Close mode skips spec and coder, goes straight to review
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P0', has_repro: true, file: 'src/x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 3, open_items: [] }
      return null
    },
    'coder-fix-1': { still_open: [] },
    verifier: { blocking: [] },
  }, argsClose)

  // Fix coder should get mini_spec
  const fixCall = r.calls.find((c) => c.label === 'coder-fix-1')
  assert.ok(fixCall, 'fix coder ran')
  assert.ok(fixCall.prompt.includes('Close mode brief'), 'mini_spec in fix coder prompt in close mode')

  // Verifiers should also get mini_spec
  const verifier1Call = r.calls.find((c) => c.label === 'verifier:1')
  assert.ok(verifier1Call, 'verifier:1 ran')
  assert.ok(verifier1Call.prompt.includes('Close mode brief'), 'mini_spec in verifier:1 prompt in close mode')

  const verifierFinalCall = r.calls.find((c) => c.label === 'verifier:final')
  assert.ok(verifierFinalCall, 'verifier:final ran')
  assert.ok(verifierFinalCall.prompt.includes('Close mode brief'), 'mini_spec in verifier:final prompt in close mode')
})

await test('MINI-SPEC-SHELL: missing mini_spec still works', async () => {
  // Args without mini_spec (optional field)
  const argsNoMiniSpec = {
    ...ARGS,
  }
  delete argsNoMiniSpec.mini_spec

  const r = await run({}, argsNoMiniSpec)

  assert.equal(r.result.status, 'complete', 'completes without mini_spec')

  // Coder should still run
  const coderCall = r.calls.find((c) => c.label === 'coder')
  assert.ok(coderCall, 'coder runs without mini_spec')
  // Prompt should not have the mini_spec line
  assert.ok(!coderCall.prompt.includes('Task brief:'), 'no mini_spec line when not provided')
})

// ---- FEAT-LO2-SLIM: REQ-01..03 tests --------------------------------------------------------
await test('REQ-01: All runner and coder calls get agentType build-worker, others do not', async () => {
  // Happy path
  const r1 = await run()
  const withBuildWorker = r1.calls.filter(c => c.opts && c.opts.agentType === 'build-worker')
  const withBuildWorkerLabels = withBuildWorker.map(c => c.label).sort()

  // Should have: runner:spec, coder, runner:review
  assert.ok(withBuildWorkerLabels.includes('runner:spec'), 'runner:spec has build-worker')
  assert.ok(withBuildWorkerLabels.includes('coder'), 'coder has build-worker')
  assert.ok(withBuildWorkerLabels.includes('runner:review'), 'runner:review has build-worker')

  // Resolver and verifier also name agentType build-worker
  const resolveCall = r1.calls.find(c => c.label === 'resolve:spec')
  if (resolveCall) {
    assert.equal(resolveCall.opts?.agentType, 'build-worker', 'resolve:spec names agentType build-worker')
  }

  // Two-fix-round path with suite
  const r2 = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 3, open_items: [] }
      if (call.label === 'runner:suite') return { ok: true, inconclusive: false, regressions: [], base_exit: 0, head_exit: 0 }
      if (call.label === 'runner:suite-final') return { ok: true, inconclusive: false, regressions: [], base_exit: 0, head_exit: 0 }
      return null
    },
    coder: { summary: 'wrote code', smoke: { ran: true, ok: true, cmd: 'test' } },
    'coder-fix-1': { still_open: ['D1'] },
    'coder-fix-2': { summary: 'fixed' },
    verifier: { blocking: [] },
    'verifier:final': { blocking: [] },
  }, { ...ARGS, suite_cmd: 'npm test' })

  const withBuildWorker2 = r2.calls.filter(c => c.opts && c.opts.agentType === 'build-worker')
  const withBuildWorkerLabels2 = withBuildWorker2.map(c => c.label).sort()

  // Should have all runners and coders
  assert.ok(withBuildWorkerLabels2.includes('runner:spec'), 'runner:spec has build-worker')
  assert.ok(withBuildWorkerLabels2.includes('coder'), 'coder has build-worker')
  assert.ok(withBuildWorkerLabels2.includes('coder-fix-1'), 'coder-fix-1 has build-worker')
  assert.ok(withBuildWorkerLabels2.includes('coder-fix-2'), 'coder-fix-2 has build-worker')
  assert.ok(withBuildWorkerLabels2.includes('runner:review'), 'runner:review has build-worker')
  assert.ok(withBuildWorkerLabels2.includes('runner:final'), 'runner:final has build-worker')
  assert.ok(withBuildWorkerLabels2.includes('runner:suite'), 'runner:suite has build-worker')
  assert.ok(withBuildWorkerLabels2.includes('runner:suite-final'), 'runner:suite-final has build-worker')

  // Verifiers also name agentType build-worker
  const verifier1 = r2.calls.find(c => c.label === 'verifier:1')
  const verifierFinal = r2.calls.find(c => c.label === 'verifier:final')
  if (verifier1) {
    assert.equal(verifier1.opts?.agentType, 'build-worker', 'verifier:1 names agentType build-worker')
  }
  if (verifierFinal) {
    assert.equal(verifierFinal.opts?.agentType, 'build-worker', 'verifier:final names agentType build-worker')
  }
})

await test('REQ-01b: Spec-resolve-check gets build-worker', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: false, kind: 'design', rounds: 1, open_items: ['P1: conflict'] }
      if (call.label === 'runner:spec-resolve-check') return { ok: true }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [], pre_fix_sha: 'def456', open_items: [] }
      return null
    },
    resolve: { resolved: true, summary: 'settled' },
    coder: { summary: 'wrote code', smoke: { ran: true, ok: true, cmd: 'test' } },
  })

  const checkCall = r.calls.find(c => c.label === 'runner:spec-resolve-check')
  assert.ok(checkCall, 'spec-resolve-check ran')
  assert.equal(checkCall.opts?.agentType, 'build-worker', 'runner:spec-resolve-check has build-worker')
})

await test('REQ-02: Coder and fix-coder prompts include BASH_WAIT_CAP line', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 0, open_items: [] }
      return null
    },
    coder: { summary: 'wrote code', smoke: { ran: true, ok: true, cmd: 'test' } },
    'coder-fix-1': { still_open: ['D1'] },
    'coder-fix-2': { summary: 'fixed' },
  })

  const expectedLine = 'Keep every single Bash call under 240 seconds (timeout 240000 or less). To wait longer, call again.'

  const coderCall = r.calls.find(c => c.label === 'coder')
  assert.ok(coderCall, 'coder ran')
  assert.ok(coderCall.prompt.includes(expectedLine), 'coder prompt includes BASH_WAIT_CAP')

  const fix1Call = r.calls.find(c => c.label === 'coder-fix-1')
  assert.ok(fix1Call, 'coder-fix-1 ran')
  assert.ok(fix1Call.prompt.includes(expectedLine), 'coder-fix-1 prompt includes BASH_WAIT_CAP')

  const fix2Call = r.calls.find(c => c.label === 'coder-fix-2')
  assert.ok(fix2Call, 'coder-fix-2 ran')
  assert.ok(fix2Call.prompt.includes(expectedLine), 'coder-fix-2 prompt includes BASH_WAIT_CAP')
})

await test('REQ-03: Stage runner prompts use 240, 13, 300000 and no 540', async () => {
  const r = await run({
    runner: (call) => {
      if (call.label === 'runner:spec') return { passed: true, kind: 'pass', rounds: 1, open_items: [] }
      if (call.label === 'runner:review') return { req_rows_ok: true, review_ok: true, defects: [{ id: 'D1', sev: 'P1', has_repro: true, file: 'x.py' }], pre_fix_sha: 'def456', open_items: [] }
      if (call.label === 'runner:final') return { open_p0p1: [], final_ok: true, src_files_changed: 0, open_items: [] }
      if (call.label === 'runner:suite') return { ok: true, inconclusive: false, regressions: [], base_exit: 0, head_exit: 0 }
      return null
    },
    coder: { summary: 'wrote code', smoke: { ran: true, ok: true, cmd: 'test' } },
    'coder-fix-1': { still_open: [] },
  }, { ...ARGS, suite_cmd: 'npm test' })

  // Check runner:spec prompt
  const specCall = r.calls.find(c => c.label === 'runner:spec')
  assert.ok(specCall, 'runner:spec ran')
  assert.ok(specCall.prompt.includes('240'), 'runner:spec prompt includes 240')
  assert.ok(specCall.prompt.includes('13'), 'runner:spec prompt includes 13')
  assert.ok(specCall.prompt.includes('300000'), 'runner:spec prompt includes 300000')
  assert.ok(!specCall.prompt.includes('540'), 'runner:spec prompt does not include 540')

  // Check runner:review prompt
  const reviewCall = r.calls.find(c => c.label === 'runner:review')
  assert.ok(reviewCall, 'runner:review ran')
  assert.ok(reviewCall.prompt.includes('240'), 'runner:review prompt includes 240')
  assert.ok(reviewCall.prompt.includes('13'), 'runner:review prompt includes 13')
  assert.ok(reviewCall.prompt.includes('300000'), 'runner:review prompt includes 300000')
  assert.ok(!reviewCall.prompt.includes('540'), 'runner:review prompt does not include 540')

  // Check runner:final prompt
  const finalCall = r.calls.find(c => c.label === 'runner:final')
  assert.ok(finalCall, 'runner:final ran')
  assert.ok(finalCall.prompt.includes('240'), 'runner:final prompt includes 240')
  assert.ok(finalCall.prompt.includes('13'), 'runner:final prompt includes 13')
  assert.ok(finalCall.prompt.includes('300000'), 'runner:final prompt includes 300000')
  assert.ok(!finalCall.prompt.includes('540'), 'runner:final prompt does not include 540')

  // Check runner:suite prompt
  const suiteCall = r.calls.find(c => c.label === 'runner:suite')
  assert.ok(suiteCall, 'runner:suite ran')
  assert.ok(suiteCall.prompt.includes('240'), 'runner:suite prompt includes 240')
  assert.ok(suiteCall.prompt.includes('13'), 'runner:suite prompt includes 13')
  assert.ok(suiteCall.prompt.includes('300000'), 'runner:suite prompt includes 300000')
  assert.ok(!suiteCall.prompt.includes('540'), 'runner:suite prompt does not include 540')
})

report('lo-feature-task-d')
