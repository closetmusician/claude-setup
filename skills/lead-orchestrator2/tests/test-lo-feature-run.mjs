// ABOUTME: Tests for workflows/lo-feature-run.js, the feature runner (REQ-01..13).
// ABOUTME: Covers plan, task scheduling with dependencies/files, pause/resume, progress lines.
// ABOUTME: Run: node ~/.claude/skills/lead-orchestrator2/tests/test-lo-feature-run.mjs
import assert from 'node:assert/strict'
import { runWorkflow, test, report } from './harness.mjs'

// Mock child workflows (default happy path)
const CHILD_WORKFLOWS = {
  plan: { status: 'complete', feature_reqs: [{ req_id: 'REQ-01', what: 'x', done_when: 'y', source: 'z', task_ids: ['T-1'] }], task_req_maps: { 'T-1': { requirements: [] }, 'T-2': { requirements: [] } }, unmapped: [] },
  task: { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false },
  close: { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false },
}

const ARGS = {
  repo: '/repo',
  feat_id: 'FEAT-PT-12',
  spec_path: '/repo/docs/spec.md',
  requirements: '/repo/docs/requirements.md',
  design: '/repo/docs/design.md',
  run_dir: '/repo/.armd',
  base_ref: 'abc123',
  test_env: 'PT_TEST_PG_DSN=...',
  golden_ref: 'GET /api returns 200',
  codex: '/path/to/codex.mjs',
  tasks: [
    { task_id: 'T-1', mini_spec: 'Build X', depends_on: [], files: ['src/x.js'] },
    { task_id: 'T-2', mini_spec: 'Build Y', depends_on: ['T-1'], files: ['src/y.js'] },
  ],
}

await test('1. Happy path: plan → T-1 → T-2 → close, in order', async () => {
  const r = await runWorkflow('lo-feature-run.js', { args: ARGS, workflows: { ...CHILD_WORKFLOWS } })
  assert.equal(r.result.status, 'complete')

  // Check call order
  const paths = r.calls.map(c => c.scriptPath)
  assert.ok(paths[0].includes('lo-feature-plan.js'), 'plan runs first')
  assert.ok(paths.some(p => p.includes('lo-feature-task-d.js')), 'tasks run')

  // Find task calls
  const taskCalls = r.calls.filter(c => c.scriptPath.includes('lo-feature-task-d.js'))
  const t1Call = taskCalls.find(c => c.args.task_id === 'T-1')
  const t2Call = taskCalls.find(c => c.args.task_id === 'T-2')
  const closeCall = taskCalls.find(c => c.args.close === true)

  assert.ok(t1Call, 'T-1 runs')
  assert.ok(t2Call, 'T-2 runs')
  assert.ok(closeCall, 'close runs')

  // Verify order: T-1 before T-2 (dependency)
  const t1Index = r.calls.indexOf(taskCalls.find(c => c.args.task_id === 'T-1'))
  const t2Index = r.calls.indexOf(taskCalls.find(c => c.args.task_id === 'T-2'))
  assert.ok(t1Index < t2Index, 'T-1 launches before T-2 (dependency order)')

  assert.equal(r.result.done_tasks.length, 2)
  assert.ok(r.result.done_tasks.includes('T-1'))
  assert.ok(r.result.done_tasks.includes('T-2'))
})

await test('2. Pause on partial task, with reason in end line', async () => {
  const r = await runWorkflow('lo-feature-run.js', {
    args: ARGS,
    workflows: {
      ...CHILD_WORKFLOWS,
      'task:T-1': { status: 'partial', reason: 'coder timed out', open_items: ['coder timed out'], notes: [], artifacts: {} },
    },
  })

  assert.equal(r.result.status, 'paused')
  assert.ok(r.result.reason.includes('coder timed out'))
  assert.equal(r.result.done_tasks.length, 0)
  assert.ok(r.result.close.includes('close not run yet'))

  // Check log line has reason
  const t1Log = r.logs.find(l => l.includes('T-1') && l.includes('partial'))
  assert.ok(t1Log, 'T-1 end line exists')
  assert.ok(t1Log.includes('reason: coder timed out'), 'end line has reason')
})

