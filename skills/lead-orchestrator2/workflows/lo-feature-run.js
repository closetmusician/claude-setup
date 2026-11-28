export const meta = {
  name: 'lo-feature-run',
  description: 'Arm D feature runner: plan, all tasks with dependency order, then close. Pauses on failure.',
  whenToUse: 'lead-orchestrator2 feature mode: one launch per feature',
  phases: [
    { title: 'Plan', detail: 'lo-feature-plan.js checks decomposition', model: 'opus' },
    { title: 'Tasks', detail: 'lo-feature-task-d.js per task, respecting dependencies', model: 'sonnet' },
    { title: 'Close', detail: 'lo-feature-task-d.js with close: true', model: 'sonnet' },
  ],
}
// ABOUTME: Workflow for lead-orchestrator2 feature mode: runs plan, tasks and close from one launch.
// ABOUTME: Pauses on any failure (plan fix, task partial/escalate, infra). Saves work as it goes.
// ABOUTME: Resume via prior_results (finished tasks) and attempt (retry with changed prompt).
// ABOUTME: No bookkeeping agent. Spec: qa/FEAT-LO2-FEATURE-RUN/requirements.md (REQ-01..13).
// NOTE: every agent call in child workflows names its model inline; this parent makes no agent calls.

const STR = { type: 'string' }
const INT = { type: 'integer' }
const ARR_STR = { type: 'array', items: STR }

// ---- Arguments ---------------------------------------------------------------------------
const A = args || {}
const REQUIRED = ['repo', 'feat_id', 'spec_path', 'requirements', 'design', 'run_dir', 'base_ref', 'test_env', 'golden_ref', 'codex']
const missing = REQUIRED.filter((k) => typeof A[k] !== 'string' || !A[k].trim())
const tasks = Array.isArray(A.tasks) ? A.tasks : []
if (!tasks.length) missing.push('tasks (non-empty array)')
if (missing.length) {
  return { status: 'escalate', reason: `missing required args: ${missing.join(', ')}`, done_tasks: [], results: {} }
}

// Validate task structure
for (const t of tasks) {
  if (!t || typeof t.task_id !== 'string' || !t.task_id.trim()) {
    return { status: 'escalate', reason: `task missing task_id: ${JSON.stringify(t)}`, done_tasks: [], results: {} }
  }
  if (typeof t.mini_spec !== 'string' || !t.mini_spec.trim()) {
    return { status: 'escalate', reason: `task ${t.task_id} missing mini_spec`, done_tasks: [], results: {} }
  }
  if (!Array.isArray(t.depends_on)) {
    return { status: 'escalate', reason: `task ${t.task_id} depends_on must be array`, done_tasks: [], results: {} }
  }
  if (!Array.isArray(t.files)) {
    return { status: 'escalate', reason: `task ${t.task_id} files must be array`, done_tasks: [], results: {} }
  }
}

// Check for unique task ids
const task_ids = tasks.map(t => t.task_id)
const seen = new Set()
for (const id of task_ids) {
  if (seen.has(id)) {
    return { status: 'escalate', reason: `duplicate task_id: ${id}`, done_tasks: [], results: {} }
  }
  seen.add(id)
}

// Check for unknown dependencies and cycles
const id_set = new Set(task_ids)
for (const t of tasks) {
  for (const dep of t.depends_on) {
    if (!id_set.has(dep)) {
      return { status: 'escalate', reason: `task ${t.task_id} depends on unknown task ${dep}`, done_tasks: [], results: {} }
    }
  }
}

// Cycle detection (simple DFS)
const adj = {}
for (const t of tasks) adj[t.task_id] = t.depends_on
function hasCycle() {
  const visiting = new Set()
  const visited = new Set()
  function dfs(id) {
    if (visiting.has(id)) return true
    if (visited.has(id)) return false
    visiting.add(id)
    for (const dep of adj[id] || []) {
      if (dfs(dep)) return true
    }
    visiting.delete(id)
    visited.add(id)
    return false
  }
  for (const id of task_ids) {
    if (dfs(id)) return true
  }
  return false
}
if (hasCycle()) {
  return { status: 'escalate', reason: 'task dependencies contain a cycle', done_tasks: [], results: {} }
}

const prior_results = A.prior_results || {}
const close_attempt = A.close_attempt || 1

