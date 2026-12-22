import { potatoGrams } from '../data/recipes.js'
import { defaultSettings, holdItems, preflight, prepTasks } from '../data/schedule.js'

export const safetyPairs = [[60,2700],[65,600],[70,120],[75,30],[80,6]]
export const coreReady = readings => Array.isArray(readings) && readings.length >= 3
  && readings.every(reading => safetyPairs.some(([temp,seconds]) => reading.temp >= temp && reading.seconds >= seconds))
const elapsed = (now,start,minutes) => Number.isFinite(start) && now >= start + minutes * 60000
const recent = (now,time,minutes) => Number.isFinite(time) && time <= now && elapsed(time,now - minutes * 60000,0)

// Hot food may drop below 63°C once, for up to two hours, before it is served.
// Count from the moment the dish left the heat, which is always the earlier time.
const HOLD_LIMIT = 120 * 60000
export const holdDishes = from => ({ DHOLD:['BEEF','CABBAGE','PUREE'],D36:['BEEF'],D38:['PORK'] })[from] ?? Object.keys(holdItems)
export const serveBy = (state,id) => {
  const source = state.tasks[holdItems[id].from]?.actualFinish
  return source == null ? null : source + HOLD_LIMIT
}
// A low reading that the cook has dealt with: left out of dinner, or served within the limit.
export function lowHoldSettled(state,id,now) {
  const check = state.holds[id]?.at(-1)
  if (!check || check.temp >= 63) return false
  if (check.action === 'out') return true
  const limit = serveBy(state,id)
  return check.action === 'serve' && limit != null && check.time >= limit - HOLD_LIMIT && now <= limit
}
export const unsettledLow = (state,ids,now) =>
  ids.filter(id => state.holds[id]?.at(-1)?.temp < 63 && !lowHoldSettled(state,id,now))
const gatedResource = {
  D01:'pork',D03:'pork',D05:'beef',D07:'beef',DREHEAT:'vegetables',
  D22:'vegetables',D24R:'vegetables',D26:'sides',D27:'gravy',D31:'sprouts',D32:'york',D37:'york'
}
const preflightFor = {
  D01:['supplier','weights','profile','ovens','probes','fridge','holding','portions','trays'],
  D05:['supplier','weights','profile','ovens','probes','fridge','holding','portions','trays'],
  D22:['ovens','portions','trays'],DREHEAT:['trays','fridge'],D26:['hob','holding'],D32:['packet','ovens']
}

