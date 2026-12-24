import { DAYS, cookingTasks, prepTasks, prepReservations, bookings, defaultSettings, holdItems, preflight, minute } from '../data/schedule.js'
import { potatoGrams, recipes } from '../data/recipes.js'
import { londonInstant, londonParts, validDate, validTime } from './clock.js'
import { lowHoldSettled, serveBy } from './kitchen.js'

const dishName = id => recipes.find(recipe => recipe.id === id)?.title ?? id
const limit = 2880
const clone = value => JSON.parse(JSON.stringify(value))
const overlaps = (a,b) => a.start < b.end && b.start < a.end

function configure(settings) {
  const tasks = clone(cookingTasks)
  const reservations = clone(bookings)
  const byId = Object.fromEntries(tasks.map(task => [task.id, task]))
  const booking = id => reservations.find(item => item.id === id)
  const changeLag = (task, parent, lag) => {
    byId[task].dependencies.find(dependency => dependency.id === parent).lag = lag
  }
  changeLag('D04','D03',settings.porkHighMin)
  changeLag('D08','D07',settings.beefHighMin)
  byId.D03.passiveDurationMin = settings.porkHighMin
  byId.D07.passiveDurationMin = settings.beefHighMin
  byId.D01.instructions = 'Set A to ' + settings.porkHigh + '°C fan immediately. Check probes, trays and refrigeration.'
  byId.D04.title = 'Reduce oven A to ' + settings.porkLow + '°C'
  byId.D04.instructions = 'Change the setting after ' + settings.porkHighMin + ' min at high heat. Keep A occupied for porchetta.'
  byId.D05.instructions = 'Set B to ' + settings.beefHigh + '°C fan immediately.'
  byId.D08.title = 'Reduce oven B to ' + settings.beefLow + '°C'
  byId.D08.instructions = 'Change the setting after ' + settings.beefHighMin + ' min at high heat.'
  booking('pork').temperatures = [['D01',settings.porkHigh],['D04',settings.porkLow]]
  booking('beef').temperatures = [['D05',settings.beefHigh],['D08',settings.beefLow]]
  changeLag('D21','D07',settings.beefMinutes)
  changeLag('D25','D03',settings.porkMinutes)
  changeLag('D37','D32',settings.yorkTransition)
  changeLag('D39','D37',settings.yorkMin)
  byId.D32.passiveDurationMin = settings.yorkTransition
  byId.D37.passiveDurationMin = [settings.yorkMin,settings.yorkMax]
  byId.D32.instructions = 'Oven A should already be set. Check it’s free and at ' + settings.yorkTemp + '°C. Confirm actual heat before loading.'
  byId.D37.instructions = 'Verify ' + settings.yorkTemp + '°C, load frozen puddings and time ' + settings.yorkMin
    + (settings.yorkMax !== settings.yorkMin ? '–' + settings.yorkMax : '') + ' min as directed on the packet.'
  byId.D37.instructions += ' Tap Mark done as soon as the tray goes in to start the timer.'
  byId.D39.activeDurationMin = Math.max(2,settings.yorkMax - settings.yorkMin)
  booking('york').temperatures[0][1] = settings.yorkTemp
  // Work backwards from the desired finish when the packet differs from the default.
  byId.DPIGLOAD.plannedStart = minute('17:24') + 25 - settings.pigMinutes
  byId.DPIGTURN.plannedStart = byId.DPIGLOAD.plannedStart + byId.DPIGLOAD.activeDurationMin + Math.floor(settings.pigMinutes / 2)
  byId.DPIGPRE.plannedStart = Math.min(minute('16:35'),byId.DPIGLOAD.plannedStart - settings.pigPreheat - 5)
  changeLag('DPIGLOAD','DPIGPRE',settings.pigPreheat)
  changeLag('DPIGTURN','DPIGLOAD',Math.floor(settings.pigMinutes / 2))
  changeLag('DPIGOUT','DPIGLOAD',settings.pigMinutes)
  byId.DPIGPRE.passiveDurationMin = settings.pigPreheat
  byId.DPIGPRE.instructions = 'Set the outdoor oven to the packet setting (' + settings.pigTemp + '°C). Allow ' + settings.pigPreheat + ' min to heat up. Check actual heat before loading.'
  byId.DPIGLOAD.passiveDurationMin = settings.pigMinutes
  byId.DPIGLOAD.instructions = 'Arrange the chilled pigs in blankets on a separate tray in one layer. Check actual oven heat. Cook for ' + settings.pigMinutes + ' min or as directed by the packet. Tap Mark done when the tray is in.'
  booking('pigs').temperatures[0][1] = settings.pigTemp
  for (const reservation of reservations) {
    for (const task of tasks) {
      if ([reservation.from,reservation.to,...(reservation.steps ?? [])].includes(task.id)) {
        task.resources.push(...reservation.resources.map(resource => ({
          resource, capacity:1,
          temp:reservation.temperatures?.filter(([id]) => byId[id].plannedStart <= task.plannedStart).at(-1)?.[1] ?? null
        })))
      }
    }
  }
  return { tasks,reservations }
}