// Purpose: normalize repo path by removing trailing slash and resolving dot segments.
// Usage:   normRepo('/repo/')  -> '/repo'
// Gotchas: preserves root '/', resolves '..' and '.' segments.
function normRepo(repo) {
  if (!repo) return ''
  // Normalize separators
  let p = repo.replace(/\/+/g, '/')
  // Remove trailing slash (but keep root /)
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1)
  // Resolve . and .. segments
  const parts = p.split('/').filter(part => part && part !== '.')
  const result = []
  for (const part of parts) {
    if (part === '..') {
      if (result.length > 0 && result[result.length - 1] !== '..') {
        result.pop()
      } else if (!p.startsWith('/')) {
        result.push(part)
      }
    } else {
      result.push(part)
    }
  }
  return p.startsWith('/') ? '/' + result.join('/') : result.join('/')
}

// Purpose: normalize a file path to repo-relative form for comparison.
// Usage:   normPath('/repo/src/x.js', '/repo')
// Gotchas: handles absolute and relative paths, resolves dot segments, treats absolute paths under repo same as relative.
function normPath(p, repo) {
  if (!p) return ''

  // Normalize repo first
  const normalizedRepo = normRepo(repo)

  // Handle absolute path under repo
  let rel = p
  if (p.startsWith('/')) {
    // Normalize the absolute path first (resolve dot segments)
    const normalizedAbsPath = normRepo(p)

    // Check if normalized absolute path is under normalized repo (directory boundary check)
    if (normalizedAbsPath === normalizedRepo || normalizedAbsPath.startsWith(normalizedRepo + '/')) {
      rel = normalizedAbsPath.slice(normalizedRepo.length + 1)
    } else {
      // Absolute path not under repo, keep as is
      rel = normalizedAbsPath
    }
  }

  // Normalize separators
  rel = rel.replace(/\/+/g, '/')

  // Remove leading ./
  while (rel.startsWith('./')) rel = rel.slice(2)

  // Resolve . and .. segments
  const parts = rel.split('/').filter(part => part && part !== '.')
  const result = []
  for (const part of parts) {
    if (part === '..') {
      if (result.length > 0) {
        result.pop()
      }
    } else {
      result.push(part)
    }
  }
  rel = result.join('/')

  // Remove trailing /
  if (rel.endsWith('/')) rel = rel.slice(0, -1)

  return rel
}

// Purpose: build file reservation index for exclusion scheduling.
// Usage:   const fileIndex = buildFileIndex(tasks, A.repo)
// Gotchas: maps normalized path to array of task ids that declare it.
function buildFileIndex(tasks, repo) {
  const index = {}
  for (const t of tasks) {
    for (const f of t.files || []) {
      const nf = normPath(f, repo)
      if (nf) {
        index[nf] = index[nf] || []
        index[nf].push(t.task_id)
      }
    }
  }
  return index
}

// ---- Plan check --------------------------------------------------------------------------
phase('Plan')
log(`${A.feat_id}: plan check starting`)
const planArgs = {
  repo: A.repo,
  feat_id: A.feat_id,
  spec_path: A.spec_path,
  run_dir: A.run_dir,
  tasks: tasks.map(t => ({ task_id: t.task_id, mini_spec: t.mini_spec })),
}
let planResult
try {
  planResult = await workflow({ scriptPath: `${A.run_dir}/lo-feature-plan.js` }, planArgs)
  log(`${A.feat_id}: plan check ${planResult?.status || 'null'}`)
} catch (err) {
  log(`${A.feat_id}: plan check threw: ${err.message || err}`)
  return {
    status: 'paused',
    paused_at: 'plan',
    reason: `plan check threw: ${err.message || err}`,
    kind: 'infra',
    done_tasks: [],
    results: {},
    next_action: `Check the plan agent transcript, fix the cause, then Workflow({scriptPath: '${A.run_dir}/lo-feature-run.js', resumeFromRunId: '<runId from /workflows>', args: <same feature args>})`,
    close: 'close not run yet',
  }
}