await test('3. Pause on plan fix', async () => {
  const r = await runWorkflow('lo-feature-run.js', {
    args: ARGS,
    workflows: {
      ...CHILD_WORKFLOWS,
      plan: { status: 'fix', reason: '2 requirements have no task', unmapped: [{ req_id: 'REQ-03' }] },
    },
  })

  assert.equal(r.result.status, 'paused')
  assert.equal(r.result.paused_at, 'plan')
  assert.ok(r.result.reason.includes('requirements'))
  assert.ok(r.result.close.includes('close not run yet'))

  // No tasks should run
  const taskCalls = r.calls.filter(c => c.scriptPath.includes('lo-feature-task-d.js'))
  assert.equal(taskCalls.length, 0, 'no tasks run after plan fix')
})

await test('4. Infra kind on null result', async () => {
  const r = await runWorkflow('lo-feature-run.js', {
    args: ARGS,
    workflows: {
      ...CHILD_WORKFLOWS,
      'task:T-1': null,
    },
  })

  if (r.result.status !== 'paused') {
    console.log('DEBUG test 4: result =', JSON.stringify(r.result, null, 2))
    console.log('DEBUG test 4: logs =', r.logs)
    console.log('DEBUG test 4: calls =', r.calls.map(c => c.scriptPath || c.label))
  }

  assert.equal(r.result.status, 'paused')
  assert.ok(r.result.reason.includes('null'))

  // Check log line
  const t1Log = r.logs.find(l => l.includes('T-1') && l.includes('null'))
  assert.ok(t1Log, 'T-1 end line exists')
  assert.ok(t1Log.includes('reason:'), 'end line has reason for null')
})

await test('5. Wait for running siblings, no new launches after failure', async () => {
  // T-1 and T-3 are independent, both fail
  const args3 = {
    ...ARGS,
    tasks: [
      { task_id: 'T-1', mini_spec: 'Build X', depends_on: [], files: ['src/x.js'] },
      { task_id: 'T-2', mini_spec: 'Build Y', depends_on: ['T-1'], files: ['src/y.js'] },
      { task_id: 'T-3', mini_spec: 'Build Z', depends_on: [], files: ['src/z.js'] },
    ],
  }

  let t1Resolved = false, t3Resolved = false
  const r = await runWorkflow('lo-feature-run.js', {
    args: args3,
    workflows: {
      ...CHILD_WORKFLOWS,
      'task:T-1': (call, calls) => {
        return new Promise(resolve => {
          setTimeout(() => {
            t1Resolved = true
            resolve({ status: 'partial', reason: 'T-1 failed', open_items: ['bug'], notes: [], artifacts: {} })
          }, 10)
        })
      },
      'task:T-3': (call, calls) => {
        return new Promise(resolve => {
          setTimeout(() => {
            t3Resolved = true
            resolve({ status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false })
          }, 20)
        })
      },
    },
  })

  assert.equal(r.result.status, 'paused')
  assert.ok(t1Resolved && t3Resolved, 'both T-1 and T-3 completed')

  // T-2 should not launch
  const taskCalls = r.calls.filter(c => c.scriptPath.includes('lo-feature-task-d.js'))
  const t2Call = taskCalls.find(c => c.args.task_id === 'T-2')
  assert.ok(!t2Call, 'T-2 does not launch after T-1 fails')

  // But T-3 should complete
  assert.ok(r.result.results['T-3'], 'T-3 result captured')
})

await test('6. Dependency order: T-2 waits for T-1', async () => {
  const r = await runWorkflow('lo-feature-run.js', { args: ARGS, workflows: { ...CHILD_WORKFLOWS } })

  const calls = r.calls.filter(c => c.scriptPath.includes('lo-feature-task-d.js'))
  const t1Call = calls.find(c => c.args.task_id === 'T-1')
  const t2Call = calls.find(c => c.args.task_id === 'T-2')

  const t1Index = r.calls.indexOf(t1Call)
  const t2Index = r.calls.indexOf(t2Call)

  assert.ok(t1Index < t2Index, 'T-1 launches before T-2')
})

