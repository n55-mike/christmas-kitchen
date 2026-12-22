const formatter = new Intl.DateTimeFormat('en-GB', {
  timeZone:'Europe/London', year:'numeric', month:'2-digit', day:'2-digit',
  hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23'
})
const datePattern = /^\d{4}-\d\d-\d\d$/
export const validTime = time => typeof time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
export function validDate(date) {
  if (typeof date !== 'string' || !datePattern.test(date)) return false
  const value = new Date(date + 'T00:00:00Z')
  return Number.isFinite(+value) && value.toISOString().slice(0, 10) === date
}

export function londonParts(timestamp) {
  const parts = Object.fromEntries(formatter.formatToParts(timestamp).map(part => [part.type, part.value]))
  return { date: parts.year + '-' + parts.month + '-' + parts.day, time: parts.hour + ':' + parts.minute, parts }
}

export function londonInstant(date, time = '00:00') {
  if (!validDate(date) || !validTime(time)) return NaN
  const target = Date.parse(date + 'T' + time + ':00Z')
  let candidate = target
  for (let tries = 0; tries < 3; tries++) {
    const local = londonParts(candidate)
    if (local.date === date && local.time === time) return candidate
    candidate += target - Date.parse(local.date + 'T' + local.time + ':00Z')
  }
  return NaN
}

export function formatMinute(value) {
  const rounded = Math.floor(value)
  const day = Math.floor(rounded / 1440)
  const time = ((rounded % 1440) + 1440) % 1440
  const pad = number => String(number).padStart(2, '0')
  return pad(Math.floor(time / 60)) + ':' + pad(time % 60) + (day ? ' (' + (day > 0 ? '+' : '') + day + 'd)' : '')
}

export function durationText(seconds, showDays = false) {
  const value = Math.max(0, Math.floor(seconds))
  const pad = number => String(number).padStart(2, '0')
  const days = Math.floor(value / 86400)
  const hours = Math.floor(value / 3600)
  const minutes = Math.floor(value / 60) % 60
  const end = pad(minutes) + ':' + pad(value % 60)
  if (showDays && days) return days + 'd ' + pad(hours % 24) + ':' + end
  return hours || showDays ? pad(hours) + ':' + end : end
}

export function countdown(now, target, served) {
  if (served != null) return { label:'Dinner served', value:londonParts(served).time }
  if (now >= target + 1000) return { label:'Since target time', value:'+' + durationText((now - target) / 1000, true) }
  if (now >= target) return { label:'Dinner due', value:'00:00:00' }
  return { label:'Dinner in', value:durationText(Math.ceil((target - now) / 1000), true) }
}

export function simulatedNow(sim, realNow = Date.now()) {
  return sim.anchor + Math.max(0, realNow - sim.realAnchor) * sim.speed
}