if (!planResult) {
  return {
    status: 'paused',
    paused_at: 'plan',
    reason: 'plan check returned null',
    done_tasks: [],
    results: {},
    next_action: `Workflow({scriptPath: '${A.run_dir}/lo-feature-run.js', resumeFromRunId: '<runId from /workflows>', args: <same feature args>})`,
    close: 'close not run yet',
  }
}
if (planResult.status === 'fix') {
  return {
    status: 'paused',
    paused_at: 'plan',
    reason: planResult.reason || 'plan check returned fix',
    done_tasks: [],
    results: {},
    plan_result: planResult,
    next_action: `Fix the unmapped requirements in ${planResult.path || 'feature-map.md'}, then Workflow({scriptPath: '${A.run_dir}/lo-feature-run.js', resumeFromRunId: '<runId from /workflows>', args: <same feature args>})`,
    close: 'close not run yet',
  }
}
if (planResult.status !== 'complete' || planResult.kind === 'infra') {
  const reason = planResult.reason || `plan check returned status ${planResult.status || 'unknown'}`
  return {
    status: 'paused',
    paused_at: 'plan',
    reason,
    kind: planResult.kind === 'infra' ? 'infra' : undefined,
    done_tasks: [],
    results: {},
    plan_result: planResult,
    next_action: `Check the plan agent transcript, fix the cause, then Workflow({scriptPath: '${A.run_dir}/lo-feature-run.js', resumeFromRunId: '<runId from /workflows>', args: <same feature args>})`,
    close: 'close not run yet',
  }
}

// Extract plan data with validation
const feature_reqs = Array.isArray(planResult.feature_reqs) ? planResult.feature_reqs : []
const task_req_maps = planResult.task_req_maps || {}
const unmapped = Array.isArray(planResult.unmapped) ? planResult.unmapped : []
if (!feature_reqs.length) {
  return {
    status: 'paused',
    paused_at: 'plan',
    reason: 'plan result has no feature_reqs',
    done_tasks: [],
    results: {},
    plan_result: planResult,
    next_action: `Check ${planResult.path}, then Workflow({scriptPath: '${A.run_dir}/lo-feature-run.js', resumeFromRunId: '<runId from /workflows>', args: <same feature args>})`,
    close: 'close not run yet',
  }
}

// ---- Scheduler ---------------------------------------------------------------------------
phase('Tasks')

// Build dependency and file indexes
const depCount = {}
const reverseDeps = {}
for (const t of tasks) {
  depCount[t.task_id] = t.depends_on.length
  reverseDeps[t.task_id] = []
}
for (const t of tasks) {
  for (const dep of t.depends_on) {
    reverseDeps[dep].push(t.task_id)
  }
}

const fileIndex = buildFileIndex(tasks, A.repo)
const fileReservations = {} // normalized path -> task_id currently holding it
const fileWaiters = {} // normalized path -> Set of task_ids waiting for it

// Task state
const taskMap = {}
const taskPositions = {} // task_id -> 1-indexed position
for (let i = 0; i < tasks.length; i++) {
  const t = tasks[i]
  taskMap[t.task_id] = t
  taskPositions[t.task_id] = i + 1
}
const results = {}
const done_tasks = new Set()
const readyQueue = []
const readySet = new Set() // Track readyQueue membership
const running = new Set()
let stopFlag = false
let firstFailure = null

// Completion event queue
const completionQueue = []
let completionConsumer = null

function enqueueCompletion(task_id, result) {
  completionQueue.push({ task_id, result })
  if (completionConsumer) {
    const resolve = completionConsumer
    completionConsumer = null
    resolve()
  }
}

function waitForCompletion() {
  if (completionQueue.length) return Promise.resolve()
  return new Promise(resolve => { completionConsumer = resolve })
}

// Purpose: check if a task is ready to run (all deps complete, files available).
// Usage:   if (isReady(task_id)) { ... }
// Gotchas: a task is ready only when all deps are in done_tasks and all its files are free.
function isReady(task_id) {
  const t = taskMap[task_id]
  for (const dep of t.depends_on) {
    if (!done_tasks.has(dep)) return false
  }
  for (const f of t.files || []) {
    const nf = normPath(f, A.repo)
    if (nf && fileReservations[nf] && fileReservations[nf] !== task_id) return false
  }
  return true
}

// Purpose: reserve files for a task.
// Usage:   reserveFiles(task_id)
// Gotchas: assumes the task is ready; updates fileReservations.
function reserveFiles(task_id) {
  const t = taskMap[task_id]
  for (const f of t.files || []) {
    const nf = normPath(f, A.repo)
    if (nf) fileReservations[nf] = task_id
  }
}

