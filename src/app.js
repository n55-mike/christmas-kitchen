import { DAYS, defaultSettings, holdItems, preflight, prepTasks, minute } from '../data/schedule.js'
import { copy, freshState, loadState, writeState, makeBackup, parseBackup, importState } from './state.js'
import { plan, validateSettings } from './planner.js'
import { countdown, durationText, londonInstant, londonParts, simulatedNow, validTime } from './clock.js'
import { coreReady, finishBlockers, startBlockers, prepBlockers, prepById, tickTimers, timerAction, alertsDue, scheduleReminder, holdDishes, unsettledLow } from './kitchen.js'
import { unlockAlerts, playAlert, testAlert, keepAwake } from './alerts.js'
import {
  escape, button, todayView, taskGroups, taskAction, recipesView, recipeResults, shoppingView, settingsView,
  taskDialog, holdDialog, lowHoldDialog, timersDialog, printView, prepRemaining, timeOf, slotTime
} from './view.js'

const $ = selector => document.querySelector(selector)
const dialog = $('#dialog')
const main = $('#main')
let namespace = 'live'
let state
let schedule
let storage
try { storage = window.localStorage } catch { storage = null }
let storageError = ''
let wakeStatus = 'Keep awake is off.'
let tab = 'today'
let recipeSearch = ''
let browsedDay = null
let focusedPrep = null
let evePreviewAt = null
let lastRenderKey = ''
let scheduleMinute = null
let trackerKey = ''
let imported = null
let toastTimeout
let lastTick = null
let deferredNotice = null
let workerReady = false
let workerWaiting = false

function getNow() { return state.sim ? simulatedNow(state.sim) : Date.now() }
const uid = () => globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
const currentDay = now => {
  const date = londonParts(now).date
  return browsedDay ?? (date >= state.settings.date ? state.settings.date : date >= DAYS[1] ? DAYS[1] : DAYS[0])
}
const voices = () => window.speechSynthesis?.getVoices?.() ?? []

function load() {
  const loaded = loadState(storage,namespace)
  state = loaded.state
  storageError = loaded.error
  lastTick = null
  deferredNotice = null
  browsedDay = null
  focusedPrep = null
  evePreviewAt = null
  recipeSearch = ''
  lastRenderKey = ''
  recompute()
}
function recompute() {
  const now = getNow()
  const date = londonParts(now).date
  schedule = plan(state,state.tasks.D40?.actualFinish ?? (date === state.settings.date ? now : null))
  scheduleMinute = Math.floor(now / 60000)
}
function persist() {
  storageError = writeState(storage,namespace,state)
  showConnection()
}
function showConnection() {
  $('#connection').textContent = storageError || [
    navigator.onLine ? 'Online' : 'Offline',
    workerReady ? 'Offline cache ready' : 'Offline cache pending',
    workerWaiting ? 'Update available on next launch' : ''
  ].filter(Boolean).join(' · ')
}
function announce(message) { $('#announcement').textContent = message }
function notice(message) {
  clearTimeout(toastTimeout)
  if (dialog.open) {
    const box = $('#dialog-message')
    box.textContent = message
    box.hidden = false
  } else {
    $('#toast').textContent = message
    $('#toast').hidden = false
    toastTimeout = setTimeout(() => { $('#toast').hidden = true },5000)
  }
  announce(message)
}

function stateChanged(redraw = true) {
  recompute()
  persist()
  if (redraw) render(true)
  tick()
}

function recordSettings(label,update) {
  const before = copy(state.settings)
  const original = schedule
  update(state.settings)
  const startedFieldGroups = [
    ['D01',['porkHigh','porkLow','porkHighMin']],['D05',['beefHigh','beefLow','beefHighMin']],
    ['D32',['yorkTemp','yorkTransition']],['D37',['yorkMin','yorkMax']],
    ['DPIGPRE',['pigTemp','pigPreheat']],['DPIGLOAD',['pigMinutes']],
    ['D22',['guests','potatoKitKg']]
  ]
  for (const [task,fields] of startedFieldGroups) {
    if (state.tasks[task]?.actualStart != null && fields.some(field => state.settings[field] !== before[field])) {
      state.settings = before
      notice(task + ' has started. Its active appliance profile is fixed.')
      return false
    }
  }
  if (!validateSettings(state.settings)) {
    state.settings = before
    notice('Enter a valid serving date and UK time.')
    return false
  }
  const next = plan(state,londonParts(getNow()).date === state.settings.date ? getNow() : null)
  const diff = {}
  for (const task of next.tasks) {
    const prior = original.byId[task.id]
    if (prior && (prior.start !== task.start || prior.end !== task.end)) diff[task.id] = [prior.start,prior.end,task.start,task.end]
  }
  if (JSON.stringify(before) !== JSON.stringify(state.settings)) {
    state.history.push({ label,before,diff,at:getNow() })
    state.history = state.history.slice(-40)
  }
  stateChanged()
  return true
}

function setWake(text) {
  wakeStatus = text
  if ($('#wake-status')) $('#wake-status').textContent = text
}

