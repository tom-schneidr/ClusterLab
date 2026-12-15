const byId = id => document.getElementById(id)
const key = 'clusterlab.comparison.v1'
const task = byId('task')
const statusLine = byId('status')
let settings
let active
let run = {}

function save() {
  try {
    if (run.task) localStorage.setItem(key, JSON.stringify(run))
    else localStorage.removeItem(key)
  } catch {
    byId('storage').textContent = 'Browser storage unavailable. Copy your work before leaving.'
  }
}

function render() {
  const busy = Boolean(active)
  const demo = run.demo && run.task === task.value
  const stage = !run.draft || task.value !== run.task ? 0 : run.keep || run.revision ? 3 : run.critique ? 2 : 1
  document.querySelectorAll('.steps span').forEach((el, i) => {
    el.classList.toggle('done', i < stage)
    el.classList.toggle('current', i === stage)
    el.textContent = i === 2 && run.keep && stage === 3 ? 'Kept original' : ['Draft', 'Review', 'Revision'][i]
  })
  byId('generate').hidden = !settings.live || demo
  byId('example').hidden = Boolean(demo && run.draft)
  byId('example').classList.toggle('primary', !settings.live || !task.value.trim())
  byId('clear').hidden = !task.value && !run.task
  byId('example').textContent = !settings.live ? 'Run example' : 'Try scripted example'
  if (!settings.live && !run.task) task.value = settings.example
  byId('clear').textContent = settings.live ? 'Clear' : 'Reset'
  document.querySelector('label').textContent = settings.live ? 'What would you like to work on?' : 'Example task'
  task.readOnly = busy || !settings.live
  task.placeholder = settings.live ? 'Paste a task or a set of notes…' : 'Choose Try scripted example below.'
  byId('generate').disabled = busy || !settings.live || !task.value.trim() || (run.demo && task.value === run.task)
  byId('example').disabled = busy
  byId('clear').disabled = busy
  byId('stop').hidden = !busy
  byId('mode').textContent = (run.demo && run.task === task.value) || !settings.live
    ? 'Scripted example · No provider calls' + (settings.live ? ' · Edit the task to use your model.' : ' · Restart without --offline-demo for live tasks.')
    : 'Model · ' + settings.model
  for (const [panel, field] of [['original', 'draft'], ['review', 'critique'], ['result', 'revision']]) {
    byId(panel).hidden = !run[field]
    byId(field).textContent = run[field] || ''
  }
  const next = byId('next')
  next.hidden = busy || !run.draft || run.keep || Boolean(run.revision) || task.value !== run.task || (!settings.live && !run.demo)
  next.textContent = run.critique ? 'Retry revision' : 'Review and revise'
}

async function request(stage) {
  const controller = new AbortController()
  active = controller
  render()
  statusLine.textContent = {work: 'Drafting…', critique: 'Reviewing…', revision: 'Revising…'}[stage]
  try {
    const response = await fetch('/api/compare', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({...run, stage}), signal: controller.signal,
    })
    const data = await response.json()
    if (controller !== active) return
    if (!response.ok) throw new Error(typeof data.detail === 'string' ? data.detail : 'Request failed. Please retry.')
    const field = stage === 'work' ? 'draft' : stage
    run[field] = data.text
    run.keep = Boolean(data.keep)
    save()
    if (stage === 'critique' && !run.keep) return request('revision')
    statusLine.textContent = ''
  } catch (error) {
    if (controller === active) statusLine.textContent = error.message
  } finally {
    if (controller === active) {
      active = null
      render()
    }
  }
}

function start(demo) {
  if (!settings || active) return
  if (demo) task.value = settings.example
  if (!task.value.trim()) return
  run = {task: task.value, demo}
  save()
  request('work')
}

byId('generate').form.onsubmit = event => {
  event.preventDefault()
  if (settings && !byId("generate").disabled) start(false)
}
byId('example').onclick = () => start(true)
byId('next').onclick = () => request(run.critique ? 'revision' : 'critique')
byId('stop').onclick = () => {
  active.abort()
  active = null
  statusLine.textContent = 'Stopped locally. The provider may finish its current request.'
  render()
}
byId('clear').onclick = () => {
  if (!settings) return
  run = {}
  task.value = ''
  statusLine.textContent = ''
  save()
  render()
  task.focus()
}
task.oninput = () => {
  if (!settings) return
  const changed = run.draft && task.value !== run.task
  statusLine.textContent = changed ? 'Previous result below. Generate a draft for the edited task.' : ''
  render()
}
for (const button of document.querySelectorAll('[data-copy]')) {
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(run[button.dataset.copy])
      statusLine.textContent = 'Copied.'
    } catch {
      statusLine.textContent = 'Select the answer and copy it manually.'
    }
  }
}

async function init() {
  settings = await (await fetch('/api/compare')).json()
  try {
    run = JSON.parse(localStorage.getItem(key) || '{}') || {}
  } catch {
    run = {}
  }
  task.value = run.task || ''
  if (run.task && !run.demo && !settings.live) statusLine.textContent = 'Saved live task. Restart in live mode to continue.'
  render()
}
init().catch(() => { statusLine.textContent = 'Cannot connect to ClusterLab. Restart the server and reload.' })
