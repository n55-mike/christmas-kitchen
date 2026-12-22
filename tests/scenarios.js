import { plan, validatePrep } from '../src/planner.js'
import { freshState } from '../src/state.js'
import { formatMinute, londonParts, londonInstant } from '../src/clock.js'
import { preflight, minute } from '../data/schedule.js'

const cases = [
  ['Verified assumptions',() => {}],
  ['Beef 30 min late',s => { s.settings.beefMinutes += 30 }],
  ['Pork 30 min late',s => { s.settings.porkMinutes += 30 }],
  ['Both joints 30 min late',s => { s.settings.beefMinutes += 30; s.settings.porkMinutes += 30 }],
  ['Potatoes need 10 minutes longer',s => { s.settings.overrides.DPOTOUT = {start:minute('17:54')} }],
  ['Oven B unavailable',s => { s.settings.available.B = false }],
  ['Both trays too heavy',s => { s.settings.capacities.B = 3 }],
  ['Hob 3 lost',s => { s.settings.available.H3 = false }],
  ['Yorkshires 12 min at 180°C',s => { Object.assign(s.settings,{yorkMin:12,yorkMax:12,yorkTemp:180}) }],
  ['Carving 10 min longer',s => { s.settings.overrides.D36 = {duration:15} }],
  ['Early beef with failed hot holding',s => {
    const at = time => londonInstant('2026-12-25',time)
    for (const [id,start,end] of [['D05','13:30','13:35'],['D06','13:35','13:50'],['D07','13:55','14:00'],
      ['D08','14:20','14:25'],['D21','15:45','15:50']]) {
      s.tasks[id] = { actualStart:at(start),actualFinish:at(end) }
    }
    s.holds.BEEF = [{time:at('16:30'),temp:60}]
  }],
  ['Ten guests, initial capacities',s => { s.settings.guests = 10; s.settings.confirmations.portions = false }]
]
console.log('Preparation:',validatePrep().length ? validatePrep().join(' / ') : 'no interval or cooling-deadline conflicts')
console.log('Scenario | Forecast | Potatoes load | Roots load | Yorkshire load | Conflicts')
for (const [label,configure] of cases) {
  const state = freshState()
  state.settings.confirmations = Object.fromEntries(Object.keys(preflight).map(key => [key,true]))
  state.settings.capacities.HOLD = 8
  configure(state)
  const p = plan(state)
  console.log([label,londonParts(p.forecast).time,...['DREHEAT','D24R','D37'].map(id => formatMinute(p.byId[id].end)),p.issues.join(' / ') || 'None'].join(' | '))
}