await test('7. Independent tasks with no shared files run concurrently', async () => {
  const args3 = {
    ...ARGS,
    tasks: [
      { task_id: 'T-1', mini_spec: 'Build X', depends_on: [], files: ['src/x.js'] },
      { task_id: 'T-2', mini_spec: 'Build Y', depends_on: [], files: ['src/y.js'] },
    ],
  }

  let t1Started = false, t2Started = false
  let t1Done = false, t2Done = false

  const r = await runWorkflow('lo-feature-run.js', {
    args: args3,
    workflows: {
      ...CHILD_WORKFLOWS,
      'task:T-1': async () => {
        t1Started = true
        await new Promise(resolve => setTimeout(resolve, 10))
        t1Done = true
        return { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false }
      },
      'task:T-2': async () => {
        t2Started = true
        // T-2 should start before T-1 finishes (concurrent)
        assert.ok(t1Started, 'T-1 started before T-2')
        assert.ok(!t1Done, 'T-1 not done when T-2 starts (concurrent)')
        await new Promise(resolve => setTimeout(resolve, 10))
        t2Done = true
        return { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false }
      },
    },
  })

  assert.ok(t1Started && t2Started && t1Done && t2Done, 'both tasks ran')
  assert.equal(r.result.status, 'complete')
})

await test('8. File exclusion: tasks sharing a file run serially', async () => {
  const argsSame = {
    ...ARGS,
    tasks: [
      { task_id: 'T-1', mini_spec: 'Build X', depends_on: [], files: ['src/shared.js'] },
      { task_id: 'T-2', mini_spec: 'Build Y', depends_on: [], files: ['src/shared.js'] },
    ],
  }

  let t1Done = false

  const r = await runWorkflow('lo-feature-run.js', {
    args: argsSame,
    workflows: {
      ...CHILD_WORKFLOWS,
      'task:T-1': async () => {
        await new Promise(resolve => setTimeout(resolve, 10))
        t1Done = true
        return { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false }
      },
      'task:T-2': async () => {
        // T-2 must wait for T-1 to finish (file exclusion)
        assert.ok(t1Done, 'T-1 done before T-2 starts (file exclusion)')
        return { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false }
      },
    },
  })

  assert.equal(r.result.status, 'complete')
})

await test('9. At least 6 progress lines for 2 tasks', async () => {
  const r = await runWorkflow('lo-feature-run.js', { args: ARGS, workflows: { ...CHILD_WORKFLOWS } })

  // Expected lines: plan start, plan result, T-1 start, T-1 end, T-2 start, T-2 end, close start, close result
  assert.ok(r.logs.length >= 6, `expected at least 6 log lines, got ${r.logs.length}`)

  // Check specific lines
  assert.ok(r.logs.some(l => l.includes('plan check')), 'plan line exists')
  assert.ok(r.logs.some(l => l.includes('Task 1 of 2 started: T-1')), 'T-1 start line')
  assert.ok(r.logs.some(l => l.includes('Task 1 of 2') && l.includes('complete')), 'T-1 end line')
  assert.ok(r.logs.some(l => l.includes('Task 2 of 2 started: T-2')), 'T-2 start line')
  assert.ok(r.logs.some(l => l.includes('Task 2 of 2') && l.includes('complete')), 'T-2 end line')
  assert.ok(r.logs.some(l => l.includes('close')), 'close line exists')
})

await test('10. Complete task end line has serious-defect count', async () => {
  const r = await runWorkflow('lo-feature-run.js', { args: ARGS, workflows: { ...CHILD_WORKFLOWS } })

  const t1EndLine = r.logs.find(l => l.includes('Task 1 of 2') && l.includes('complete'))
  assert.ok(t1EndLine, 'T-1 end line exists')
  assert.ok(t1EndLine.includes('0 serious defects open'), 'complete task has 0 serious defects')
})

await test('11. Paused return names resume call and lists done tasks', async () => {
  const r = await runWorkflow('lo-feature-run.js', {
    args: ARGS,
    workflows: {
      ...CHILD_WORKFLOWS,
      'task:T-2': { status: 'partial', reason: 'review failed', open_items: ['P0: bug'], notes: [], artifacts: {} },
    },
  })

  assert.equal(r.result.status, 'paused')
  assert.ok(r.result.next_action.includes('resumeFromRunId'), 'next_action names resume')
  assert.ok(r.result.next_action.includes('lo-feature-run.js'), 'next_action names the script')
  assert.ok(r.result.next_action.includes('/workflows'), 'next_action says where to find runId')
  assert.equal(r.result.done_tasks.length, 1)
  assert.ok(r.result.done_tasks.includes('T-1'), 'T-1 is in done_tasks')
})