const priority = task => ['D01','D02','D03','D04','D05','D06','D07','D08','D21','D25'].includes(task.id) ? 1 : 0
function dependencyOrder(tasks, records, preferred) {
  const remaining = new Map(tasks.map(task => [task.id,task]))
  const order = []
  while (remaining.size) {
    const ready = [...remaining.values()].filter(task =>
      task.dependencies.every(dependency => !remaining.has(dependency.id)))
    if (!ready.length) return { order, cyclic:[...remaining.keys()] }
    ready.sort((a,b) => Number(!!records[b.id]?.actualStart) - Number(!!records[a.id]?.actualStart)
      || priority(b) - priority(a)
      || preferred[a.id] - preferred[b.id] || a.id.localeCompare(b.id))
    const first = ready[0]
    order.push(first)
    remaining.delete(first.id)
  }
  return { order, cyclic:[] }
}

function place(tasks, records, settings, midnight, preferred, now, missed) {
  const result = {}
  const cook = []
  const issues = []
  const actualMinute = timestamp => (timestamp - midnight) / 60000
  for (const task of tasks) {
    const record = records[task.id]
    if (record?.actualStart == null) continue
    const start = actualMinute(record.actualStart)
    const nominalDuration = settings.overrides[task.id]?.duration ?? task.activeDurationMin
    const end = record.actualFinish != null ? actualMinute(record.actualFinish)
      : Math.max(start + nominalDuration, now == null ? start : actualMinute(now))
    result[task.id] = { ...task, start, end, status:record.actualFinish == null ? 'active' : 'done',
      actualStart:record.actualStart, actualFinish:record.actualFinish ?? null, predictedFinish:end,
      temperatureReadings:record.readings ?? [], notes:record.notes ?? '' }
    if (end > start && nominalDuration > 0) cook.push(result[task.id])
  }
  const { order, cyclic } = dependencyOrder(tasks, records, preferred)
  if (cyclic.length) issues.push('Dependency cycle: ' + cyclic.join(', '))
  for (const task of order) {
    const record = records[task.id]
    if (result[task.id]) continue
    if (missed.has(task.id)) {
      result[task.id] = { ...missed.get(task.id), status:'missed' }
      continue
    }
    let start = Math.max(task.earliestStart, preferred[task.id])
    let duration = settings.overrides[task.id]?.duration ?? task.activeDurationMin
    if (!Number.isFinite(duration) || duration < task.activeDurationMin || duration > 240) {
      issues.push(task.id + ' invalid duration; minimum ' + task.activeDurationMin + ' min.')
      duration = task.activeDurationMin
    }
    if (record?.deferredUntil != null) start = Math.max(start,actualMinute(record.deferredUntil))
    for (const dependency of task.dependencies) {
      const parent = result[dependency.id]
      if (!parent) {
        issues.push(task.id + ' missing dependency ' + dependency.id)
        continue
      }
      let parentTime = dependency.event === 'start' ? parent.start : parent.end
      const stamps = {
        D30:{ D26:'sidesOn' }, D33:{ D27:'graviesOn' },
        D34:{ D33:'rollingBoil' }, D37:{ D32:'heatChanged' },
        D39:{ D37:'packetLoaded' }, D33R:{ D30H:'honeyOn' }
      }
      const stamp = records[dependency.id]?.[stamps[task.id]?.[dependency.id]]
      if (stamp != null && (task.id !== 'D34' || dependency.event === 'start')) parentTime = actualMinute(stamp)
      if (task.id === 'D34' && records.D33?.chestnuts != null && dependency.event === 'finish') {
        parentTime = actualMinute(records.D33.chestnuts)
        start = Math.max(start,parentTime + 2)
      }
      if (dependency.event === 'release') parentTime = parent.end
      start = Math.max(start,parentTime + dependency.lag)
    }
    if (duration > 0) {
      let conflict
      while ((conflict = cook.find(slot => overlaps({start,end:start + duration}, slot)))) start = conflict.end
    }
    const end = start + duration
    result[task.id] = { ...task,start,end,status:record?.skipped ? 'skipped' : 'pending',
      actualStart:null,actualFinish:null,predictedFinish:end,temperatureReadings:record?.readings ?? [],notes:record?.notes ?? '' }
    if (duration > 0 && !record?.skipped) cook.push(result[task.id])
    if (end > (task.latestFinish ?? limit)) issues.push(task.id + ' exceeds its latest finish.')
  }
  return { result,cook,issues }
}