function render(force = false) {
  const now = getNow()
  const day = currentDay(now)
  const route = location.hash.slice(1)
  if (/^(today|recipes|shopping|settings)(\/|$)/.test(route)) tab = route.split('/')[0]
  const groups = tab === 'today' && day === state.settings.date ? taskGroups(state,schedule,now) : null
  const groupKey = groups
    ? JSON.stringify(groups,(_,value) => {
      if (value && typeof value === 'object' && 'instructions' in value) return [value.id,value.start,value.status,value.blockers]
      return value
    }) : ''
  const prepDate = day === DAYS[1] ? londonParts(now).date : ''
  if (evePreviewAt != null && londonParts(evePreviewAt).date !== londonParts(now).date) evePreviewAt = null
  const renderKey = [tab,day,groupKey,route,prepDate].join('|')
  if (!force && renderKey === lastRenderKey) return
  lastRenderKey = renderKey
  for (const link of document.querySelectorAll('[data-tab]')) {
    if (link.dataset.tab === tab) link.setAttribute('aria-current','page')
    else link.removeAttribute('aria-current')
  }
  const previouslyFocused = document.activeElement
  const focusMatch = main.contains(previouslyFocused)
    ? [previouslyFocused.dataset.action,previouslyFocused.dataset.id,previouslyFocused.dataset.date] : []
  const oldDetails = new Set([...main.querySelectorAll('details[open][id]')].map(item => item.id))
  main.innerHTML = ({
    today:() => todayView(state,schedule,now,day,groups,evePreviewAt),
    recipes:() => recipesView(state,recipeSearch,route.split('/')[1]),
    shopping:() => shoppingView(state),
    settings:() => settingsView(state,schedule,namespace,wakeStatus,voices())
  })[tab]()
  for (const item of main.querySelectorAll('details[id]')) if (oldDetails.has(item.id)) item.open = true
  if (focusMatch[0]) {
    const [action,id,date] = focusMatch
    const sameControl = [...main.querySelectorAll('[data-action]')].find(item =>
      item.dataset.action === action && item.dataset.id === id && item.dataset.date === date)
    sameControl?.focus({ preventScroll:true })
  }
  if (tab === 'today' && focusedPrep) {
    const target = document.getElementById('prep-' + focusedPrep)
    if (target) {
      target.open = true
      target.scrollIntoView({ block:'center' })
      target.querySelector('summary')?.focus({ preventScroll:true })
      focusedPrep = null
    }
  }
  $('#mode-banner').hidden = namespace !== 'test'
  if (namespace === 'test' && !$('#mode-banner').innerHTML) {
    $('#mode-banner').innerHTML = `<div><strong>Test mode</strong><span id="test-clock"></span>${button('sim-clock','Change clock','','button small')}${button('toggle-test','Return to live','','button small')}</div>`
  }
  showConnection()
}

function taskTimeAlerts(now) {
  const eventStart = schedule.midnight
  const dayMatches = londonParts(now).date === state.settings.date
  const previousWasEvent = lastTick != null && londonParts(lastTick).date === state.settings.date
  const items = []
  if (dayMatches || previousWasEvent) {
    for (const task of schedule.tasks) {
      if (!['pending','active'].includes(task.status)) continue
      const at = eventStart + task.dueMinute * 60000
      const ready = !startBlockers(task,state,schedule,now).length
      if (task.status === 'pending' && (!state.tasks[task.id]?.deferredUntil || now >= state.tasks[task.id].deferredUntil)) {
        items.push({ id:'due-' + task.id,at,label:task.title + ' at ' + timeOf(at) + (ready ? '' : '. Prerequisite checks are pending') })
      }
    }
  }
  for (const [id,reminder] of Object.entries(state.reminders)) {
    if (!reminder.done && !reminder.reason) items.push({ id,at:reminder.due,label:reminder.title + ' at ' + timeOf(reminder.due) })
  }
  for (const [id,timer] of Object.entries(state.timers)) {
    if (timer.status === 'expired') items.push({ id:'timer-' + id + '-' + timer.expiry,at:timer.expiry,label:timer.name + ' timer finished' })
  }
  return items
}

function tick(resume = false) {
  const now = getNow()
  const minuteKey = Math.floor(now / 60000)
  if (minuteKey !== scheduleMinute) recompute()
  const expired = tickTimers(state,now)
  if (!document.hidden) {
    const items = taskTimeAlerts(now)
    for (const key of ['BEEF','PORK']) {
      const timer = state.timers['probe-' + key]
      if (timer?.status === 'expired' && !state.tasks[holdItems[key].from]?.actualFinish) {
        addTimer(timer.name,15,now,'probe-' + key)
      }
    }
    const due = alertsDue(state,items,now)
    if (due.length || expired.length) persist()
    if (due.length) {
      const summary = due.length > 1 ? due.length + ' kitchen alerts are due. Check the agenda and timers.' : due[0].label + '.'
      playAlert(state.settings,summary)
      if (resume || !dialog.open) notice(summary)
      else {
        deferredNotice = summary
        announce(summary)
      }
    }
  } else if (expired.length) persist()
  lastTick = now
  if (!dialog.open && tab === 'today') render()
  const counted = countdown(now,schedule.target,state.tasks.D40?.actualFinish)
  if ($('#countdown')) $('#countdown').textContent = counted.value
  if ($('#countdown-label')) $('#countdown-label').textContent = counted.label
  const prepClock = $('[data-prep-finish]')
  if (prepClock) prepClock.textContent = prepRemaining(Number(prepClock.dataset.prepFinish),now)
  if ($('#test-clock')) $('#test-clock').textContent = londonParts(now).date + ' · ' + londonParts(now).time + ' · ' + state.sim?.speed + '×'
  for (const node of document.querySelectorAll('[data-elapsed]')) {
    node.textContent = durationText((now - Number(node.dataset.elapsed)) / 1000)
  }
  for (const node of document.querySelectorAll('[data-timer-id]')) {
    const timer = state.timers[node.dataset.timerId]
    if (timer) node.textContent = timer.status === 'expired' ? 'Time’s up' : durationText(Math.ceil((timer.status === 'paused' ? timer.remaining : timer.expiry - now) / 1000))
  }
  const active = Object.values(state.timers).filter(timer => timer.status !== 'cancelled' && timer.status !== 'expired').length
  $('#timer-count').hidden = !active
  $('#timer-count').textContent = String(active)
  const key = tab + '|' + currentDay(now) + '|' + (tab === 'today' && currentDay(now) === state.settings.date
    ? JSON.stringify(Object.fromEntries(Object.entries(taskGroups(state,schedule,now)).map(([name,items]) => [name,items.length]))) : '')
  if (trackerKey !== key && tab === 'today' && currentDay(now) === state.settings.date) {
    const { due,overdue,cooking } = taskGroups(state,schedule,now)
    if (due.length || overdue.length || cooking.length) announce(due.length + ' due, ' + overdue.length + ' overdue, ' + cooking.length + ' active.')
  }
  trackerKey = key
}