// Purpose: release files and wake waiters.
// Usage:   releaseFiles(task_id)
// Gotchas: updates readyQueue if any waiter becomes ready, removes settled waiters.
function releaseFiles(task_id) {
  const t = taskMap[task_id]
  for (const f of t.files || []) {
    const nf = normPath(f, A.repo)
    if (nf && fileReservations[nf] === task_id) {
      delete fileReservations[nf]
      // Wake waiters for this file
      const waiters = fileWaiters[nf]
      if (waiters) {
        for (const waiter of waiters) {
          if (results[waiter]) {
            waiters.delete(waiter) // Remove settled waiter
          } else if (!readySet.has(waiter) && !running.has(waiter) && isReady(waiter)) {
            readyQueue.push(waiter)
            readySet.add(waiter)
          }
        }
      }
    }
  }
}

// Purpose: decrement dependency count and add to ready queue if ready.
// Usage:   releaseDependants(task_id)
// Gotchas: only called when a task completes successfully.
function releaseDependants(task_id) {
  for (const child of reverseDeps[task_id] || []) {
    depCount[child]--
    if (depCount[child] === 0 && !readySet.has(child) && !running.has(child) && !results[child]) {
      if (isReady(child)) {
        readyQueue.push(child)
        readySet.add(child)
      } else {
        // Task is waiting for files
        const t = taskMap[child]
        for (const f of t.files || []) {
          const nf = normPath(f, A.repo)
          if (nf && fileReservations[nf]) {
            fileWaiters[nf] = fileWaiters[nf] || new Set()
            fileWaiters[nf].add(child)
          }
        }
      }
    }
  }
}

// Purpose: launch one task.
// Usage:   launchTask(task_id, n)
// Gotchas: n is the stable position (1-indexed) in the input list.
async function launchTask(task_id, n) {
  const t = taskMap[task_id]
  const attempt = t.attempt || 1
  const task_label_base = t.task_label || task_id

  // Build task_label: short, with attempt suffix only
  const task_label = attempt > 1 ? `${task_label_base} Attempt ${attempt}.` : task_label_base

  const req_map = task_req_maps[task_id]
  const req_ids = t.req_ids || req_map?.requirements?.map(r => r.req_id) || []

  log(`Task ${n} of ${tasks.length} started: ${task_id} ${task_label_base}`)

  const taskArgs = {
    repo: A.repo,
    feat_id: A.feat_id,
    task_id,
    task_label,
    mini_spec: t.mini_spec,
    req_ids,
    requirements: A.requirements,
    design: A.design,
    run_dir: `${A.run_dir}/${task_id}`,
    base_ref: A.base_ref,
    test_env: A.test_env,
    golden_ref: A.golden_ref,
    codex: A.codex,
  }

  // Per-task suite/smoke override feature defaults
  if (t.suite_cmd) taskArgs.suite_cmd = t.suite_cmd
  if (t.smoke_cmd) taskArgs.smoke_cmd = t.smoke_cmd
  if (A.suite_cmd && !t.suite_cmd) taskArgs.suite_cmd = A.suite_cmd
  if (A.smoke_cmd && !t.smoke_cmd) taskArgs.smoke_cmd = A.smoke_cmd

  const result = await workflow({ scriptPath: `${A.run_dir}/lo-feature-task-d.js` }, taskArgs)

  return { task_id, n, task_label_base, result }
}

// Initialize: restore all saved results first, then enqueue unfinished tasks
// Step 1: restore all saved complete results
for (const task_id of task_ids) {
  const prior = prior_results[task_id]
  if (prior && prior.status === 'complete' && prior.kind !== 'infra') {
    // Task already done
    results[task_id] = prior
    done_tasks.add(task_id)
    log(`Task ${taskPositions[task_id]} of ${tasks.length} complete (saved result): ${task_id}`)
  }
}

// Step 2: release dependants of saved results
for (const task_id of done_tasks) {
  releaseDependants(task_id)
}

// Step 3: enqueue initial ready tasks (not already queued, running or in results)
for (const task_id of task_ids) {
  if (!results[task_id] && !readySet.has(task_id) && !running.has(task_id) && depCount[task_id] === 0 && isReady(task_id)) {
    readyQueue.push(task_id)
    readySet.add(task_id)
  }
}