const impliedBy = {
  D01:['D03','D04','D25'],D02:['D03','D04','D25'],D03:['D04','D25'],D04:['D25'],
  D05:['D07','D08','D21'],D06:['D07','D08','D21'],D07:['D08','D21'],D08:['D21'],
  DROOTPREP:['D18','D24R'],D18:['D24R'],D22:['D24R','DREHEAT'],
  DPIGPRE:['DPIGLOAD','DPIGOUT'],DPIGLOAD:['DPIGTURN','DPIGOUT'],D32:['D37','D39']
}

function recordMissing(settings) {
  return Object.keys(preflight).filter(key => !settings.confirmations[key])
}

export function plan(state = { settings:defaultSettings, tasks:{}, holds:{} }, now = null) {
  const { settings } = state
  const midnight = londonInstant(settings.date)
  const serving = londonInstant(settings.date,settings.serve)
  if (!Number.isFinite(midnight) || !Number.isFinite(serving)) {
    return { tasks:[], byId:{}, reservations:[], issues:['Invalid serving date or Europe/London time.'], warnings:[], unconfirmed:recordMissing(settings), forecast:null, target:NaN, midnight:NaN }
  }
  const { tasks,reservations } = configure(settings)
  const targetMinute = (serving - midnight) / 60000
  const offset = targetMinute - 1080
  const preferred = Object.fromEntries(tasks.map(task => {
    const manual = settings.overrides[task.id]?.start
    const manualTime = Number.isFinite(manual) && manual < 1440
      ? londonInstant(settings.date,String(Math.floor(manual / 60)).padStart(2,'0') + ':' + String(manual % 60).padStart(2,'0')) : NaN
    return [task.id, Number.isFinite(manualTime) ? (manualTime - midnight) / 60000
      : task.plannedStart + offset - (task.preferredAdvance ?? 0)]
  }))
  // Use the adjusted schedule, including snoozes. Never invent a completion
  // or move an expired reminder into the next free cooking slot.
  const duePlan = now == null ? null : plan(state).byId
  const missed = new Map()
  const workingMinute = now == null ? null : Math.floor((now - midnight) / 60000)
  if (workingMinute != null) {
    for (const task of tasks) {
      const due = duePlan[task.id]
      if (due.status === 'pending' && ['probeBoth','probePork','earlyHold'].includes(task.readinessGate)
          && workingMinute >= due.end) {
        missed.set(task.id,due)
        continue
      }
      if (state.tasks[task.id]?.actualStart == null && !state.tasks[task.id]?.skipped
          && workingMinute > preferred[task.id] + Math.max(1,task.activeDurationMin)) {
        preferred[task.id] = workingMinute
      }
    }
  }
  // Starting a later step proves an unticked earlier one happened, so it stops being overdue.
  // Meat removal is never assumed: its core temperature check stays on the list.
  if (duePlan) for (const task of tasks) {
    const record = state.tasks[task.id]
    if (record?.actualStart != null || record?.skipped || missed.has(task.id)) continue
    if (impliedBy[task.id]?.some(id => state.tasks[id]?.actualStart != null)) {
      missed.set(task.id,duePlan[task.id])
    }
  }
  const crisp = state.tasks.D20?.crisp
  if (crisp && !state.tasks.D25?.actualFinish) {
    const heat = crisp.actualHeat ?? crisp.settingAt + 15 * 60000
    preferred.D25 = Math.max(preferred.D25,(heat - midnight) / 60000 + crisp.minutes)
  }
  for (const [id, value] of Object.entries(preferred)) {
    if (value < 0) preferred[id] = 0
  }
  if (state.tasks.D37?.packetLoaded != null && !state.tasks.D39?.actualStart) {
    preferred.D39 = (state.tasks.D37.packetLoaded - midnight)/60000 + settings.yorkMin
  }
  // Once the tray is loaded, keep the checks anchored to its actual cooking clock.
  if (state.tasks.DPIGLOAD?.actualFinish != null) {
    const loaded = (state.tasks.DPIGLOAD.actualFinish - midnight) / 60000
    if (!state.tasks.DPIGTURN?.actualStart) preferred.DPIGTURN = loaded + Math.floor(settings.pigMinutes / 2)
    if (!state.tasks.DPIGOUT?.actualStart) preferred.DPIGOUT = loaded + settings.pigMinutes
  }
  const makePlan = () => place(tasks,state.tasks,settings,midnight,preferred,now,missed)
  let { result,cook,issues } = makePlan()
  // Keep the final sequence together when either meat delays the oven handoff.
  // The two joints retain their own release times and cannot be removed by a timer.
  const delay = Math.max(0,result.D21.end - minute('16:50') - offset,result.D25.end - minute('17:05') - offset)
  if (delay > 0) {
    for (const task of tasks) {
      if ((task.plannedStart < minute('16:50') && task.id !== 'DPIGLOAD' && task.id !== 'DPIGTURN') || task.id === 'D25' || settings.overrides[task.id]?.start != null) continue
      // Once a tray is in, its checks must stay tied to its own clock.
      if (state.tasks.D24R?.actualStart && ['DREHEAT','D28R','D30H','D33R','DPOTOUT'].includes(task.id)) continue
      if (state.tasks.D26?.actualStart && task.id === 'D30') continue
      if (state.tasks.D37?.actualStart && task.id === 'D39') continue
      if (state.tasks.DPIGLOAD?.actualFinish != null && ['DPIGTURN','DPIGOUT'].includes(task.id)) continue
      preferred[task.id] = Math.max(preferred[task.id],task.plannedStart + offset + delay)
    }
    ;({ result,cook,issues } = makePlan())
  }
  // A long carve can wait until the trays are out. A longer sprout finish
  // needs the whole blanch moved together, never extra time in the water.
  if (result.D33R.end > result.D24R.end + 45) {
    const afterTrays = Math.max(preferred.D33R,preferred.DPOTOUT) + 1
    if (result.D34.end > preferred.DPOTOUT && !state.tasks.D33?.actualStart) {
      if (settings.overrides.D31?.start == null) preferred.D31 = Math.max(preferred.D31,afterTrays - 10)
      if (settings.overrides.D33?.start == null) preferred.D33 = Math.max(preferred.D33,afterTrays)
    }
    if (settings.overrides.D36?.start == null) preferred.D36 = Math.max(preferred.D36,afterTrays)
    ;({ result,cook,issues } = makePlan())
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const blanch = result.D33
    const finish = result.D34
    if (!blanch || !finish || finish.start <= blanch.start + 5
        || state.tasks.D33?.actualStart != null || settings.overrides.D33?.start != null) break
    preferred.D33 = finish.start - 5
    ;({ result,cook,issues } = makePlan())
  }
  const potatoLoad = potatoGrams * settings.guests / 8000
  const potatoLimit = settings.potatoKitKg ?? defaultSettings.potatoKitKg
  const calendar = reservations.map(reservation => ({ ...reservation,
    start:result[reservation.from]?.start,
    end:reservation.id === 'vegetables' ? Math.max(result.DPOTOUT.end,result.D33R.end) : result[reservation.to]?.end,
    to:reservation.id === 'vegetables' && result.DPOTOUT.end > result.D33R.end ? 'DPOTOUT' : reservation.to,
    capacity:reservation.id === 'pork' ? settings.weights.PORK / 1000
      : reservation.id === 'beef' ? settings.weights.BEEF / 1000
      : reservation.id === 'vegetables' ? potatoLoad + 1.8 * settings.guests / 8 : null
  }))
  if (state.tasks.D20?.crisp && !state.tasks.D25?.actualFinish) {
    calendar.find(slot => slot.id === 'pork').crisp = state.tasks.D20.crisp
  }
  issues.push(...validateIntervals(cook.map(task => ({...task,resources:['cook']})),settings))
  issues.push(...validateIntervals(calendar,settings))
  if (potatoLoad > potatoLimit) {
    issues.push('Roast potatoes · ' + potatoLoad.toFixed(2) + ' kg of potatoes exceeds the ' + potatoLimit + ' kg limit for one pan and one tray.')
  }
  for (const slot of calendar) {
    for (const [id,temp] of slot.temperatures ?? []) {
      const task = result[id]
      if (!task || !Number.isFinite(temp) || temp < 80 || temp > 250 || task.start < slot.start || task.start >= slot.end) {
        issues.push(id + ' temperature setting is outside its appliance reservation or supported range.')
      }
    }
  }
  if (settings.porkHigh < settings.porkLow || settings.beefHigh < settings.beefLow) {
    issues.push('D04/D08 low-roast settings must not exceed their high-roast settings.')
  }
  if (result.D33R.end - result.D24R.end > 45.01) issues.push('The roots would roast for over 45 minutes. Move the tray check earlier or put them in later.')
  if (result.D34.start - (state.tasks.D33?.rollingBoil != null ? (state.tasks.D33.rollingBoil - midnight)/60000 : result.D33.start) > 5.01) issues.push('D33–D34: reserve a drain slot within 5 min of the rolling boil.')
  if (result.D39.start - result.D37.end > settings.yorkMax + 0.01) {
    issues.push('Yorkshires need to come out sooner. Check the packet timer and carving time.')
  }
  for (const task of tasks) {
    const missing = task.dependencies.find(link => !link.forecastOnly && state.tasks[link.id]?.skipped)
    if (missing && !state.tasks[task.id]?.skipped) issues.push('Restore “' + result[missing.id].title + '” in Completed and skipped before “' + task.title + '”.')
  }
  const unconfirmed = recordMissing(settings)
  const forecastMinute = result.D40?.end ?? targetMinute
  const warnings = []
  const unready = tasks.filter(task => task.readinessGate && !missed.has(task.id) && state.tasks[task.id]?.actualFinish == null)
    .map(task => task.id)
  if (forecastMinute > targetMinute) {
    const later = Math.ceil(forecastMinute - targetMinute)
    const reason = result.D21.end > minute('16:50') + offset ? ' The vegetables need oven B after the beef.'
      : result.D25.end > minute('17:05') + offset ? ' The Yorkshires need oven A after the pork.' : ''
    warnings.push('Allow about ' + later + ' extra minutes for dinner.' + reason)
  }
  if (settings.date >= '2026-12-26') warnings.push('Serving date moved. The fixed 24 December preparation can exceed 48 h. Cook closer to service or freeze promptly and thaw in the fridge.')
  if (settings.guests !== 8) warnings.push('Check your pan and tray sizes for the new guest count. The cooking times are still a guide.')
  if (settings.weights.PORK !== 2000 || settings.weights.BEEF !== 2000) {
    warnings.push('Joint weights differ from the fixed order. Review the supplier profile and oven capacity.')
  }
  if (settings.confirmations.holding && (!settings.available.HOLD || settings.capacities.HOLD < 8)) {
    issues.push('D21–D40 need verified hot holding for up to eight dishes, with gravies on the hob. Enter supported capacity and review the allocation.')
  }
  if (state.tasks.D20?.crisp && state.tasks.D20.crisp.actualHeat == null && state.tasks.D25?.actualFinish == null) {
    warnings.push('D25: crisping oven temperature is unconfirmed. Start the crisping timer only once A reaches 220°C.')
  }
  for (const [id, choice] of Object.entries(holdItems)) {
    if (!result[choice.from]) continue
    const holdMinutes = Math.max(0,forecastMinute - result[choice.from].end - choice.rest)
    const actualHold = state.holds?.[id]?.at(-1)
    const actualEnd = state.tasks.D40?.actualFinish != null ? state.tasks.D40.actualFinish : now
    const actualStart = state.tasks[choice.from]?.actualFinish
    const elapsedHold = actualStart != null && actualEnd != null ? (actualEnd - actualStart) / 60000 - choice.rest : 0
    const max = settings.quality[id] ?? choice.quality
    if (Math.max(holdMinutes,elapsedHold) > max) warnings.push(dishName(id) + ' may wait longer than your ' + max + '-minute limit.')
    if (actualHold?.temp < 63) {
      const settled = lowHoldSettled(state,id,Math.max(now ?? 0,state.tasks.D40?.actualFinish ?? midnight + forecastMinute * 60000))
      if (settled) warnings.push(actualHold.action === 'out' ? dishName(id) + ' is being left out of dinner.'
        : dishName(id) + ' dropped below 63°C. Serve it by ' + londonParts(serveBy(state,id)).time + '.')
      else issues.push(id + ' hot holding below 63°C. Assess safe corrective action before serving.')
    }
    if (holdMinutes && !settings.confirmations.holding) {
      warnings.push(dishName(id) + ' needs to stay hot for about ' + Math.ceil(holdMinutes) + ' min after cooking or resting.')
    }
  }
  for (const task of tasks) {
    if (task.id in state.tasks && state.tasks[task.id].actualStart != null) {
      for (const dependency of task.dependencies.filter(item => !item.forecastOnly)) {
        const parent = state.tasks[dependency.id]
        const actual = dependency.event === 'start' ? parent?.actualStart : parent?.actualFinish
        if (!Number.isFinite(actual) || state.tasks[task.id].actualStart < actual + dependency.lag * 60000) {
          warnings.push('“' + result[task.id].title + '” started before “' + result[dependency.id].title + '” was done.')
        }
      }
    }
  }
  // Keep true missed actions overdue while honouring edits, snoozes and dependency delays.
  for (const task of Object.values(result)) {
    task.dueMinute = task.id === 'D39' && state.tasks.D37?.packetLoaded != null
      ? (state.tasks.D37.packetLoaded - midnight)/60000 + settings.yorkMin
      : ['DPIGTURN','DPIGOUT'].includes(task.id) && state.tasks.DPIGLOAD?.actualFinish != null
        ? (state.tasks.DPIGLOAD.actualFinish - midnight)/60000 + (task.id === 'DPIGTURN' ? Math.floor(settings.pigMinutes / 2) : settings.pigMinutes)
        : (duePlan ?? result)[task.id].start
  }
  return {
    byId:result, tasks:Object.values(result).sort((a,b) => a.start - b.start || a.id.localeCompare(b.id)),
    cook, reservations:calendar, issues:[...new Set(issues)], warnings, unconfirmed, unready,
    forecast:midnight + forecastMinute * 60000, target:serving, midnight, offset
  }
}

