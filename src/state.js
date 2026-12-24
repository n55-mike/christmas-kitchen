import { baseline } from '../data/baseline.js'
import { recipes } from '../data/recipes.js'
import { DAYS, defaultSettings, cookingTasks, prepTasks, preflight, holdItems } from '../data/schedule.js'
import { londonParts } from './clock.js'
import { validateSettings } from './planner.js'

export const VERSION = 3
export const keys = { live:'christmas-kitchen-live', test:'christmas-kitchen-test' }
export const copy = value => JSON.parse(JSON.stringify(value))
const ids = new Set([...cookingTasks,...prepTasks].map(task => task.id))
for (const id of ['P2412','D10','D11','D12','D14','D15','D16','D19','D24','D28','D32P','D35']) ids.add(id)
const eventEpoch = Date.UTC(2026,11,23)
const fingerprint = value => [...JSON.stringify(value)].reduce((n,c) => Math.imul(n ^ c.charCodeAt(0),16777619) >>> 0,2166136261).toString(16)
export const seedHash = fingerprint({ baseline,recipes,cookingTasks,prepTasks,defaultSettings })
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value)
const finite = (value,min,max) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
const integer = (value,min,max) => Number.isInteger(value) && finite(value,min,max)
const timestamp = value => finite(value,0,8640000000000000)
const safeText = (value,max=4000) => typeof value === 'string' && value.length <= max
const entries = (object, fn) => plain(object) && Object.entries(object).every(([key,value]) => fn(key,value))
const flags = object => entries(object, (key,value) => /^[\w. :+-]{1,120}$/.test(key) && (value === true || timestamp(value)))
const boolean = value => typeof value === 'boolean'

export function freshState(test = false, realNow = Date.now()) {
  return {
    schema:VERSION, seedHash, settings:copy(defaultSettings), tasks:{}, prep:{}, eveStartedAt:null, holds:{},
    checked:{}, timers:{}, alerts:{}, reminders:{}, history:[],
    sim:test ? { anchor:eventEpoch + 2 * 86400000 + 12 * 3600000,realAnchor:realNow,speed:0 } : null
  }
}

function settingsOK(settings) {
  return plain(settings) && integer(settings.guests,1,40) && validateSettings(settings)
    && plain(settings.weights) && ['PORK','BEEF'].every(id => integer(settings.weights[id],500,12000))
    && ['porkHigh','porkLow','beefHigh','beefLow'].every(key => integer(settings[key],140,240))
    && settings.porkHigh >= settings.porkLow && settings.beefHigh >= settings.beefLow
    && integer(settings.porkHighMin,20,90) && integer(settings.beefHighMin,15,90)
    && safeText(settings.supplier) && safeText(settings.voice)
    && integer(settings.porkMinutes,90,600) && integer(settings.beefMinutes,40,480)
    && integer(settings.yorkMin,1,90) && integer(settings.yorkMax,settings.yorkMin,90)
    && integer(settings.yorkTemp,80,250) && integer(settings.yorkTransition,5,90)
    && integer(settings.pigMinutes,10,90) && integer(settings.pigTemp,80,250) && integer(settings.pigPreheat,5,90)
    && finite(settings.volume,0,1)
    && finite(settings.potatoKitKg ?? defaultSettings.potatoKitKg,0.25,50)
    && Object.keys(defaultSettings.available).every(key => boolean(settings.available?.[key]))
    && Object.keys(defaultSettings.capacities).every(key => finite(settings.capacities?.[key],0,50))
    && entries(settings.confirmations,(key,value) => key in preflight && boolean(value))
    && entries(settings.quality,(key,value) => key in holdItems && integer(value,0,240))
    && entries(settings.overrides,(key,override) => ids.has(key) && key.startsWith('D') && plain(override)
      && (override.start == null || integer(override.start,0,2879))
      && (override.duration == null || integer(override.duration,0,240)))
    && ['alertEnabled','mute','speech','wake'].every(key => boolean(settings[key]))
    && Array.isArray(settings.extras) && settings.extras.length <= 100
    && settings.extras.every(extra => plain(extra) && safeText(extra.name,120) && /^extra-[\w-]{1,60}$/.test(extra.id))
}