function showDialog(title,body) {
  dialog.innerHTML = '<div class="dialog-header"><h2 id="dialog-title">' + escape(title) + '</h2>'
    + '<button type="button" class="close" data-action="close" aria-label="Close">×</button></div>'
    + '<div class="dialog-content"><div id="dialog-message" role="status" hidden></div>' + body + '</div>'
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}
function openTask(id) {
  const task = schedule.byId[id]
  if (task) showDialog(task.title,taskDialog(task,state,schedule,getNow()),'task:' + id)
}
function openTimers() { showDialog('Kitchen timers',timersDialog(state,getNow()),'timers') }
function closeDialog() { if (dialog.open) dialog.close() }
function navigate(next) {
  if (location.hash !== '#' + next) location.hash = next
  else render(true)
}
function addTimer(name,minutes,start = getNow(),key = uid()) {
  const period = minutes * 60000
  state.timers[key] = { name:name.slice(0,120),status:'running',expiry:start + period,remaining:period }
}

function timerForTask(task,stamp,event) {
  const timers = {
    D01:[30,'Oven A preheat','start'],D03:[state.settings.porkHighMin,'Porchetta high roast','finish'],
    D05:[25,'Oven B preheat','start'],D07:[state.settings.beefHighMin,'Beef high roast','finish'],
    DREHEAT:[30,'Check the roast potatoes','finish'],D21:[25,'Beef minimum rest','finish'],
    D22:[15,'Oven B for both trays','start'],
    D24R:[Array.isArray(task.passiveDurationMin) ? 35 : task.passiveDurationMin,'Check roast roots','finish'],
    D25:[20,'Pork minimum rest','finish'],D30H:[10,'Roots honey glaze','finish'],
    D32:[state.settings.yorkTransition,'Yorkshire oven transition','start'],
    DPIGPRE:[state.settings.pigPreheat,'Outdoor oven preheat','start'],
    DPIGLOAD:[state.settings.pigMinutes,'Check the pigs in blankets','finish'],

    D34:[3,'Sprout toss','start'],D37:[state.settings.yorkMin,'Take the Yorkshires out','finish']
  }
  const config = timers[task.id]
  if (config?.[2] === event) {
    addTimer(config[1],config[0],stamp,task.id + '-' + event)
  }
}

const writtenAtFinish = {
  DREHEAT:'potatoesLoaded',D24R:'rootsLoaded',D26:'sidesOn',D27:'graviesOn',
  D30H:'honeyOn',D31:'pancettaOn',D37:'packetLoaded'
}
function saveTask(form,event) {
  const id = form.dataset.id
  const task = schedule.byId[id]
  if (!task) return
  const data = new FormData(form)
  const record = state.tasks[id] ??= {}
  record.readiness ??= {}
  record.readiness.confirmed = data.has('ready')
  if (data.has('chilled') || ['D26','D27','DREHEAT'].includes(id)) record.readiness.chilled = data.has('chilled')
  record.notes = String(data.get('notes') ?? '').trim()
  for (const key of ['BEEF','PORK']) {
    const readings = []
    for (let index = 0; index < 3; index++) {
      const temp = data.get(key + '-temp-' + index)
      const seconds = data.get(key + '-hold-' + index)
      if (temp != null && temp !== '' && seconds != null && seconds !== '') readings.push({ temp:Number(temp),seconds:Number(seconds) })
    }
    if (readings.length) record.readiness[key] = readings
    else if (data.has(key + '-temp-0')) delete record.readiness[key]
  }
  record.readings = ['BEEF','PORK'].flatMap(key => (record.readiness[key] ?? []).map(reading => ({ ...reading,food:key,at:getNow() })))
  const intent = event.submitter?.value
  if (intent === 'start' || intent === 'finish') {
    applyTask(task,intent,true)
    return
  }
  stateChanged()
  openTask(id)
  notice('Saved.')
}