export function validateIntervals(intervals, settings = defaultSettings) {
  const issues = []
  const resources = new Map()
  for (const slot of intervals) {
    const name = slot.label ?? (slot.from ? slot.from + '–' + slot.to : slot.id)
    if (!Number.isFinite(slot.start) || !Number.isFinite(slot.end) || slot.end < slot.start) {
      issues.push(name + ' invalid interval.')
      continue
    }
    for (const resource of slot.resources) {
      if (settings.available[resource] === false) issues.push(name + ' · unavailable ' + resource + '.')
      if (slot.capacity != null && slot.capacity > (settings.capacities[resource] ?? 0) + 0.00001) {
        issues.push(name + ' · ' + slot.capacity.toFixed(2) + ' kg on ' + resource + ' exceeds its ' + (settings.capacities[resource] ?? 0) + ' kg capacity.')
      }
      for (const prior of resources.get(resource) ?? []) {
        if (overlaps(prior,slot)) {
          const temp = prior.temperatures && slot.temperatures ? ' (incompatible exclusive temperature allocations)' : ''
          issues.push((prior.from ?? prior.id) + ' and ' + name + ' overlap on ' + resource + temp + '.')
        }
      }
      resources.set(resource,[...(resources.get(resource) ?? []),slot])
    }
  }
  return issues
}