function taskRecordOK(record) {
  if (!plain(record)) return false
  const timeKeys = ['actualStart','actualFinish','deferredUntil','chestnuts','rollingBoil','pancettaOn','fatIn','sidesOn','graviesOn','honeyOn','packetLoaded','rootsLoaded','potatoesLoaded','heatChanged','packetOut','skipAt']
  if (timeKeys.some(key => record[key] != null && !timestamp(record[key]))) return false
  if (record.actualFinish != null && !(timestamp(record.actualStart) && record.actualFinish >= record.actualStart)) return false
  if (record.skipped != null && !safeText(record.skipped)) return false
  if (record.notes != null && !safeText(record.notes)) return false
  if (record.readiness != null && !plain(record.readiness)) return false
  for (const key of ['PORK','BEEF']) {
    const readings = record.readiness?.[key]
    if (readings != null && !(Array.isArray(readings) && readings.length <= 30
        && readings.every(item => plain(item) && finite(item.temp,-20,150) && finite(item.seconds,0,3600)))) return false
  }
  if (record.crisp != null && !(plain(record.crisp) && integer(record.crisp.minutes,10,20)
      && timestamp(record.crisp.settingAt) && (record.crisp.actualHeat == null || timestamp(record.crisp.actualHeat)))) return false
  return true
}

export function parseBackup(input) {
  const envelope = typeof input === 'string' ? JSON.parse(input) : input
  const untrusted = envelope?.state ?? envelope
  if (!plain(untrusted) || ![1,2,VERSION].includes(untrusted.schema)) throw Error('Unsupported event schema.')
  if (envelope.state && (envelope.schema !== untrusted.schema || !safeText(envelope.seedHash,80)
      || envelope.seedHash !== untrusted.seedHash || !Number.isFinite(Date.parse(envelope.exportedAt)))) {
    throw Error('Invalid backup header.')
  }
  if (!safeText(untrusted.seedHash,80)) throw Error('Missing seed version.')
  const state = copy(untrusted)
  const legacy = state.schema < VERSION
  if (state.schema === 1) {
    const defaults = freshState()
    Object.assign(state, { schema:VERSION, reminders:state.reminders ?? {}, history:[] })
    state.settings = { ...defaults.settings,...state.settings }
  }
  if (legacy) {
    // Keep previous records for backup and audit. Never count an old potato roast
    // as proof that the new chilled potatoes were reheated.
    const migrate = settings => {
      if (!plain(settings) || !plain(settings.confirmations)) throw Error('Invalid legacy settings.')
      delete settings.available.C
      delete settings.available.AF
      delete settings.capacities.C
      delete settings.capacities.AF
      delete settings.confirmations.outdoor
      for (const key of ['rootsAirMinutes','rootsAirTemp','rootsAirTransition','fallback']) delete settings[key]
      settings.confirmations.trays = false
      settings.confirmations.portions = false
      if ((settings.yorkMin !== 7 || settings.yorkMax !== 7) && !state.tasks?.D37?.actualStart) {
        settings.yorkMin = settings.yorkMax = 7
        settings.confirmations.packet = false
      }
    }
    migrate(state.settings)
    for (const item of state.history ?? []) migrate(item.before)
    state.schema = VERSION
  }
  // v1.5.3 adds a separate outdoor-oven allocation without resetting saved progress.
  for (const settings of [state.settings,...(Array.isArray(state.history) ? state.history.map(item => item?.before) : [])]) {
    if (!plain(settings)) continue
    if (plain(settings.available) && !Object.hasOwn(settings.available,'OUT')) settings.available.OUT = true
    for (const key of ['pigMinutes','pigTemp','pigPreheat']) if (!Object.hasOwn(settings,key)) settings[key] = defaultSettings[key]
  }
  // v1.5.4 replaced the four-hour default for the unchanged 2 kg joint and v1.5.5 lengthens it.
  // Never rewrite a custom profile, history, or an already-started roast.
  if (state.seedHash !== seedHash && !state.tasks?.D03?.actualStart
      && [240,140].includes(state.settings?.porkMinutes) && state.settings.weights?.PORK === 2000
      && state.settings.porkHigh === 220 && state.settings.porkLow === 160
      && state.settings.porkHighMin === 30) {
    state.settings.porkMinutes = defaultSettings.porkMinutes
  }
  // v1.5.9 starts the pork at 200°C fan, the fan equivalent of 220°C.
  if (state.seedHash !== seedHash && !state.tasks?.D03?.actualStart
      && state.settings?.porkMinutes === defaultSettings.porkMinutes && state.settings.weights?.PORK === 2000
      && state.settings.porkHigh === 220 && state.settings.porkLow === 160
      && state.settings.porkHighMin === 30) {
    state.settings.porkHigh = defaultSettings.porkHigh
  }
  // The butcher's medium rare timing (20 + 80 min) replaces the v1.5.5 and v1.5.6 defaults.
  if (state.seedHash !== seedHash && !state.tasks?.D07?.actualStart
      && [145,80].includes(state.settings?.beefMinutes) && state.settings.weights?.BEEF === 2000
      && state.settings.beefHigh === 200 && state.settings.beefLow === 160
      && state.settings.beefHighMin === 20) {
    state.settings.beefMinutes = defaultSettings.beefMinutes
  }
  state.eveStartedAt ??= null
  if (!settingsOK(state.settings)
    || (state.eveStartedAt !== null && (!timestamp(state.eveStartedAt) || londonParts(state.eveStartedAt).date !== DAYS[1]))
    || !entries(state.tasks,(key,value) => ids.has(key) && key.startsWith('D') && taskRecordOK(value))
    || !entries(state.prep,(key,value) => ids.has(key) && key.startsWith('P') && timestamp(value))
    || !flags(state.checked) || !flags(state.alerts)
    || !entries(state.holds,(key,value) => key in holdItems && Array.isArray(value) && value.length <= 500
      && value.every(item => plain(item) && timestamp(item.time) && finite(item.temp,-20,150)
        && (item.notes == null || safeText(item.notes)) && (item.action == null || ['serve','out'].includes(item.action))))
    || !entries(state.timers,(key,value) => /^[\w.:-]{1,90}$/.test(key) && plain(value)
      && safeText(value.name,120) && ['running','paused','expired','cancelled'].includes(value.status)
      && timestamp(value.expiry) && finite(value.remaining,0,86400000))
    || !entries(state.reminders,(key,value) => /^rem-[\w-]{1,80}$/.test(key) && plain(value)
      && safeText(value.title,120) && timestamp(value.due) && integer(value.duration,1,20)
      && (value.done == null || timestamp(value.done)) && (value.reason == null || safeText(value.reason)))
    || !Array.isArray(state.history) || state.history.length > 100
    || state.history.some(item => !plain(item) || !timestamp(item.at) || !safeText(item.label,300)
      || !settingsOK(item.before) || !plain(item.diff) || JSON.stringify(item.diff).length > 20000)
    || !(state.sim == null || (plain(state.sim) && timestamp(state.sim.anchor)
      && timestamp(state.sim.realAnchor) && [0,1,10,60,300].includes(state.sim.speed)))) throw Error('Invalid event data.')
  const seedChanged = legacy || state.seedHash !== seedHash
  state.seedHash = seedHash
  return { state, seedChanged }
}