export function startBlockers(task,state,plan,now) {
  if (!task || task.status !== 'pending') return []
  const blockers = []
  for (const [id,record] of Object.entries(state.tasks)) {
    if (id !== task.id && record.actualStart != null && record.actualFinish == null
        && (plan.byId[id]?.activeDurationMin ?? 0) > 0
        && task.activeDurationMin > 0) blockers.push('Finish “' + plan.byId[id].title + '” first.')
  }
  for (const dependency of task.dependencies) {
    if (dependency.forecastOnly) continue
    const parent = state.tasks[dependency.id]
    const stamp = dependency.event === 'start' ? parent?.actualStart : parent?.actualFinish
    if (!elapsed(now,stamp,dependency.lag)) {
      const title = plan.byId[dependency.id].title
      blockers.push(parent?.skipped ? 'Restore “' + title + '” in Completed and skipped.'
        : stamp == null ? (dependency.event === 'start' ? 'Start' : 'Finish') + ' “' + title + '” first.'
        : 'Wait ' + Math.ceil((stamp + dependency.lag * 60000 - now) / 60000) + ' more min after “' + title + '”.')
    }
  }
  const r = state.tasks
  const actualGates = {
    D04:[['D03 loaded',r.D03?.actualFinish,state.settings.porkHighMin]],
    D08:[['D07 loaded',r.D07?.actualFinish,state.settings.beefHighMin]],
    D30:[['D26',r.D26?.sidesOn,15]],
    D33:[['D27',r.D27?.graviesOn,15]],
    D34:[['D33 rolling boil',r.D33?.rollingBoil,4],['D33 chestnuts',r.D33?.chestnuts,2]],
    D37:[['D32 temperature setting',r.D32?.heatChanged,state.settings.yorkTransition]],
    D39:[['D37 load',r.D37?.packetLoaded,state.settings.yorkMin]]
  }
  for (const [id,stamp,minutes] of actualGates[task.id] ?? []) {
    if (!elapsed(now,stamp,minutes)) blockers.push(id + ' needs an actual start and ' + minutes + ' full min.')
  }
  const checks = [...(preflightFor[task.id] ?? [])]
  for (const key of checks) if (!state.settings.confirmations[key]) blockers.push('Check in Settings · ' + preflight[key])
  const resource = plan.reservations.find(item => item.id === gatedResource[task.id])
  if (resource) {
    for (const id of resource.resources) {
      if (!state.settings.available[id]) blockers.push(id + ' is unavailable.')
      if (resource.capacity != null && resource.capacity > state.settings.capacities[id]) blockers.push(id + ' capacity is too small.')
      for (const other of plan.reservations) {
        if (other.id === resource.id || !other.resources.includes(id)) continue
        if (state.tasks[other.from]?.actualStart != null && state.tasks[other.to]?.actualFinish == null) {
          blockers.push(id + ' is occupied by ' + other.label + '.')
        }
      }
    }
  }
  if (['D01','D05','D22','DREHEAT'].includes(task.id)
      && state.settings.guests * potatoGrams / 8000 > (state.settings.potatoKitKg ?? defaultSettings.potatoKitKg)) {
    blockers.push('This many potatoes won’t fit in the pan or on the tray. Check the size in Settings.')
  }
  if (['D26','D01','D05'].includes(task.id)
      && (!state.settings.available.HOLD || state.settings.capacities.HOLD < 8)) {
    blockers.push('Verify sufficient safe hot-holding capacity in Settings.')
  }
  if (['D26','D27','DREHEAT'].includes(task.id) && !state.tasks[task.id]?.readiness?.chilled) {
    blockers.push(task.id === 'DREHEAT' ? 'Confirm the potatoes were fully roasted and chilled safely yesterday.' : 'Confirm both dishes were cooled, refrigerated and stored safely.')
  }
  if (task.id === 'D21' && !coreReady(r.D21?.readiness?.BEEF)) blockers.push('Record passing time and temperature at three thick beef locations.')
  if (task.id === 'D25' && !coreReady(r.D25?.readiness?.PORK)) blockers.push('Record passing time and temperature at three thick pork locations.')
  if (task.id === 'D25' && r.D20?.crisp && !elapsed(now,r.D20.crisp.actualHeat,r.D20.crisp.minutes)) {
    blockers.push('Complete the chosen crackling finish from actual oven heat.')
  }
  return [...new Set(blockers)]
}

export function finishBlockers(task,state,now) {
  const record = state.tasks[task.id] ?? {}
  const ready = record.readiness ?? {}
  const result = []
  const explicit = message => { if (ready.confirmed !== true) result.push(message) }
  const time = (minutes,start = record.actualStart) => {
    if (!elapsed(now,start,minutes)) result.push('Wait for ' + minutes + ' full min from the recorded start.')
  }
  const hot = (ids,freshness = 10) => {
    for (const id of ids) {
      if (lowHoldSettled(state,id,now)) continue
      const check = state.holds[id]?.at(-1)
      const source = state.tasks[holdItems[id].from]?.actualFinish
      if (!check || !recent(now,check.time,freshness) || check.temp < 63 || (source != null && check.time < source)) {
        result.push(id + ' needs a recent hot-hold reading of at least 63°C.')
      }
    }
  }
  const addChecks = key => {
    if (!Array.isArray(ready[key]) || ready[key].length === 0) result.push('Record the latest ' + key.toLowerCase() + ' reading.')
  }
  switch (task.readinessGate) {
    case 'heat': explicit('Confirm actual oven temperature.'); break
    case 'probeBoth':
      if (state.tasks.D21?.actualFinish == null) addChecks('BEEF')
      if (state.tasks.D25?.actualFinish == null) addChecks('PORK')
      break
    case 'probePork': if (state.tasks.D25?.actualFinish == null) addChecks('PORK'); break
    case 'boil': explicit('Confirm the actual rolling boil.'); break
    case 'beef': if (!coreReady(ready.BEEF)) result.push('Enter safe held temperatures from three thick locations.'); break
    case 'pork':
      if (!coreReady(ready.PORK)) result.push('Enter safe held temperatures from three thick locations.')
      explicit('Confirm crackling is ready.')
      break
    case 'steamingSides': explicit('Confirm both sides are steaming throughout.'); break
    case 'pancetta':
      if (!timestamped(record.pancettaOn)) result.push('Log when pancetta goes on the heat.')
      break
    case 'crisp': explicit('Confirm the potatoes are crisp and steaming hot throughout.'); break
    case 'roots': {
      explicit('Confirm the roots are tender.')
      time(10,state.tasks.D30H?.honeyOn)
      break
    }
    case 'sproutStart':
      explicit('Confirm the gravies are steaming, the water boiled and the pancetta is cooked.')
      if (!elapsed(record.chestnuts,state.tasks.D31?.pancettaOn,6) || !timestamped(record.rollingBoil)) {
        result.push('Log rolling boil and chestnuts after at least 6 min of pancetta frying.')
      }
      break
    case 'sproutFinish':
      time(3)
      explicit('Confirm the sprouts are hot and finished after tossing.')
      break
    case 'earlyHold': hot(['BEEF','CABBAGE','PUREE']); break
    case 'beefHold':
    case 'porkHold': {
      const id = task.readinessGate === 'beefHold' ? 'BEEF' : 'PORK'
      const ref = id === 'BEEF' ? 'D21' : 'D25'
      const preferredRest = id === 'BEEF' ? 35 : 30
      if (elapsed(now,state.tasks[ref]?.actualFinish,preferredRest)) hot([id],5)
      break
    }
    case 'packet':
      explicit('Confirm puddings were removed and both gravies are steaming.')
      if (!timestamped(record.packetOut)) result.push('Log the actual packet endpoint when the puddings come out.')
      break
    case 'service':
      hot(Object.keys(holdItems))
      explicit('Confirm all dishes are ready and gravies are steaming.')
      break
  }
  return result
}
const timestamped = value => Number.isFinite(value)