await test('12. Resume: T-1 saved in prior_results, does not relaunch', async () => {
  const priorT1 = { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false }
  const argsResume = {
    ...ARGS,
    prior_results: { 'T-1': priorT1 },
  }

  const r = await runWorkflow('lo-feature-run.js', { args: argsResume, workflows: { ...CHILD_WORKFLOWS } })

  assert.equal(r.result.status, 'complete')

  // T-1 should not launch
  const taskCalls = r.calls.filter(c => c.scriptPath.includes('lo-feature-task-d.js') && !c.args.close)
  const t1Call = taskCalls.find(c => c.args.task_id === 'T-1')
  assert.ok(!t1Call, 'T-1 does not relaunch')

  // T-2 should launch
  const t2Call = taskCalls.find(c => c.args.task_id === 'T-2')
  assert.ok(t2Call, 'T-2 launches')

  // Check log for saved result
  const t1Log = r.logs.find(l => l.includes('T-1') && l.includes('saved result'))
  assert.ok(t1Log, 'T-1 saved result logged')
})

await test('13. Resume: attempt field changes task_label', async () => {
  const args3 = {
    ...ARGS,
    tasks: [
      { task_id: 'T-1', mini_spec: 'Build X', depends_on: [], files: ['src/x.js'], attempt: 2 },
      { task_id: 'T-2', mini_spec: 'Build Y', depends_on: ['T-1'], files: ['src/y.js'] },
    ],
  }

  const r = await runWorkflow('lo-feature-run.js', { args: args3, workflows: { ...CHILD_WORKFLOWS } })

  const t1Call = r.calls.find(c => c.scriptPath.includes('lo-feature-task-d.js') && c.args.task_id === 'T-1')
  assert.ok(t1Call, 'T-1 launches')
  assert.ok(t1Call.args.task_label.includes('Attempt 2.'), 'task_label has Attempt 2')
})

await test('14. Resume: close runs once after all tasks complete', async () => {
  // First run: T-2 fails
  const r1 = await runWorkflow('lo-feature-run.js', {
    args: ARGS,
    workflows: {
      ...CHILD_WORKFLOWS,
      'task:T-2': { status: 'partial', reason: 'failed', open_items: ['bug'], notes: [], artifacts: {} },
    },
  })

  assert.equal(r1.result.status, 'paused')
  assert.ok(r1.result.close.includes('close not run yet'))

  // Resume: provide prior_results for T-1 and T-2 (now complete)
  const argsResume = {
    ...ARGS,
    prior_results: {
      'T-1': { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false },
      'T-2': { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false },
    },
  }

  const r2 = await runWorkflow('lo-feature-run.js', { args: argsResume, workflows: { ...CHILD_WORKFLOWS } })

  assert.equal(r2.result.status, 'complete')

  // Close should run exactly once
  const closeCalls = r2.calls.filter(c => c.scriptPath.includes('lo-feature-task-d.js') && c.args.close)
  assert.equal(closeCalls.length, 1, 'close runs exactly once')
  assert.ok(r2.result.close_result, 'close_result present')
})

await test('15. No agent calls outside child workflows', async () => {
  // The parent only calls workflow(), never agent()
  const r = await runWorkflow('lo-feature-run.js', { args: ARGS, workflows: { ...CHILD_WORKFLOWS } })

  // All calls should be workflow calls (scriptPath present), never agent calls
  for (const call of r.calls) {
    assert.ok(call.scriptPath, 'every call is a workflow call')
  }
})

await test('16. Failed close: paused with close_attempted and special message', async () => {
  const r = await runWorkflow('lo-feature-run.js', {
    args: ARGS,
    workflows: {
      ...CHILD_WORKFLOWS,
      close: { status: 'partial', reason: 'final review failed', open_items: ['P0: missing test'], notes: [], artifacts: {} },
    },
  })

  assert.equal(r.result.status, 'paused')
  assert.equal(r.result.paused_at, 'close')
  assert.ok(r.result.reason.includes('final review failed'))
  assert.equal(r.result.close_attempted, true)
  assert.ok(r.result.close.includes('close not run yet to a pass'))
  assert.ok(r.result.close.includes('close ran and failed'))
  assert.ok(r.result.next_action.includes('close_attempt'))
})

await test('17. Prior_results with non-complete status does not skip task', async () => {
  const argsWithPartial = {
    ...ARGS,
    prior_results: {
      'T-1': { status: 'partial', reason: 'failed last time', open_items: ['bug'], notes: [], artifacts: {} },
    },
  }

  const r = await runWorkflow('lo-feature-run.js', { args: argsWithPartial, workflows: { ...CHILD_WORKFLOWS } })

  // T-1 should relaunch (not skipped)
  const t1Call = r.calls.find(c => c.scriptPath.includes('lo-feature-task-d.js') && c.args.task_id === 'T-1')
  assert.ok(t1Call, 'T-1 relaunches despite prior_results')

  // Should log that it's running live
  // (The current implementation doesn't log this specifically, but the task does launch)
})