export function loadState(storage, namespace, now = Date.now()) {
  try {
    const saved = storage.getItem(keys[namespace])
    if (!saved) return { state:freshState(namespace === 'test',now), error:'' }
    const { state,seedChanged } = parseBackup(saved)
    if (namespace === 'live') state.sim = null
    if (namespace === 'test' && !state.sim) state.sim = freshState(true,now).sim
    return { state,error:seedChanged ? 'Your saved progress is here. Check the updated plan before cooking.' : '' }
  } catch (error) {
    return { state:freshState(namespace === 'test',now),error:'Saved data could not be read. ' + error.message }
  }
}

export function writeState(storage, namespace, state) {
  try {
    storage.setItem(keys[namespace],JSON.stringify(state))
    return ''
  } catch {
    return 'Storage is unavailable or full. Changes are in memory only. Export a backup before closing.'
  }
}

export function makeBackup(state, now = Date.now()) {
  return { schema:VERSION,seedHash:state.seedHash,exportedAt:new Date(now).toISOString(),state:copy(state) }
}

export function importState(current, incoming, policy) {
  const state = copy(incoming)
  state.sim = current.sim
  if (policy === 'replace') return state
  // Keep the current plan and current records on collisions. Import only missing records.
  const merged = copy(current)
  merged.eveStartedAt ??= state.eveStartedAt ?? null
  for (const key of ['tasks','prep','holds','checked','timers','alerts','reminders']) {
    merged[key] = { ...state[key],...merged[key] }
  }
  return merged
}