function applyTask(task,intent,fromDialog = false) {
  const id = task.id
  const now = getNow()
  const record = state.tasks[id] ??= {}
  if (intent === 'start' && task.status === 'pending') {
    const blockers = startBlockers(task,state,schedule,now)
    if (londonParts(now).date !== state.settings.date) blockers.push('Cooking records are available on the serving date. Use test mode to rehearse.')
    if (['heat','boil'].includes(task.readinessGate) && !record.readiness?.confirmed) blockers.push('Tick the check for oven heat or the rolling boil first.')
    if (task.id === 'D25' && !record.readiness?.confirmed) blockers.push('Confirm the crackling is ready before removal.')
    if (Object.values(state.reminders).some(reminder => reminder.actualStart != null && !reminder.done && !reminder.reason) && task.activeDurationMin > 0) {
      blockers.push('Complete the check already in progress.')
    }
    if (blockers.length) {
      persist()
      if (!fromDialog) openTask(id)
      return notice(blockers.join(' '))
    }
    record.actualStart = now
    delete record.deferredUntil
    if (task.id === 'D32') record.heatChanged = now
    timerForTask(task,now,'start')
    if (task.activeDurationMin === 0) {
      record.actualFinish = now
      record.rollingBoil = now
    }
    if (!fromDialog || task.activeDurationMin === 0) closeDialog()
    stateChanged()
    if (fromDialog && task.activeDurationMin !== 0) openTask(id)
    else focusTaskControl(id)
    return notice(task.activeDurationMin === 0 ? 'Rolling boil recorded. The 10-minute timer is running.' : 'Task started.')
  }
  if (intent === 'finish' && task.status === 'active') {
    const blockers = finishBlockers(task,state,now)
    if (blockers.length) {
      persist()
      if (!fromDialog) openTask(id)
      return notice(blockers.join(' '))
    }
    record.actualFinish = now
    if (writtenAtFinish[id] && record[writtenAtFinish[id]] == null) {
      const key = writtenAtFinish[id]
      record[key] = now
      if (['sidesOn','graviesOn'].includes(key)) addTimer(id === 'D26' ? 'Check reheated sides' : 'Check reheated gravies',15,now,id + '-' + key)
    }
    if (['D21','D25'].includes(id)) {
      addTimer(id === 'D21' ? 'Check beef holding after rest' : 'Check pork holding after rest',
        id === 'D21' ? 35 : 30,now,id + '-hold')
      const key = id === 'D21' ? 'BEEF' : 'PORK'
      if (state.timers['probe-' + key]) state.timers['probe-' + key].status = 'cancelled'
    }
    timerForTask(task,now,'finish')
    if (id === 'DPIGLOAD') addTimer('Turn or check the pigs in blankets',Math.floor(state.settings.pigMinutes / 2),now,'DPIGTURN-check')
    if (['D23','D23P'].includes(id)) {
      const key = id === 'D23' ? 'BEEF' : 'PORK'
      if (!state.tasks[holdItems[key].from]?.actualFinish) addTimer('Probe the ' + (key === 'BEEF' ? 'beef' : 'pork') + ' again if still roasting',15,now,'probe-' + key)
    }
    closeDialog()
    stateChanged()
    return notice(id === 'D40' ? 'Dinner served. Merry Christmas!' : task.title + ' completed.')
  }
}

function focusTaskControl(id) {
  const card = main.querySelector('[data-task="' + CSS.escape(id) + '"]')
  const control = card?.querySelector('button')
  control?.focus({ preventScroll:true })
}

function dismissTask(id) {
  const task = schedule.byId[id] ?? state.reminders[id]
  if (!task) return
  showDialog('Dismiss a task',`<p><strong>${escape(task.title)}</strong></p>
    <div class="task-actions">${button('snooze','Snooze 5 min','data-id="' + escape(id) + '"','button primary')}
    ${button('skip','Skip with a reason','data-id="' + escape(id) + '"','button danger')}</div>`)
}

function markPrep(id,confirmed = false) {
  const task = prepById[id]
  if (!task) return
  if (state.prep[id]) {
    const following = prepTasks.find(item => state.prep[item.id] && (item.after?.some(([prior]) => prior === id) || item.cooling?.includes(id)))
    if (following) return notice('Undo “' + following.title + '” first.')
    if (task.timer) {
      for (const key of [id,id + '-turn1',id + '-turn2']) delete state.timers[key]
    }
    delete state.prep[id]
    stateChanged()
    notice('Tick removed.')
    return
  }
  if (task.cooling && !confirmed) {
    showDialog(task.title,`<p>${escape(task.instructions)}</p><form id="cool-form" data-id="${id}">
      <label class="check-field"><input name="cooled" type="checkbox" required> In shallow containers, refrigerated promptly at 5°C or lower</label>
      <button class="button primary">Confirm refrigeration</button></form>`)
    return
  }
  const blockers = prepBlockers(task,state,getNow(),confirmed)
  if (blockers.length) return notice(blockers.join(' '))
  state.prep[id] = getNow()
  if (task.timer) {
    const names = {P2421:'Check oven B is at 200°C',P2423:'Drain the potatoes',P2424:'Potatoes steam dried',P2425:'Fat ready for potatoes',P2426:'Check the roast potatoes',P2429:'Refrigerate the roast potatoes'}
    addTimer(names[id],task.timer,state.prep[id],id)
    if (id === 'P2426') {
      addTimer('Turn the roast potatoes',30,state.prep[id],id + '-turn1')
      addTimer('Turn the potatoes again',50,state.prep[id],id + '-turn2')
    }
  }
  closeDialog()
  stateChanged()
  notice(task.timer ? 'Timer started for ' + task.timer + ' minutes.' : 'Ticked off.')
}

function processSettings(form) {
  const data = new FormData(form)
  for (const key of ['date','serve']) if (!data.get(key)) return notice('Enter a valid serving date and time.')
  if (['pork','beef'].some(id => Number(data.get(id + 'High')) < Number(data.get(id + 'Low')))) return notice('Use a high-phase temperature at or above the low phase.')
  data.set('yorkMax',data.get('yorkMin'))
  const ok = recordSettings('Kitchen settings updated',s => {
    for (const key of ['date','serve','supplier']) s[key] = String(data.get(key))
    for (const key of ['guests','porkMinutes','beefMinutes','porkHigh','porkLow','porkHighMin','beefHigh','beefLow','beefHighMin','yorkMin','yorkMax','yorkTemp','yorkTransition','pigMinutes','pigTemp','pigPreheat','potatoKitKg']) s[key] = Number(data.get(key))
    for (const id of ['PORK','BEEF']) s.weights[id] = Number(data.get(id))
    for (const key of Object.keys(preflight)) s.confirmations[key] = data.has('confirm-' + key)
    for (const id of Object.keys(s.available)) s.available[id] = data.has('available-' + id)
    for (const id of Object.keys(s.capacities)) s.capacities[id] = Number(data.get('capacity-' + id))
    for (const id of Object.keys(holdItems)) s.quality[id] = Number(data.get('quality-' + id))
  })
  if (ok) notice(schedule.issues.length ? 'Saved. Check the highlighted conflicts.' : schedule.unconfirmed.length ? 'Saved. ' + schedule.unconfirmed.length + ' checks left before cooking.' : 'Saved. The plan checks out.')
}