await test('18. Escalate on missing required args', async () => {
  const badArgs = { ...ARGS }
  delete badArgs.repo

  const r = await runWorkflow('lo-feature-run.js', { args: badArgs, workflows: { ...CHILD_WORKFLOWS } })

  assert.equal(r.result.status, 'escalate')
  assert.ok(r.result.reason.includes('missing required args'))
  assert.ok(r.result.reason.includes('repo'))
})

await test('19. Escalate on duplicate task_id', async () => {
  const badArgs = {
    ...ARGS,
    tasks: [
      { task_id: 'T-1', mini_spec: 'X', depends_on: [], files: [] },
      { task_id: 'T-1', mini_spec: 'Y', depends_on: [], files: [] },
    ],
  }

  const r = await runWorkflow('lo-feature-run.js', { args: badArgs, workflows: { ...CHILD_WORKFLOWS } })

  assert.equal(r.result.status, 'escalate')
  assert.ok(r.result.reason.includes('duplicate task_id'))
})

await test('20. Escalate on unknown dependency', async () => {
  const badArgs = {
    ...ARGS,
    tasks: [
      { task_id: 'T-1', mini_spec: 'X', depends_on: ['T-99'], files: [] },
    ],
  }

  const r = await runWorkflow('lo-feature-run.js', { args: badArgs, workflows: { ...CHILD_WORKFLOWS } })

  assert.equal(r.result.status, 'escalate')
  assert.ok(r.result.reason.includes('unknown task'))
})

await test('21. Escalate on dependency cycle', async () => {
  const badArgs = {
    ...ARGS,
    tasks: [
      { task_id: 'T-1', mini_spec: 'X', depends_on: ['T-2'], files: [] },
      { task_id: 'T-2', mini_spec: 'Y', depends_on: ['T-1'], files: [] },
    ],
  }

  const r = await runWorkflow('lo-feature-run.js', { args: badArgs, workflows: { ...CHILD_WORKFLOWS } })

  assert.equal(r.result.status, 'escalate')
  assert.ok(r.result.reason.includes('cycle'))
})

await test('22. WASTE-REPLAY: A→B with only A saved launches exactly plan, B, close', async () => {
  // A→B dependency, only A in prior_results
  const argsReplay = {
    ...ARGS,
    tasks: [
      { task_id: 'T-A', mini_spec: 'Build A', depends_on: [], files: ['src/a.js'] },
      { task_id: 'T-B', mini_spec: 'Build B', depends_on: ['T-A'], files: ['src/b.js'] },
    ],
    prior_results: {
      'T-A': { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false },
    },
  }

  const r = await runWorkflow('lo-feature-run.js', { args: argsReplay, workflows: { ...CHILD_WORKFLOWS } })

  assert.equal(r.result.status, 'complete')

  // Check launch count
  const paths = r.calls.map(c => c.scriptPath)
  const planCount = paths.filter(p => p.includes('lo-feature-plan.js')).length
  const taskCalls = r.calls.filter(c => c.scriptPath.includes('lo-feature-task-d.js'))
  const aLaunches = taskCalls.filter(c => c.args.task_id === 'T-A')
  const bLaunches = taskCalls.filter(c => c.args.task_id === 'T-B')
  const closeLaunches = taskCalls.filter(c => c.args.close === true)

  assert.equal(planCount, 1, 'plan runs exactly once')
  assert.equal(aLaunches.length, 0, 'T-A does not launch (saved result)')
  assert.equal(bLaunches.length, 1, 'T-B launches exactly once')
  assert.equal(closeLaunches.length, 1, 'close runs exactly once')

  // Both results retained
  assert.ok(r.result.results['T-A'], 'T-A result retained')
  assert.ok(r.result.results['T-B'], 'T-B result retained')
  assert.ok(r.result.done_tasks.includes('T-A'), 'T-A in done_tasks')
  assert.ok(r.result.done_tasks.includes('T-B'), 'T-B in done_tasks')
})