// Main scheduler loop
while (readyQueue.length || running.size) {
  // If stopped and nothing running, discard pending launches and exit
  if (stopFlag && running.size === 0) {
    readyQueue.length = 0
    break
  }

  // Launch all ready tasks
  while (readyQueue.length && !stopFlag) {
    const task_id = readyQueue.shift()
    readySet.delete(task_id)

    // Skip if already running or completed
    if (running.has(task_id) || results[task_id]) {
      continue
    }

    // Check isReady again (files may be reserved now)
    if (!isReady(task_id)) {
      // Files are reserved, add to file waiters
      const t = taskMap[task_id]
      for (const f of t.files || []) {
        const nf = normPath(f, A.repo)
        if (nf && fileReservations[nf]) {
          fileWaiters[nf] = fileWaiters[nf] || new Set()
          fileWaiters[nf].add(task_id)
        }
      }
      continue
    }

    const n = taskPositions[task_id]
    reserveFiles(task_id)
    running.add(task_id)

    launchTask(task_id, n).then(({ task_id, n, task_label_base, result }) => {
      running.delete(task_id)
      results[task_id] = result

      // Determine status
      const isComplete = result && result.status === 'complete' && result.kind !== 'infra'
      const isInfra = !result || result.kind === 'infra'
      const isFailed = result && (result.status === 'partial' || result.status === 'escalate') && result.kind !== 'infra'

      // Count serious defects (P0/P1) for complete tasks
      let seriousCount = 0
      let reasonSuffix = ''
      if (isComplete) {
        // Complete task guarantees no open P0/P1
        seriousCount = 0
      } else if (result) {
        // Extract reason for non-complete
        const reason = result.reason || (result.open_items && result.open_items[0]) || `status ${result.status}`
        reasonSuffix = `, reason: ${reason}`
        seriousCount = 'unknown'
      } else {
        reasonSuffix = ', reason: task returned null'
        seriousCount = 'unknown'
      }

      const statusText = result?.status || 'null'
      const defectText = isComplete ? `, ${seriousCount} serious defects open` : (seriousCount === 'unknown' ? `, unknown serious defects open` : ``)
      log(`Task ${n} of ${tasks.length} ${statusText}: ${task_id}${defectText}${reasonSuffix}`)

      releaseFiles(task_id)

      if (isComplete) {
        done_tasks.add(task_id)
        releaseDependants(task_id)
      } else {
        // Failure: set stop flag and record first failure
        if (!firstFailure) {
          firstFailure = {
            paused_at: `task ${task_id}`,
            reason: result?.reason || (result?.open_items && result.open_items[0]) || `task ${task_id} returned ${statusText}`,
            kind: isInfra ? 'infra' : undefined,
          }
        } else if (isInfra && !firstFailure.kind) {
          // Track infra observed during drain
          firstFailure.kind = 'infra'
        }
        stopFlag = true
      }

      enqueueCompletion(task_id, result)
    }).catch(err => {
      // Normalize rejection into infra failure
      running.delete(task_id)
      const infraResult = { status: 'escalate', kind: 'infra', reason: `task ${task_id} threw: ${err.message || err}`, stage: 'task' }
      results[task_id] = infraResult

      log(`Task ${n} of ${tasks.length} escalate: ${task_id}, unknown serious defects open, reason: ${infraResult.reason}`)

      releaseFiles(task_id)

      if (!firstFailure) {
        firstFailure = {
          paused_at: `task ${task_id}`,
          reason: infraResult.reason,
          kind: 'infra',
        }
      } else if (!firstFailure.kind) {
        // Track infra observed during drain
        firstFailure.kind = 'infra'
      }
      stopFlag = true

      enqueueCompletion(task_id, infraResult)
    })
  }

  // Wait for at least one task to complete
  if (running.size) {
    await waitForCompletion()
    // Process all queued completions
    while (completionQueue.length) {
      completionQueue.shift() // Just drain the queue
    }
  }
}