const eveMidnight = londonInstant(DAYS[1])
const firstEveTask = prepTasks.find(task => task.day === DAYS[1])
const potatoTime = prepTasks.find(task => task.id === 'P2416').plannedStart

// Use the same offset for every Christmas Eve step. Actual records and timers
// are absolute timestamps and stay independent of these suggested times.
export function prepPlan(state, previewAt = null) {
  const startedAt = state.eveStartedAt ?? previewAt
  const start = startedAt == null ? firstEveTask.plannedStart : minute(londonParts(startedAt).time)
  const shift = start - firstEveTask.plannedStart
  const tasks = prepTasks.map(task => task.day !== DAYS[1] ? task :
    { ...task, plannedStart:task.plannedStart + shift })
  const eve = tasks.filter(task => task.day === DAYS[1])
  const last = eve.at(-1)
  const total = last.plannedStart + last.activeDurationMin - start
  const finishAt = startedAt == null ? null : startedAt + total * 60000
  const issues = validatePrep(state.settings,tasks,state.prep.P2416)
  if (start + total >= 1440) issues.push('Prep will finish on Christmas Day. Times marked +1d are after midnight.')
  return { tasks,eve,total,finishAt,issues }
}

export function validatePrep(settings = defaultSettings, tasks = prepTasks, peeledAt = null) {
  const issues = []
  // Put both dates on the same timeline, including overnight dependencies.
  const table = Object.fromEntries(tasks.map(task => {
    const start = londonInstant(task.day) / 60000 + task.plannedStart
    return [task.id,{ ...task, start, end:start + task.activeDurationMin }]
  }))
  issues.push(...validateIntervals(Object.values(table).map(task => ({ ...task, resources:['cook'] }))))
  const slots = prepReservations.map(([resource,from,to,event]) => {
    const range = table[from].passiveDurationMin
    const simmer = table[to].start - table[from].end
    if (Array.isArray(range) && (simmer < range[0] || simmer > range[1])) {
      issues.push(from + '–' + to + ' outside its cooking window.')
    }
    return { from,to,start:table[from].start,
      end:event === 'start' ? table[to].start : table[to].end,resources:[resource] }
  })
  issues.push(...validateIntervals(slots,settings))
  // A practice tick on a different day is not a real overnight storage time.
  const recorded = peeledAt != null && londonParts(peeledAt).date === DAYS[0]
  const potatoDeadline = recorded ? peeledAt + 86400000 : eveMidnight + potatoTime * 60000
  if (table.P2422.start * 60000 > potatoDeadline) {
    issues.push('This start puts the potatoes beyond 24 hours in water. ' +
      (recorded ? 'Based on your tick' : 'If peeled as planned') + ', cook them by ' +
      londonParts(potatoDeadline).time + ' on the 24th or use fresh potatoes.')
  }
  for (const task of Object.values(table)) {
    for (const [id,lag] of task.after ?? []) {
      if (task.start < table[id].end + lag) issues.push(task.id + ' starts too soon after ' + id)
    }
    for (const id of task.cooling ?? []) {
      if (task.start < table[id].end || task.end - table[id].start > 120) {
        issues.push(task.id + ' cooling deadline for ' + id + ' is invalid.')
      }
    }
  }
  return issues
}

export function validateSettings(settings) {
  return validDate(settings.date) && settings.date >= '2026-12-25' && validTime(settings.serve)
    && Number.isFinite(londonInstant(settings.date,settings.serve))
}