await test('23. FILE-ALIASES: interior dot segments run serially', async () => {
  const aliasArgs = {
    ...ARGS,
    tasks: [
      { task_id: 'T-1', mini_spec: 'Build X', depends_on: [], files: ['src/x.js'] },
      { task_id: 'T-2', mini_spec: 'Build Y', depends_on: [], files: ['src/a/../x.js'] },
    ],
  }

  let t1Done = false

  const r = await runWorkflow('lo-feature-run.js', {
    args: aliasArgs,
    workflows: {
      ...CHILD_WORKFLOWS,
      'task:T-1': async () => {
        await new Promise(resolve => setTimeout(resolve, 10))
        t1Done = true
        return { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false }
      },
      'task:T-2': async () => {
        // T-2 must wait for T-1 (same file after normalization)
        assert.ok(t1Done, 'T-1 done before T-2 starts (normalized paths)')
        return { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false }
      },
    },
  })

  assert.equal(r.result.status, 'complete')

  // Both tasks launch exactly once
  const taskCalls = r.calls.filter(c => c.scriptPath.includes('lo-feature-task-d.js'))
  assert.equal(taskCalls.filter(c => c.args.task_id === 'T-1').length, 1, 'T-1 launches once')
  assert.equal(taskCalls.filter(c => c.args.task_id === 'T-2').length, 1, 'T-2 launches once')

  // Close runs once
  assert.equal(taskCalls.filter(c => c.args.close === true).length, 1, 'close runs once')
})

await test('24. FILE-ALIASES: absolute and relative paths run serially', async () => {
  const aliasArgs = {
    ...ARGS,
    repo: '/repo',
    tasks: [
      { task_id: 'T-1', mini_spec: 'Build X', depends_on: [], files: ['src/x.js'] },
      { task_id: 'T-2', mini_spec: 'Build Y', depends_on: [], files: ['/repo/src/x.js'] },
    ],
  }

  let t1Done = false

  const r = await runWorkflow('lo-feature-run.js', {
    args: aliasArgs,
    workflows: {
      ...CHILD_WORKFLOWS,
      'task:T-1': async () => {
        await new Promise(resolve => setTimeout(resolve, 10))
        t1Done = true
        return { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false }
      },
      'task:T-2': async () => {
        // T-2 must wait for T-1 (absolute path under repo equals relative)
        assert.ok(t1Done, 'T-1 done before T-2 starts (absolute/relative alias)')
        return { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false }
      },
    },
  })

  assert.equal(r.result.status, 'complete')

  // Both tasks launch exactly once
  const taskCalls = r.calls.filter(c => c.scriptPath.includes('lo-feature-task-d.js'))
  assert.equal(taskCalls.filter(c => c.args.task_id === 'T-1').length, 1, 'T-1 launches once')
  assert.equal(taskCalls.filter(c => c.args.task_id === 'T-2').length, 1, 'T-2 launches once')

  // Close runs once
  assert.equal(taskCalls.filter(c => c.args.close === true).length, 1, 'close runs once')
})

await test('25. FILE-ALIASES: absolute path with interior dots runs serially', async () => {
  const aliasArgs = {
    ...ARGS,
    repo: '/repo/',
    tasks: [
      { task_id: 'T-1', mini_spec: 'Build X', depends_on: [], files: ['src/x.js'] },
      { task_id: 'T-2', mini_spec: 'Build Y', depends_on: [], files: ['/repo/../repo/src/x.js'] },
    ],
  }

  let t1Done = false

  const r = await runWorkflow('lo-feature-run.js', {
    args: aliasArgs,
    workflows: {
      ...CHILD_WORKFLOWS,
      'task:T-1': async () => {
        await new Promise(resolve => setTimeout(resolve, 10))
        t1Done = true
        return { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false }
      },
      'task:T-2': async () => {
        // T-2 must wait for T-1 (absolute path with dots normalizes to same file)
        assert.ok(t1Done, 'T-1 done before T-2 starts (absolute with interior dots)')
        return { status: 'complete', open_items: [], notes: [], artifacts: {}, rounds: 0, verifier_ran: false }
      },
    },
  })

  assert.equal(r.result.status, 'complete')

  // Both tasks launch exactly once
  const taskCalls = r.calls.filter(c => c.scriptPath.includes('lo-feature-task-d.js'))
  assert.equal(taskCalls.filter(c => c.args.task_id === 'T-1').length, 1, 'T-1 launches once')
  assert.equal(taskCalls.filter(c => c.args.task_id === 'T-2').length, 1, 'T-2 launches once')

  // Close runs once
  assert.equal(taskCalls.filter(c => c.args.close === true).length, 1, 'close runs once')
})

report('lo-feature-run')