// If we stopped early, return paused
if (stopFlag || done_tasks.size < tasks.length) {
  log(`${A.feat_id}: paused at ${firstFailure?.paused_at || 'unknown'}, ${done_tasks.size} of ${tasks.length} tasks complete`)

  // Find the paused task id from firstFailure
  const pausedTaskId = firstFailure?.paused_at?.match(/task (.+)/)?.[1]
  const attemptNote = pausedTaskId ? ` and attempt+1 for ${pausedTaskId}` : ''

  const pausedResult = {
    status: 'paused',
    paused_at: firstFailure?.paused_at || 'unknown',
    reason: firstFailure?.reason || 'some tasks did not complete',
    done_tasks: Array.from(done_tasks),
    results,
    next_action: `Fix the cause, then Workflow({scriptPath: '${A.run_dir}/lo-feature-run.js', resumeFromRunId: '<runId from /workflows>', args: <with prior_results from done_tasks${attemptNote}>})`,
    close: 'close not run yet',
  }
  if (firstFailure?.kind === 'infra') pausedResult.kind = 'infra'
  return pausedResult
}

// ---- Close -------------------------------------------------------------------------------
phase('Close')
log(`${A.feat_id}: close starting`)

const close_label_base = `${A.feat_id} feature close`
const close_label = close_attempt > 1 ? `${close_label_base} Attempt ${close_attempt}.` : close_label_base

const closeArgs = {
  repo: A.repo,
  feat_id: A.feat_id,
  task_id: 'T-ALL',
  task_label: close_label,
  mini_spec: '',
  req_ids: feature_reqs.map(r => r.req_id).concat(unmapped.map(q => q.req_id)),
  requirements: A.requirements,
  design: A.design,
  run_dir: `${A.run_dir}/close`,
  base_ref: A.base_ref,
  test_env: A.test_env,
  golden_ref: A.golden_ref,
  codex: A.codex,
  close: true,
}

if (A.close_suite_cmd) closeArgs.suite_cmd = A.close_suite_cmd
else if (A.suite_cmd) closeArgs.suite_cmd = A.suite_cmd

let closeResult
try {
  closeResult = await workflow({ scriptPath: `${A.run_dir}/lo-feature-task-d.js` }, closeArgs)
  log(`${A.feat_id}: close ${closeResult?.status || 'null'}`)
} catch (err) {
  log(`${A.feat_id}: close threw: ${err.message || err}`)
  return {
    status: 'paused',
    paused_at: 'close',
    reason: `close threw: ${err.message || err}`,
    kind: 'infra',
    done_tasks: Array.from(done_tasks),
    results,
    close_result: null,
    close_attempted: true,
    next_action: `Check the close agent transcript, fix the cause, then Workflow({scriptPath: '${A.run_dir}/lo-feature-run.js', resumeFromRunId: '<runId from /workflows>', args: <with prior_results for all tasks and close_attempt ${close_attempt + 1}>})`,
    close: 'close not run yet to a pass: the close ran and failed, see close_result',
  }
}

if (!closeResult) {
  return {
    status: 'paused',
    paused_at: 'close',
    reason: 'close returned null',
    done_tasks: Array.from(done_tasks),
    results,
    close_result: null,
    close_attempted: true,
    next_action: `Check the close agent transcript, fix the cause, then Workflow({scriptPath: '${A.run_dir}/lo-feature-run.js', resumeFromRunId: '<runId from /workflows>', args: <with prior_results for all tasks and close_attempt ${close_attempt + 1}>})`,
    close: 'close not run yet to a pass: the close ran and failed, see close_result',
  }
}

if (closeResult.status !== 'complete' || closeResult.kind === 'infra') {
  const reason = closeResult.reason || (closeResult.open_items && closeResult.open_items[0]) || `close returned status ${closeResult.status}`
  const result = {
    status: 'paused',
    paused_at: 'close',
    reason,
    done_tasks: Array.from(done_tasks),
    results,
    close_result: closeResult,
    close_attempted: true,
    next_action: `Fix the close failure, then Workflow({scriptPath: '${A.run_dir}/lo-feature-run.js', resumeFromRunId: '<runId from /workflows>', args: <with prior_results for all tasks and close_attempt ${close_attempt + 1}>})`,
    close: 'close not run yet to a pass: the close ran and failed, see close_result',
  }
  if (closeResult.kind === 'infra') result.kind = 'infra'
  return result
}

// Success
return {
  status: 'complete',
  done_tasks: Array.from(done_tasks),
  results,
  plan_result: planResult,
  close_result: closeResult,
}