export function prepBlockers(task,state,now,confirmed) {
  const result = []
  for (const [id,lag] of task.after ?? []) {
    const start = state.prep[id]
    if (!start) {
      const prior = prepById[id]
      const when = prior.day === task.day ? '' : ' on ' + prior.day.slice(-2) + ' Dec'
      result.push('First tick “' + prior.title + '”' + when + '.')
    }
    else if (!elapsed(now,start,lag)) result.push('Allow ' + lag + ' minutes after “' + prepById[id].title + '”.')
  }
  if (['P2421','P2425','P2426'].includes(task.id) && !state.settings.available.B) result.push('Oven B is unavailable. Check Settings.')
  if (['P2422','P2423'].includes(task.id) && !state.settings.available.H1) result.push('Hob 1 is unavailable. Check Settings.')
  if (['P2422','P2426'].includes(task.id) && state.settings.guests * potatoGrams / 8000 > (state.settings.potatoKitKg ?? defaultSettings.potatoKitKg)) result.push('Check the pan and tray size in Settings before cooking this quantity.')
  if (!task.cooling) return result
  if (!confirmed) result.push('Confirm these dishes are in the fridge at 5°C or lower.')
  for (const id of task.cooling) {
    if (!state.prep[id]) result.push('First record cooling start on ' + id + '.')
    else if (elapsed(now,state.prep[id],120) && now !== state.prep[id] + 120 * 60000) {
      result.push(id + ' exceeded the two-hour chilling deadline. Assess safe disposal before serving.')
    }
  }
  return result
}

export function tickTimers(state,now) {
  const expired = []
  for (const [id,timer] of Object.entries(state.timers)) {
    if (timer.status === 'running' && now >= timer.expiry) {
      timer.status = 'expired'
      timer.remaining = 0
      expired.push(id)
    } else if (timer.status === 'expired' && now < timer.expiry && timer.clockExpired !== false) {
      timer.status = 'running'
    }
  }
  return expired
}

export function timerAction(timer,action,now) {
  if (action === 'pause' && timer.status === 'running') {
    timer.remaining = Math.max(0,timer.expiry - now)
    timer.status = timer.remaining > 0 ? 'paused' : 'expired'
  } else if (action === 'resume' && timer.status === 'paused') {
    timer.expiry = now + timer.remaining
    timer.status = 'running'
  } else if (action === 'cancel') timer.status = 'cancelled'
  return timer
}

export function alertsDue(state,items,now) {
  const alerts = items.filter(item => item.at <= now && state.alerts[item.id] === undefined)
  for (const item of alerts) state.alerts[item.id] = now
  return alerts
}

export function scheduleReminder(state,plan,due,title,duration = 2) {
  let start = due
  const windows = [...plan.cook.map(task => ({
    start:plan.midnight + task.start * 60000,end:plan.midnight + task.end * 60000
  })), ...Object.values(state.reminders).filter(reminder => !reminder.done && !reminder.reason).map(reminder => ({
    start:reminder.due,end:reminder.due + reminder.duration * 60000
  }))]
  let collision
  while ((collision = windows.find(slot => start < slot.end && start + duration * 60000 > slot.start))) start = collision.end
  return { title,due:start,duration }
}

export const prepById = Object.fromEntries(prepTasks.map(task => [task.id,task]))