function download(name,text,type) {
  const url = URL.createObjectURL(new Blob([text],{ type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url),10000)
}
function print() {
  $('#printout').innerHTML = printView(state,schedule,evePreviewAt)
  window.print()
}
function showSimClock() {
  const now = getNow()
  const local = londonParts(now)
  showDialog('Rehearsal clock',`<form id="clock-form">
    <label>UK date<input type="date" name="date" value="${local.date}" required></label>
    <label>Jump to time<input type="time" name="time" value="${local.time}" required></label>
    <label>Speed<select name="speed">${[0,1,10,60,300].map(speed => '<option value="' + speed + '"' + (state.sim.speed === speed ? ' selected' : '') + '>' + (speed ? speed + '×' : 'Paused') + '</option>').join('')}</select></label>
    <button class="button primary">Set test clock</button></form>
    <div class="task-actions">${button('sim-delay','Simulate a delay')}${button('sim-ready','Confirm demo preflight')}${button('settings','Simulate resource loss')}</div>
    <p>Cooking, alerts, shopping and backups here use the separate rehearsal state.</p>`,'sim')
}
function showLowHold(from) { showDialog('Below 63°C',lowHoldDialog(state,from,getNow())) }
function showCrisp() {
  const crisp = state.tasks.D20?.crisp
  showDialog('Optional pork crackling finish',`<p>Use only after passing core checks. Set oven A to 220°C and record actual heat before timing. Watch closely.</p>
    <form id="crisp-form"><label>Time at 220°C (min)<input name="minutes" type="number" min="10" max="20" value="${crisp?.minutes ?? 10}" required></label>
      <label class="check-field"><input name="heat" type="checkbox"${crisp?.actualHeat != null ? ' checked' : ''}> A has reached 220°C</label>
      <button class="button primary">Record crisping</button></form>
    ${crisp ? button('cancel-crisp','Cancel crisping','','button danger') : ''}`)
}
function showEdit(task) {
  if (!task || task.status !== 'pending') return
  showDialog('Adjust ' + task.id,`<p>Change the planned start or handling time. Minimum safety intervals still apply.</p>
    <form id="edit-form" data-id="${task.id}">
      <label>Earliest start (UK)<input name="start" type="time" value="${slotTime(schedule,task.start).slice(0,5)}" required></label>
      <label>Handling (min)<input name="duration" type="number" min="${task.activeDurationMin}" max="240" value="${state.settings.overrides[task.id]?.duration ?? task.activeDurationMin}" required></label>
      <button class="button primary">Apply change</button> ${button('clear-edit','Restore slot','data-id="' + task.id + '"')}</form>`)
}

function addCheck(title,delay,duration = 2) {
  const due = getNow() + delay * 60000
  const reminder = scheduleReminder(state,schedule,due,title,duration)
  state.reminders['rem-' + uid()] = reminder
  stateChanged()
  notice('Check scheduled at ' + timeOf(reminder.due) + '.')
}
function openReminder(id) {
  const reminder = state.reminders[id]
  if (!reminder) return
  showDialog(reminder.title,`<p>Scheduled ${timeOf(reminder.due)} · ${reminder.duration} min</p>
    ${reminder.done ? '<p>Completed at ' + timeOf(reminder.done) + '.</p>' : reminder.reason ? '<p>Skipped: ' + escape(reminder.reason) + '</p>' :
      `<form id="reminder-form" data-id="${id}"><label>Reason if skipping<input name="reason" maxlength="300"></label>
      <button class="button primary" name="intent" value="${reminder.actualStart == null ? 'start' : 'done'}">${reminder.actualStart == null ? 'Start check' : 'Complete check'}</button>
      <button class="button danger" name="intent" value="skip">Skip check</button></form>`}`)
}

document.addEventListener('click',async event => {
  const control = event.target.closest('[data-action]')
  if (!control) return
  const { action,id,key,date,name } = control.dataset
  if (control.tagName === 'BUTTON') event.preventDefault()
  switch (action) {
    case 'close': case 'close-link': closeDialog(); break
    case 'settings': closeDialog(); navigate('settings'); break
    case 'day': browsedDay = date; render(true); break
    case 'start-eve': {
      if (state.eveStartedAt != null || evePreviewAt != null) break
      const now = getNow()
      if (londonParts(now).date === DAYS[1]) {
        state.eveStartedAt = now
        stateChanged()
        notice('Prep started. Tap the oven timer when you turn on oven B.')
      } else {
        evePreviewAt = now
        render(true)
        announce('Showing a preview. No timers started.')
      }
      break
    }
    case 'undo-eve':
      evePreviewAt = null
      if (state.eveStartedAt != null) {
        state.eveStartedAt = null
        stateChanged()
        notice('Start time cleared. Your ticks and timers are unchanged.')
      } else render(true)
      break
    case 'prep': markPrep(id); break
    case 'prep-link': browsedDay = prepById[id]?.day; focusedPrep = id; closeDialog(); navigate('today'); break
    case 'task': openTask(id); break
    case 'quick-start': case 'quick-finish': {
      const task = schedule.byId[id]
      if (!task) break
      const blockers = startBlockers(task,state,schedule,getNow())
      if (taskAction({...task,blockers})[0] !== action) openTask(id)
      else applyTask(task,action === 'quick-start' ? 'start' : 'finish')
      break
    }
    case 'restore-task': {
      const record = state.tasks[id]
      if (!record?.skipped || record.actualStart != null) break
      delete record.skipped
      delete record.skipAt
      delete record.deferredUntil
      delete state.alerts['due-' + id]
      closeDialog()
      stateChanged()
      notice('Task restored to the agenda.')
      break
    }
    case 'dismiss-task': dismissTask(id); break
    case 'timers': openTimers(); break
    case 'holds': showDialog('Hot-hold temperatures',holdDialog(state,control.dataset.return),'holds'); break
    case 'low-hold': showLowHold(control.dataset.return); break
    case 'new-timer': showDialog('New timer',`<form id="timer-form"><label>Timer name<input name="name" value="${escape(name ?? '')}" maxlength="120" required></label>
      <label>Minutes<input name="minutes" type="number" min="0.1" max="1440" step="0.1" value="5" required></label><button class="button primary">Start timer</button></form>`); break
    case 'timer-pause': case 'timer-resume': case 'timer-cancel':
      if (state.timers[id]) timerAction(state.timers[id],action.slice(6),getNow())
      stateChanged(false); openTimers(); break
    case 'milestone': {
      const now = getNow()
      const record = state.tasks[id]
      if (!record || record.actualStart == null || record.actualFinish != null || !['rollingBoil','chestnuts','sidesOn','graviesOn','pancettaOn','packetOut'].includes(key)) break
      if (record[key] != null) return notice('Already logged at ' + timeOf(record[key]) + '.')
      if (key === 'chestnuts' && !(now >= (state.tasks.D31?.pancettaOn ?? Infinity) + 6 * 60000)) return notice('Allow at least six full minutes of frying before adding chestnuts.')
      if (key === 'packetOut' && now < (state.tasks.D37?.packetLoaded ?? Infinity) + state.settings.yorkMin * 60000) {
        return notice('The packet minimum from actual loading has not elapsed.')
      }
      record[key] = now
      const named = {
        rollingBoil:['Sprout blanch',4],chestnuts:['Chestnuts in pan',2],sidesOn:['Check reheated sides',15],
        graviesOn:['Check reheated gravies',15],pancettaOn:['Check cooked pancetta',6]
      }[key]
      if (named) addTimer(named[0],named[1],now,id + '-' + key)
      stateChanged(); openTask(id); break
    }
    case 'crisp': showCrisp(); break
    case 'cancel-crisp': delete state.tasks.D20.crisp; if (state.timers['pork-crisp']) state.timers['pork-crisp'].status = 'cancelled'; closeDialog(); stateChanged(); break
    case 'repeat-probe': closeDialog(); addCheck(key === 'pork' ? 'Probe porchetta' : 'Probe both roasting joints',15,3); break
    case 'add-reminder': showDialog('Add a kitchen check',`<form id="reminder-add-form">
      <label>Check name<input name="name" value="Stir and check the pans" required maxlength="120"></label>
      <label>Minutes from now<input name="delay" type="number" min="0" max="720" value="5" required></label>
      <label>Hands-on minutes<input name="duration" type="number" min="1" max="20" value="2" required></label>
      <button class="button primary">Schedule check</button></form>`); break
    case 'reminder': openReminder(id); break
    case 'edit-task': showEdit(schedule.byId[id]); break
    case 'clear-edit': closeDialog(); recordSettings('Restored ' + id,s => { delete s.overrides[id] }); break
    case 'snooze': {
      const until = getNow() + 5 * 60000
      if (schedule.byId[id]?.status === 'pending') {
        state.tasks[id] ??= {}
        state.tasks[id].deferredUntil = until
        delete state.alerts['due-' + id]
      } else if (state.reminders[id] && !state.reminders[id].actualStart && !state.reminders[id].done && !state.reminders[id].reason) {
        state.reminders[id].due = until
        delete state.alerts[id]
      } else break
      closeDialog(); stateChanged(); notice('Snoozed for five minutes.'); break
    }
    case 'skip': showDialog('Skip task',`<p>${state.reminders[id] ? 'The check will be recorded as skipped.' : 'Skipping a cooking step may block later tasks.'}</p><form id="skip-form" data-id="${escape(id)}">
      <label>Reason<input name="reason" required maxlength="4000"></label><button class="button danger">Record skip</button></form>`); break
    case 'export': download('christmas-kitchen-' + namespace + '-backup.json',JSON.stringify(makeBackup(state),null,2),'application/json'); break
    case 'import': showDialog('Import a backup',`<form id="import-file-form"><label>Choose JSON backup<input name="file" type="file" accept="application/json,.json" required></label><button class="button primary">Preview backup</button></form>`); break
    case 'print': closeDialog(); print(); break
    case 'toggle-test':
      closeDialog(); namespace = namespace === 'live' ? 'test' : 'live'; load(); render(true); tick();
      if (namespace === 'test') showSimClock()
      break
    case 'sim-clock': if (namespace === 'test') showSimClock(); break
    case 'sim-ready':
      if (namespace !== 'test') break
      recordSettings('Confirmed rehearsal assumptions',s => {
        s.confirmations = Object.fromEntries(Object.keys(preflight).map(id => [id,true]))
        s.capacities.HOLD = 10
      })
      notice('Demo preflight confirmed in test mode.'); break
    case 'sim-delay':
      if (namespace !== 'test') break
      showDialog('Simulate schedule delay',`<form id="delay-form"><label>Scenario<select name="scenario"><option value="beef">Beef late</option>
      <option value="pork">Pork late</option><option value="both">Both joints late</option><option value="potatoes">Potatoes need longer</option>
      <option value="carve">Carving takes longer</option></select></label><label>Extra minutes<input name="minutes" type="number" min="1" max="120" value="30" required></label>
      <button class="button primary">Apply rehearsal delay</button></form>`); break
    case 'undo-plan': {
      const change = state.history.at(-1)
      if (!change) break
      if (!recordSettings('Undo',s => Object.assign(s,copy(change.before)))) break
      if (state.history.at(-1)?.label === 'Undo') state.history.pop()
      state.history.pop()
      stateChanged()
      notice('Last schedule change undone.')
      break
    }
    case 'reset':
      showDialog('Reset ' + namespace + ' event',`<p>This clears this mode’s cooking records, checks, timers and settings on this device. Export a backup first if you need the records.</p>
      <form id="reset-form"><label class="check-field"><input name="confirm" type="checkbox" required> I want to clear this event</label>
      <button class="button danger">Reset event</button></form>`); break
    case 'enable-alerts': {
      const unlocked = await unlockAlerts()
      state.settings.alertEnabled = true
      stateChanged(false)
      if (control.isConnected && unlocked) control.textContent = 'Sound unlocked'
      notice(unlocked ? 'Alerts enabled while the app is visible.' : 'Sound could not be unlocked. Visual alerts will still appear.')
      break
    }
    case 'test-alert':
      notice(await testAlert(state.settings))
      break
  }
})

document.addEventListener('submit',async event => {
  event.preventDefault()
  const form = event.target
  const values = new FormData(form)
  const get = name => String(values.get(name) ?? '').trim()
  switch (form.id) {
    case 'settings-form': processSettings(form); break
    case 'task-form': saveTask(form,event); break
    case 'cool-form': markPrep(form.dataset.id,values.has('cooled')); break
    case 'timer-form':
      addTimer(get('name') || 'Kitchen timer',Number(get('minutes'))); stateChanged(false); openTimers(); break
    case 'hold-form': {
      const now = getNow()
      let count = 0
      for (const id of Object.keys(holdItems)) {
        if (!get(id)) continue
        const list = state.holds[id] ??= []
        list.push({ temp:Number(get(id)),time:now,notes:get('notes') })
        state.holds[id] = list.slice(-500)
        count++
      }
      if (!count) return notice('Enter at least one measured temperature.')
      const from = form.dataset.return
      stateChanged()
      if (unsettledLow(state,holdDishes(from),now).length) { showLowHold(from); break }
      if (from && schedule.byId[from]) openTask(from)
      else closeDialog()
      notice('Holding temperatures saved.'); break
    }
    case 'low-hold-form': {
      const from = form.dataset.return
      const dishes = unsettledLow(state,holdDishes(from),getNow())
      if (dishes.some(id => !get(id))) return notice('Choose what to do with each dish.')
      for (const id of dishes) if (['serve','out'].includes(get(id))) state.holds[id].at(-1).action = get(id)
      stateChanged()
      if (from && schedule.byId[from]) openTask(from)
      else closeDialog()
      notice(dishes.some(id => get(id) === 'again') ? 'Heat it up, then record the new temperature.' : 'Saved. You can carry on.'); break
    }
    case 'crisp-form': {
      const readings = state.tasks.D25?.readiness?.PORK
      if (!coreReady(readings)) return notice('Record and save a passing three-point pork probe check on D25 first.')
      const now = getNow()
      const prior = state.tasks.D20 ??= {}
      const actualHeat = values.has('heat') ? prior.crisp?.actualHeat ?? now : null
      prior.crisp = { minutes:Number(get('minutes')),settingAt:prior.crisp?.settingAt ?? now,actualHeat }
      if (actualHeat != null) addTimer('Pork crackling finish',prior.crisp.minutes,actualHeat,'pork-crisp')
      stateChanged(); closeDialog(); notice('Crackling finish recorded.'); break
    }
    case 'reminder-add-form':
      closeDialog(); addCheck(get('name'),Number(get('delay')),Number(get('duration'))); break
    case 'reminder-form': {
      const reminder = state.reminders[form.dataset.id]
      const intent = event.submitter?.value
      if (intent === 'skip') {
        if (!get('reason')) return notice('Enter a reason before skipping.')
        reminder.reason = get('reason')
      } else if (intent === 'start') {
        if (schedule.tasks.some(task => task.status === 'active' && task.activeDurationMin > 0)
            || Object.values(state.reminders).some(item => item.actualStart != null && !item.done && !item.reason)) {
          return notice('Finish the active hands-on task before starting this check.')
        }
        reminder.actualStart = getNow()
      } else reminder.done = getNow()
      stateChanged(); closeDialog(); break
    }
    case 'skip-form': {
      const id = form.dataset.id
      if (!get('reason')) break
      if (schedule.byId[id]?.status === 'pending') {
        state.tasks[id] ??= {}
        state.tasks[id].skipped = get('reason')
        state.tasks[id].skipAt = getNow()
      } else if (state.reminders[id] && !state.reminders[id].actualStart && !state.reminders[id].done && !state.reminders[id].reason) {
        state.reminders[id].reason = get('reason')
      } else break
      stateChanged(); closeDialog(); break
    }
    case 'edit-form': {
      const id = form.dataset.id
      if (schedule.byId[id]?.status !== 'pending' || !validTime(get('start'))) break
      if (recordSettings('Adjusted ' + id,s => { s.overrides[id] = { start:minute(get('start')),duration:Number(get('duration')) } })) {
        closeDialog(); notice('Forecast adjusted.')
      }
      break
    }
    case 'clock-form': {
      if (namespace !== 'test') break
      const anchor = londonInstant(get('date'),get('time'))
      if (!Number.isFinite(anchor)) return notice('Choose a valid UK date and time.')
      evePreviewAt = null
      state.sim = { anchor,realAnchor:Date.now(),speed:Number(get('speed')) }
      browsedDay = null
      closeDialog(); stateChanged(); break
    }
    case 'delay-form': {
      if (namespace !== 'test') break
      const extra = Number(get('minutes'))
      const scenario = get('scenario')
      recordSettings('Rehearsed ' + scenario + ' delay',s => {
        if (['beef','both'].includes(scenario)) s.beefMinutes = Math.min(480,defaultSettings.beefMinutes + extra)
        if (['pork','both'].includes(scenario)) s.porkMinutes = Math.min(600,defaultSettings.porkMinutes + extra)
        if (scenario === 'potatoes') s.overrides.DPOTOUT = { start:Math.min(1439,minute('17:44') + extra) }
        if (scenario === 'carve') s.overrides.D36 = { duration:5 + extra }
      })
      closeDialog(); notice('Rehearsal delay applied.'); break
    }
    case 'extra-form':
      if (!get('item') || state.settings.extras.length >= 100) return notice('Enter an item. Up to 100 extras can be saved.')
      state.settings.extras.push({ id:'extra-' + uid(),name:get('item') })
      stateChanged(); break
    case 'import-file-form': {
      try {
        const file = values.get('file')
        if (!file || file.size > 5 * 1024 * 1024) throw Error('Choose a JSON backup smaller than 5 MB.')
        imported = parseBackup(await file.text())
        const incoming = imported.state
        showDialog('Review backup import',`<p>${escape(incoming.settings.date)} at ${escape(incoming.settings.serve)} · ${incoming.settings.guests} diners · ${Object.keys(incoming.tasks).length} recorded cooking tasks · ${Object.keys(incoming.timers).length} timers</p>
          ${imported.seedChanged ? '<p>Different seed version. Review task links and allocations after import.</p>' : ''}
          <form id="commit-import"><label>Import policy<select name="policy"><option value="replace">Replace this mode’s saved data</option><option value="merge">Keep this plan and add missing records</option></select></label>
          <label class="check-field"><input name="confirm" type="checkbox" required> Apply this backup here</label><button class="button primary">Confirm import</button></form>`)
      } catch (error) { notice('Backup rejected. ' + error.message) }
      break
    }
    case 'commit-import':
      if (!imported || !values.has('confirm')) break
      evePreviewAt = null
      state = importState(state,imported.state,get('policy'))
      imported = null
      closeDialog(); stateChanged(); notice('Backup imported.'); break
    case 'reset-form':
      if (!values.has('confirm')) break
      evePreviewAt = null
      state = freshState(namespace === 'test')
      browsedDay = null
      closeDialog(); stateChanged(); notice('Event reset.'); break
  }
})

document.addEventListener('change',event => {
  const input = event.target
  if (input.dataset.check) {
    if (input.checked) state.checked[input.dataset.check] = getNow()
    else delete state.checked[input.dataset.check]
    persist()
  }
  if (['mute','speech','wake','volume','voice'].includes(input.name)) {
    state.settings[input.name] = input.type === 'checkbox' ? input.checked : input.type === 'range' ? +input.value : input.value
    if (input.name === 'wake') void keepAwake(input.checked,setWake)
    persist()
  }
})
document.addEventListener('invalid',event => {
  const group = event.target.closest('details')
  if (group) group.open = true
},true)
document.addEventListener('input',event => {
  const input = event.target
  if (input.form?.id === 'settings-form') {
    const checks = {guests:'portions',potatoKitKg:'portions',PORK:'weights',BEEF:'weights'}
    const key = checks[input.name] ?? (input.name.startsWith('capacity-') && input.name !== 'capacity-HOLD' ? 'portions' : input.name.startsWith('york') ? 'packet' : /^(beef|pork|supplier)/.test(input.name) ? 'profile' : '')
    if (key) input.form.elements['confirm-' + key].checked = false
    if (input.name === 'capacity-HOLD') input.form.elements['confirm-holding'].checked = false
    if (['guests','capacity-B'].includes(input.name)) input.form.elements['confirm-trays'].checked = false
    const fields = [...input.form.querySelectorAll('input[name^="confirm-"]')]
    $('#setup-count').textContent = fields.filter(item => !item.checked).length + ' left'
  }
  if (input.id !== 'recipe-search') return
  recipeSearch = input.value
  $('#recipe-results').innerHTML = recipeResults(recipeSearch)
})

dialog.addEventListener('close',() => {
  render()
  if (deferredNotice) { notice(deferredNotice); deferredNotice = null }
})
window.addEventListener('hashchange',() => {
  if (location.hash === '#main') return
  closeDialog()
  const jumpingToPrep = !!focusedPrep
  render(true)
  if (jumpingToPrep) return
  const heading = location.hash === '#settings/preflight' ? $('#preflight-settings') : main.querySelector('h1')
  if (heading) {
    heading.setAttribute('tabindex','-1')
    heading.focus({ preventScroll:true })
  }
  if (location.hash === '#settings/preflight') heading?.scrollIntoView({ block:'start' })
  else window.scrollTo(0,0)
})
document.addEventListener('visibilitychange',() => {
  if (!document.hidden) {
    tick(true)
    void keepAwake(state.settings.wake,setWake)
  }
})
window.addEventListener('pageshow',() => tick(true))
window.addEventListener('online',showConnection)
window.addEventListener('offline',showConnection)
window.addEventListener('beforeprint',() => { $('#printout').innerHTML = printView(state,schedule,evePreviewAt) })
window.speechSynthesis?.addEventListener('voiceschanged',() => {
  const input = $('select[name="voice"]')
  if (!input) return
  input.replaceChildren(new Option('Device default',''),...voices().map(voice => new Option(voice.name,voice.voiceURI,false,voice.voiceURI === state.settings.voice)))
})

load()
render(true)
tick()
setInterval(tick,1000)
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(registration => {
    workerWaiting = !!registration.waiting
    registration.addEventListener('updatefound',() => {
      registration.installing?.addEventListener('statechange',() => {
        workerWaiting = !!registration.waiting
        showConnection()
      })
    })
    return navigator.serviceWorker.ready
  }).then(() => { workerReady = true; showConnection() }).catch(() => {
    workerReady = false
    showConnection()
  })
}
