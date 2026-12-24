import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { baseline } from '../data/baseline.js'
import { cookingTasks, prepTasks, DAYS, minute, preflight } from '../data/schedule.js'
import { recipes, cookingRecipes, shoppingItems, ingredientAmount } from '../data/recipes.js'
import { validateIntervals, plan, validatePrep, prepPlan } from '../src/planner.js'
import { countdown, londonInstant, londonParts, simulatedNow } from '../src/clock.js'
import { coreReady, startBlockers, finishBlockers, finishStops, prepBlockers, tickTimers, timerAction, alertsDue, scheduleReminder, unsettledLow } from '../src/kitchen.js'
import { freshState, writeState, loadState, parseBackup, makeBackup, importState, copy, keys } from '../src/state.js'
import { taskGroups, taskAction, prepRemaining, todayView, printView, recipesView, shoppingView } from '../src/view.js'

const at = time => londonInstant(DAYS[2],time)
const stamp = (time,seconds = 0) => at(time) + seconds * 1000
const completed = (start,finish = start,extras = {}) => ({ actualStart:at(start),actualFinish:at(finish),...extras })
const safe = () => Array.from({length:3},() => ({ temp:70,seconds:120 }))
function configured(overrides = {}) {
  const state = freshState()
  state.settings.confirmations = Object.fromEntries(Object.keys(preflight).map(key => [key,true]))
  state.settings.capacities.HOLD = 8
  Object.assign(state.settings,overrides)
  return state
}
const start = (p,id) => p.byId[id].start
const end = (p,id) => p.byId[id].end
const clean = p => assert.deepEqual(p.issues,[])
const clock = p => londonParts(p.forecast).time
const storage = () => {
  const data = new Map()
  return { getItem:key => data.get(key) ?? null, setItem:(key,value) => data.set(key,value) }
}

test('1. Three seeded agendas, exact order, all named menu entries and valid agenda links', () => {
  assert.equal(baseline.length,40)
  const all = [...cookingTasks,...prepTasks]
  const ids = new Set(all.map(task => task.id))
  assert.equal(ids.size,all.length)
  assert.deepEqual([...new Set(all.map(task => task.day))].sort(),DAYS)
  assert.deepEqual(recipes.map(recipe => recipe.id),['PORK','BEEF','POT','ROOT','SPROUT','CABBAGE','PUREE','BGRAVY','PGRAVY','YORK','PIGS','SAUCE'])
  assert.doesNotMatch(JSON.stringify(all),/turkey|sirloin|homemade (?:yorkshire|batter)/i)
  for (const task of all) for (const dependency of task.dependencies) assert.ok(ids.has(dependency.id),task.id)
  for (const recipe of recipes) {
    for (const [id] of recipe.steps) assert.ok(ids.has(id),recipe.id + ' ' + id)
    assert.ok(recipe.ingredients.some(item => shoppingItems().some(shop => shop.id === item.id)))
    assert.ok(recipe.equipment && recipe.advance && recipe.active && recipe.passive)
  }
})

test('2. Baseline reaches 18:00 with one cook, legal handoffs, explicit safety and holds', () => {
  const verified = plan(configured())
  clean(verified)
  assert.equal(verified.target,at('18:00'))
  assert.equal(verified.forecast,verified.target)
  assert.deepEqual(verified.unconfirmed,[])
  assert.ok(verified.unready.includes('D40'))
  assert.equal(plan().unconfirmed.length,12)
  assert.ok(plan().warnings.some(text => text.includes('rib of beef needs to stay hot')))
  assert.deepEqual(validatePrep(),[])
  const beds = [['D01','D03',30,'start'],['D05','D07',25,'start'],['D03','D04',30],
    ['D07','D08',20],
    ['DREHEAT','DPOTOUT',30],['D22','D24R',15,'start'],['D26','D30',15,'start'],
    ['D21','D36',25],['D25','D38',20],['D32','D37',20,'start'],['D37','D39',7]]
  for (const [first,second,minimum,event] of beds) {
    assert.ok(start(verified,second) - (event === 'start' ? start(verified,first) : end(verified,first)) >= minimum,first + ' ' + second)
  }
  assert.equal(end(verified,'D33R') - end(verified,'D24R'),38)
  assert.equal(start(verified,'D33R') - end(verified,'D30H'),10)
  assert.equal(end(verified,'D34') - start(verified,'D34'),3)
  assert.ok(end(verified,'D21') <= start(verified,'D22'))
  assert.equal(end(verified,'D30'),start(verified,'D31'))
  assert.equal(verified.reservations.find(item => item.id === 'beef').end,minute('16:50'))
  assert.ok(validateIntervals([
    { id:'X',start:1,end:5,resources:['A'],temperatures:[['X',200]] },
    { id:'Y',start:4,end:7,resources:['A'],temperatures:[['Y',160]] }
  ]).some(text => text.includes('incompatible')))
})

test('3a. Late beef, pork or both move dependent releases, move both trays and report a later service', () => {
  const nominal = plan(configured())
  for (const data of [
    { beefMinutes:175 },{ porkMinutes:270 },{ beefMinutes:175,porkMinutes:270 }
  ]) {
    const p = plan(configured(data))
    clean(p)
    assert.ok(p.forecast > nominal.forecast)
    assert.ok(start(p,'DREHEAT') > start(nominal,'DREHEAT'))
    if (data.beefMinutes) {
      assert.ok(start(p,'D24R') > start(nominal,'D24R'))
      assert.ok(start(p,'D22') >= end(p,'D21'))
      assert.equal(p.reservations.find(slot => slot.id === 'beef').end,end(p,'D21'))
    }
    if (data.porkMinutes) {
      assert.ok(start(p,'D37') > start(nominal,'D37'))
      assert.ok(start(p,'D32') >= end(p,'D25'))
      assert.ok(start(p,'D38') >= end(p,'D25') + 20)
    }
    assert.ok(end(p,'D33R') - end(p,'D24R') <= 45)
  }
})

test('3b. Preserve actual removal and surface failed early holding with corrective guidance', () => {
  const state = configured()
  state.tasks.D21 = completed('15:45','15:50',{readiness:{BEEF:safe()}})
  state.holds.BEEF = [{ time:at('16:30'),temp:59 }]
  const p = plan(state)
  assert.equal(p.byId.D21.actualFinish,at('15:50'))
  assert.ok(p.warnings.some(text => text.includes('rib of beef may wait')))
  assert.ok(p.issues.some(text => text.includes('BEEF hot holding below 63°C')))
  assert.ok(finishBlockers(p.byId.D40,state,at('18:00')).some(text => text.includes('BEEF')))
})

test('4. Timers start at the actual boil on Christmas Eve and both trays share B after beef', () => {
  const state = configured()
  const step = id => prepTasks.find(t=>t.id===id)
  const boil = londonInstant(DAYS[1],'16:00')
  state.prep.P2422 = boil - 60000
  state.prep.P2423 = boil
  assert.ok(prepBlockers(step('P2424'),state,boil + 599999).length)
  assert.deepEqual(prepBlockers(step('P2424'),state,boil + 600000),[])
  state.prep.P2424 = boil + 15*60000
  state.prep.P2425 = boil + 20*60000
  assert.ok(prepBlockers(step('P2426'),state,boil+34*60000).length)
  assert.deepEqual(prepBlockers(step('P2426'),state,boil+35*60000),[])
  state.prep.P2426 = boil + 35*60000
  assert.ok(prepBlockers(step('P2429'),state,boil+99*60000).length)
  assert.deepEqual(prepBlockers(step('P2429'),state,boil+100*60000),[])
  state.prep.P2429 = boil + 101*60000
  assert.ok(prepBlockers(step('P2430'),state,boil+222*60000,true).length)
  const p = plan(state)
  assert.deepEqual(p.reservations.filter(r=>r.resources.includes('B')).map(r=>r.id),['beef','vegetables'])
  assert.deepEqual(p.reservations.filter(r=>r.resources.includes('OUT')).map(r=>r.id),['pigs'])
  assert.ok(p.tasks.filter(t=>t.resources.some(r=>r.resource==='OUT')).every(t=>t.recipeId==='PIGS'))
  assert.equal(p.byId.DREHEAT.resources[0].temp,190)
  assert.equal(p.byId.D24R.resources[0].temp,190)
  assert.ok(startBlockers(p.byId.DREHEAT,state,p,at('17:08')).some(x=>x.includes('chilled')))
  const unavailable = configured()
  unavailable.settings.available.B = false
  assert.ok(plan(unavailable).issues.some(text => text.includes('unavailable B')))
  unavailable.settings.available.H3 = false
  assert.ok(plan(unavailable).issues.some(text => text.includes('unavailable H3')))
  const york = plan(configured({ yorkMin:12,yorkMax:12,yorkTemp:180 }))
  clean(york)
  assert.equal(york.reservations.find(r => r.id === 'york').temperatures[0][1],180)
  assert.equal(clock(york),'18:05')
  assert.ok(start(york,'D39') >= end(york,'D37') + 12)
  assert.ok(start(york,'D32') >= end(york,'D25'))
})

test('5. Meat gates require three safe time/temperature pairs; no time-based completion', () => {
  const state = configured()
  state.tasks.D07 = completed('13:55','14:00')
  state.tasks.D08 = completed('14:20','14:25')
  state.tasks.D21 = { readiness:{ BEEF:[{temp:49,seconds:0}] } }
  let p = plan(state)
  assert.ok(startBlockers(p.byId.D21,state,p,at('16:25')).some(text => text.includes('50–52°C')))
  state.tasks.D21.readiness.BEEF = [{temp:70,seconds:119},...safe().slice(1)]
  assert.equal(coreReady(state.tasks.D21.readiness.BEEF),false)
  state.tasks.D21.readiness.BEEF = [{temp:75,seconds:30},{temp:65,seconds:600},{temp:80,seconds:6}]
  assert.equal(coreReady(state.tasks.D21.readiness.BEEF),true)
  p = plan(state)
  assert.deepEqual(startBlockers(p.byId.D21,state,p,at('16:25')),[])
  assert.equal(p.byId.D21.status,'pending')
  assert.equal(coreReady(Array(3).fill({temp:56,seconds:600})),false)
  state.tasks.D20 = { crisp:{ minutes:15,settingAt:at('16:25'),actualHeat:at('16:40') } }
  state.tasks.D04 = completed('13:20','13:25')
  state.tasks.D25 = { readiness:{PORK:safe()} }
  p = plan(state)
  assert.ok(start(p,'D25') >= minute('16:55'))
  assert.ok(startBlockers(p.byId.D25,state,p,at('16:54')).some(text => text.includes('crackling')))
  state.tasks.D25.actualStart = at('16:55')
  assert.ok(finishBlockers(p.byId.D25,state,at('16:56')).some(text => text.includes('crackling is ready')))
  state.tasks.D25.readiness.confirmed = true
  assert.deepEqual(finishBlockers(p.byId.D25,state,at('16:56')),[])
  const prep = prepTasks.find(task => task.id === 'P2413')
  const on24 = londonInstant('2026-12-24','13:30')
  state.prep.P2407 = state.prep.P2408 = on24
  assert.ok(prepBlockers(prep,state,on24 + 121 * 60000,true).some(text => text.includes('two-hour')))
  assert.deepEqual(prepBlockers(prep,state,on24 + 80 * 60000,true),[])
})

test('6. Longer carving and sprout work replan, actual records and fixed collection stay in place', () => {
  for (const id of ['D36','D34']) {
    const p = plan(configured({ overrides:{ [id]:{duration:15} } }))
    clean(p)
    assert.ok(p.forecast > p.target)
    assert.equal(end(p,id) - start(p,id),15)
    assert.ok(start(p,'D40') >= end(p,id))
  }
  const impossible = plan(configured({ serve:'02:00' }))
  assert.ok(impossible.forecast > impossible.target)
  assert.ok(start(impossible,'D04') - end(impossible,'D03') >= 30)
  const state = configured({ serve:'19:00' })
  state.tasks.D01 = completed('12:15','12:25')
  assert.equal(start(plan(state),'D01'),minute('12:15'))
  assert.equal(prepTasks.find(task => task.id === 'P2302').plannedStart,minute('11:00'))
  for (const guests of [6,10]) {
    const p = plan(configured({ guests }))
    assert.ok(p.warnings.some(text => text.includes('new guest count')))
    if (guests === 10) assert.ok(p.issues.some(text => text.includes('2.19 kg')))
  }
  const state2 = configured()
  const p2 = plan(state2)
  const check = scheduleReminder(state2,p2,at('16:45'),'Stir')
  assert.ok(check.due >= at('16:55'))
})

test('7. Absolute countdown, accelerated clock, multiple overdue tasks, deduplication and timer recovery', () => {
  assert.equal(countdown(at('00:00'),at('18:00')).value,'18:00:00')
  assert.equal(countdown(at('18:00'),at('18:00')).label,'Dinner due')
  assert.equal(countdown(stamp('18:00',20),at('18:00')).value,'+00:00:20')
  assert.equal(countdown(stamp('18:10'),at('18:00'),at('18:04')).value,'18:04')
  assert.equal(londonInstant('2027-06-25','18:00'),Date.parse('2027-06-25T17:00:00Z'))
  assert.ok(Number.isNaN(londonInstant('2027-03-28','01:20')))
  const sim = {anchor:at('12:00'),realAnchor:0,speed:60}
  assert.equal(simulatedNow(sim,20 * 1000),at('12:20'))
  const state = configured()
  assert.ok(taskGroups(state,plan(state),at('15:30')).overdue.length > 3)
  const events = [{id:'first',at:at('12:15')},{id:'second',at:at('12:25')}]
  assert.equal(alertsDue(state,events,at('12:30')).length,2)
  assert.equal(alertsDue(state,events,at('12:45')).length,0)
  state.timers.try = { name:'Try',status:'running',expiry:at('13:00'),remaining:300000 }
  timerAction(state.timers.try,'pause',at('12:58'))
  timerAction(state.timers.try,'resume',at('13:04'))
  assert.equal(state.timers.try.expiry,at('13:06'))
  const restored = parseBackup(JSON.stringify(makeBackup(state))).state
  assert.deepEqual(tickTimers(restored,at('13:20')),['try'])
  assert.equal(restored.timers.try.status,'expired')
  tickTimers(restored,at('13:05'))
  assert.equal(restored.timers.try.status,'running')
})

test('8a. Separate storage namespaces, validated round-trip, migration, merge, reset and denied storage', () => {
  const disk = storage()
  const state = configured()
  state.prep.P2301 = at('09:30')
  state.checked['shop:potatoes'] = true
  state.timers.test = { name:'Test',status:'running',expiry:at('13:00'),remaining:60000 }
  assert.equal(writeState(disk,'live',state),'')
  const restored = loadState(disk,'live').state
  assert.deepEqual(restored,state)
  assert.notEqual(keys.live,keys.test)
  const sim = loadState(disk,'test').state
  assert.deepEqual(sim.prep,{})
  sim.settings.guests = 6
  writeState(disk,'test',sim)
  assert.equal(loadState(disk,'live').state.settings.guests,8)
  delete restored.prep.P2301
  writeState(disk,'live',restored)
  assert.deepEqual(loadState(disk,'live').state.prep,{})
  const incoming = parseBackup(JSON.stringify(makeBackup(state))).state
  assert.deepEqual(importState(sim,incoming,'replace').prep,state.prep)
  assert.equal(importState(sim,incoming,'merge').settings.guests,6)
  assert.throws(() => parseBackup('{bad'))
  assert.throws(() => parseBackup(JSON.stringify({...incoming,schema:999})),/Unsupported/)
  assert.throws(() => parseBackup({...incoming,timers:{bad:{name:'Bad',expiry:'forever'}}}),/Invalid/)
  const v1 = copy(incoming)
  v1.schema = 1
  delete v1.reminders
  delete v1.settings.porkHigh
  assert.equal(parseBackup(v1).state.settings.porkHigh,200)
  assert.match(writeState(null,'live',state),/memory only/)
  assert.match(loadState(null,'live').error,/could not be read/)
  assert.deepEqual(freshState().checked,{})
})

test('8b. Print renders all dishes, preparation and references; timer and safety UI controls remain accessible', () => {
  const s = configured()
  const p = plan(s)
  const page = todayView(s,p,at('12:00'),DAYS[2])
  assert.match(page,/data-phase="Up next"/)
  assert.match(page,/<details id="schedule"/)
  assert.match(page,/<details id="kitchen-station"/)
  assert.match(page,/aria-pressed="true"/)
  const printed = printView(s,p)
  assert.match(printed,/Christmas Day agenda/)
  for (const recipe of recipes) {
    assert.equal(recipesView(s).includes(recipe.title),!recipe.bought)
    assert.ok(printed.includes(recipe.title))
  }
  const css = readFileSync(new URL('../style.css',import.meta.url),'utf8')
  assert.match(css,/min-height:44px/)
  assert.match(css,/prefers-reduced-motion/)
  assert.match(css,/@media print/)
  const app = readFileSync(new URL('../src/app.js',import.meta.url),'utf8')
  assert.match(app,/I want to clear this event/)
  assert.match(app,/visibilitychange/)
  const alerts = readFileSync(new URL('../src/alerts.js',import.meta.url),'utf8')
  assert.match(alerts,/Wake lock unavailable/)
  assert.match(alerts,/settings.mute/)
})

test('Due controls show direct actions; checks and the rest of the agenda stay accessible', () => {
  const state = configured()
  let p = plan(state)
  const due = todayView(state,p,at('13:40'),DAYS[2])
  assert.match(due,/data-phase="Due now"/)
  assert.match(due,/data-action="quick-start" data-id="D01"/)
  assert.match(due,/data-action="dismiss-task" data-id="D01"/)
  state.tasks.D01 = { actualStart:at('13:40') }
  p = plan(state)
  const active = todayView(state,p,at('13:42'),DAYS[2])
  assert.match(active,/data-phase="In progress"/)
  assert.match(active,/data-action="quick-finish" data-id="D01"/)
  assert.deepEqual(taskAction({...p.byId.D03,blockers:[]}),['task','Check & start'])
  assert.deepEqual(taskAction({...p.byId.D21,blockers:[]}),['task','Check & start'])
  assert.deepEqual(taskAction({...p.byId.D40,status:'active',blockers:[]}),['task','Check & finish'])
  assert.match(todayView(configured(),plan(configured()),at('16:00'),DAYS[2]),/<details id="more-due"/)
  assert.match(todayView(freshState(),plan(),at('12:00'),DAYS[2]),/#settings\/preflight/)
})

test('Recipes open individually; directory search and full print plan remain available', () => {
  const state = configured()
  const index = recipesView(state)
  assert.match(index,/href="#recipes\/POT"/)
  assert.equal(cookingRecipes.length,9)
  for (const recipe of cookingRecipes) {
    const image = './images/recipes/' + recipe.id + '.jpg'
    assert.ok(index.includes(image),recipe.id)
    assert.ok(recipesView(state,'',recipe.id).includes(image),recipe.id)
    assert.equal(readFileSync(new URL('../' + image,import.meta.url)).readUInt16BE(0),0xffd8)
  }
  for (const id of ['YORK','SAUCE']) {
    assert.ok(!index.includes('#recipes/' + id))
    assert.doesNotMatch(recipesView(state,'',id),new RegExp('data-check="recipe:' + id))
  }
  assert.doesNotMatch(index,/data-check="recipe:/)
  const detail = recipesView(state,'','POT')
  assert.match(detail,/<h1>Crispy roast potatoes<\/h1>/)
  assert.match(detail,/data-check="recipe:POT:/)
  assert.match(detail,/href="#recipes"/)
  assert.doesNotMatch(detail,/data-check="recipe:ROOT:/)
  assert.match(recipesView(state,'celeriac'),/href="#recipes\/PUREE"/)
  assert.doesNotMatch(recipesView(state,'celeriac'),/href="#recipes\/PORK"/)
})

test('9. Shopping quantities reconcile with recipes and scale without changing the order', () => {
  const shop = Object.fromEntries(shoppingItems().map(item => [item.id,item]))
  assert.equal(shop.butter.amount,165)
  assert.equal(shop.flour.amount,60)
  assert.equal(shop['red-vinegar'].amount,4)
  assert.equal(shop.thyme.amount,4)
  assert.equal(shop.shallots.amount,4)
  assert.equal(shop.neutral.amount,2)
  assert.equal(shop.celeriac.purchase,1500)
  assert.equal(shop.wine.pack,750)
  assert.equal(ingredientAmount(shop.potatoes,6),'1.31 kg')
  assert.equal(ingredientAmount(shop.potatoes,8),'1.75 kg')
  assert.equal(ingredientAmount(shop.potatoes,10),'2.19 kg')
  assert.equal(ingredientAmount(shop.fat,8),'90 g–110 g')
  assert.equal(shop.yorks.ready,true)
  assert.equal(shop['apple-sauce'].ready,true)
  assert.equal(shop.horseradish.ready,true)
  assert.equal(ingredientAmount(shop.pork,6),'2 kg')
  assert.equal(ingredientAmount(shop.beef,10),'2 kg')
  const html = shoppingView(configured())
  assert.match(html,/Ready-made/)
  assert.match(html,/allergens/)
  assert.doesNotMatch(html,/AI service|prior chats|@[A-Za-z]/)
})

test('Potatoes use one hob ring and a single pan and tray at the eight-person load', () => {
  const state = configured()
  const p = plan(state)
  assert.equal(p.reservations.find(slot => slot.id === 'vegetables').capacity,3.55)
  assert.match(prepTasks.find(t=>t.id==='P2425').title,/one roomy tray/)
  assert.match(prepTasks.find(t=>t.id==='P2422').instructions,/one large saucepan/)
  assert.equal(p.forecast,p.target)
  state.settings.guests = 10
  const overloaded = plan(state)
  assert.ok(overloaded.issues.some(issue => issue.includes('one pan and one tray')))
  assert.ok(startBlockers(overloaded.byId.DREHEAT,state,overloaded,at('15:20')).some(issue => issue.includes('the pan or on the tray')))
  state.settings.potatoKitKg = 2.25
  assert.ok(plan(state).issues.some(x=>x.includes('4.44 kg on B')))
  state.settings.capacities.B = 4.5
  clean(plan(state))
  const previous = copy(state)
  delete previous.settings.potatoKitKg
  assert.equal(parseBackup(previous).state.settings.guests,10)
  assert.ok(plan(parseBackup(previous).state).issues.some(issue => issue.includes('2.19 kg')))
})

test('Baseline operational walkthrough honours every actual-start, finish and release gate', () => {
  const state = configured()
  const slots = plan(state)
  const heat = new Set(['D03','D07','DREHEAT','D24R','D37','DPIGLOAD'])
  for (const task of slots.tasks) {
    const begin = slots.midnight + task.start * 60000
    const finish = slots.midnight + task.end * 60000
    const record = state.tasks[task.id] = { readiness:{ confirmed:true,BEEF:safe(),PORK:safe(),chilled:true } }
    const actualPlan = plan(state)
    assert.deepEqual(startBlockers(actualPlan.byId[task.id],state,actualPlan,begin),[],task.id)
    record.actualStart = begin
    if (heat.has(task.id)) assert.equal(record.readiness.confirmed,true)
    if (task.id === 'DREHEAT') record.potatoesLoaded = finish
    if (task.id === 'D26') record.sidesOn = finish
    if (task.id === 'D27') record.graviesOn = finish
    if (task.id === 'D30H') record.honeyOn = finish
    if (task.id === 'D31') record.pancettaOn = finish
    if (task.id === 'D32') record.heatChanged = begin
    if (task.id === 'D33') { record.rollingBoil = begin; record.chestnuts = begin + 60000 }
    if (task.id === 'D37') record.packetLoaded = finish
    if (task.id === 'D39') record.packetOut = finish
    if (['DHOLD','D36','D38','D40'].includes(task.id)) {
      for (const id of ['BEEF','PORK','POT','ROOT','CABBAGE','PUREE','SPROUT','BGRAVY','PGRAVY','YORK','PIGS']) {
        state.holds[id] = [{time:finish,temp:65}]
      }
    }
    assert.deepEqual(finishBlockers(task,state,finish),[],task.id)
    record.actualFinish = finish
  }
  assert.equal(state.tasks.D40.actualFinish,at('18:00'))
  clean(plan(state))
})

test('A seven-minute packet timer is measured from the real loading time', () => {
  const state = configured()
  const p = plan(state)
  assert.equal(end(p,'D37'),minute('17:47'))
  assert.equal(start(p,'D39'),minute('17:54'))
  state.tasks.D37 = completed('17:46','17:48',{packetLoaded:at('17:48')})
  state.tasks.D38 = completed('17:48','17:53')
  state.tasks.D33 = completed('17:30','17:34')
  const actual = plan(state)
  assert.equal(actual.byId.D39.dueMinute,minute('17:55'))
  assert.ok(startBlockers(actual.byId.D39,state,actual,stamp('17:54',59)).length)
  assert.deepEqual(startBlockers(actual.byId.D39,state,actual,at('17:55')),[])
})

test('Forecast changes postpone alerts and cards, but genuine missed actions stay overdue', () => {
  const s = configured({beefMinutes:175})
  const now = at('17:09')
  const p = plan(s,now)
  const groups = taskGroups(s,p,now)
  assert.ok(groups.overdue.some(task=>task.id==='D01'))
  assert.ok(groups.upcoming.some(task=>task.id==='DREHEAT'))
  assert.ok(p.byId.DREHEAT.dueMinute >= minute('17:38'))
  s.tasks.D01 = {skipped:'accidental'}
  const skipped = plan(s)
  assert.ok(skipped.issues.some(text=>text.includes('Restore')))
  assert.match(todayView(s,skipped,now,DAYS[2]),/data-action="restore-task"/)
  delete s.tasks.D01.skipped
  assert.deepEqual(plan(s).issues,[])
})

test('Older saved progress and undo history migrate to two ovens without certifying equipment', () => {
  const old = configured()
  old.schema=2
  old.seedHash='previous'
  old.checked['shop:potatoes']=true
  old.settings.fallback='outdoor'
  old.settings.available.C=true
  old.settings.capacities.C=3.5
  old.settings.confirmations.outdoor=true
  old.settings.yorkMin=5
  old.settings.yorkMax=8
  old.tasks.D19=completed('16:10','16:15')
  old.history.push({at:at('13:00'),label:'Old plan',before:copy(old.settings),diff:{}})
  const {state,seedChanged}=parseBackup(old)
  assert.ok(seedChanged)
  assert.ok(state.checked['shop:potatoes'])
  assert.equal(state.tasks.D19.actualFinish,at('16:15'))
  assert.equal(plan(state).byId.DREHEAT.status,'pending')
  for (const settings of [state.settings,state.history[0].before]) {
    assert.equal(settings.available.C,undefined)
    assert.equal(settings.confirmations.trays,false)
    assert.equal(settings.yorkMin,7)
    assert.equal(settings.yorkMax,7)
  }
  assert.deepEqual(parseBackup(makeBackup(state)).state,state)
})

test('Both trays wait for the beef, confirmed temperature, storage and available space', () => {
  const s=configured()
  s.tasks.D05=completed('14:20','14:25')
  const p=plan(s)
  assert.ok(startBlockers(p.byId.D22,s,p,at('16:50')).some(text=>text.includes('occupied')))
  assert.equal(p.byId.DREHEAT.readinessGate,'heat')
  assert.ok(finishBlockers(p.byId.DPOTOUT,s,at('17:45')).some(text=>text.includes('steaming')))
  s.settings.capacities.B=3
  const small=plan(s)
  assert.ok(startBlockers(small.byId.DREHEAT,s,small,at('17:08')).some(text=>text.includes('capacity')))
  assert.equal(small.reservations.find(x=>x.id==='vegetables').capacity,3.55)
})

test('Each production JavaScript module parses',async()=>{
  const {execFileSync}=await import('node:child_process')
  const {fileURLToPath}=await import('node:url')
  for (const name of ['src/app.js','src/kitchen.js','src/view.js','src/planner.js','src/state.js','src/alerts.js','src/clock.js','sw.js']) {
    execFileSync(process.execPath,['--check',fileURLToPath(new URL('../'+name,import.meta.url))])
  }
})

test('Three-day workload, recipe dates and print plan agree, including collection time', () => {
  const state = configured()
  const p = plan(state)
  const all = [...prepTasks,...p.tasks]
  const totals = DAYS.map(day => all.filter(t => t.day === day).reduce((sum,t) => sum + t.activeDurationMin,0))
  assert.deepEqual(totals,[185,183,198])
  const printed = printView(state,p)
  const summaries = ['09:30–15:35 · 3 hr 5 min including collection and shopping',
    '3 hr 3 min hands-on','3 hr 18 min hands-on across the day']
  for (const [i,day] of DAYS.entries()) {
    assert.ok(todayView(state,p,at('09:00'),day).includes(summaries[i]))
    assert.ok(printed.includes(summaries[i]))
  }
  const early = prepTasks.filter(t => t.day === DAYS[0]).map(t => t.id)
  for (const id of ['P2416','P2403','P2405','P2306']) assert.ok(early.includes(id))
  assert.equal(prepTasks.some(t => t.recipeId === 'ROOT'),false)
  assert.equal(start(p,'DROOTPREP'),minute('14:25'))
  assert.ok(end(p,'D05') <= start(p,'DROOTPREP') && end(p,'DROOTPREP') < start(p,'D04'))
  assert.ok(p.byId.D18.dependencies.some(d => d.id === 'DROOTPREP'))
  assert.equal(clock(p),'18:00')
})

test('Walk both checklists in order, honouring overnight prep, simmer times and cooling reminders', () => {
  const state = configured()
  const task = id => prepTasks.find(t => t.id === id)
  const time = t => londonInstant(t.day) + t.plannedStart * 60000
  assert.match(prepBlockers(task('P2422'),state,time(task('P2422'))).join(' '),/23 Dec/)
  for (const item of prepTasks) {
    const now = time(item) + (item.id === 'P2429' ? 0 : item.activeDurationMin * 60000)
    assert.deepEqual(prepBlockers(item,state,now,true),[],item.id)
    state.prep[item.id] = now
  }
  assert.equal(time(task('P2430')) - state.prep.P2429,45*60000)
  assert.deepEqual(validatePrep(),[])
  state.prep.P2412 = time(task('P2418'))
  assert.deepEqual(parseBackup(makeBackup(state)).state.prep,state.prep)
})

test('Start Now moves every Eve slot and printed time by the same amount, preserving all other dates', () => {
  const state = configured()
  const p = plan(state)
  const original = copy(prepTasks)
  const initial = todayView(state,p,londonInstant(DAYS[1],'09:44'),DAYS[1])
  assert.match(initial,/Start Now/)
  assert.match(initial,/3 hr 45 min total/)
  assert.match(initial,/10:00–13:45/)
  for (const startTime of ['00:00','08:15','10:00','11:42','13:59']) {
    state.eveStartedAt = londonInstant(DAYS[1],startTime) + 23000
    const prep = prepPlan(state)
    assert.equal(prep.total,225)
    assert.deepEqual(prep.issues,[])
    assert.deepEqual(prep.tasks,original.map(t => t.day === DAYS[1] ?
      {...t,plannedStart:t.plannedStart + minute(startTime) - minute('10:00')} : t))
    assert.equal(prep.finishAt,state.eveStartedAt + 225*60000)
    assert.equal(prepRemaining(prep.finishAt,state.eveStartedAt),'03:45:00 left')
    assert.equal(prepRemaining(prep.finishAt,state.eveStartedAt+3600000),'02:45:00 left')
    assert.equal(prepRemaining(prep.finishAt,prep.finishAt+1),'Estimated finish reached')
    const printed = printView(state,p)
    const screen = todayView(state,p,state.eveStartedAt,DAYS[1])
    assert.ok(screen.includes('Finish around ' + londonParts(prep.finishAt).time))
    assert.match(screen,/Undo start/)
    assert.doesNotMatch(screen,/Start Now/)
    for (const task of prep.eve) {
      const time = londonParts(state.eveStartedAt+(task.plannedStart-minute(startTime))*60000).time
      assert.ok(printed.includes(time + ' · <strong>' + task.title + '</strong>'))
      assert.ok(screen.includes('class="row-time">' + time + '</time>'))
    }
    assert.deepEqual(plan(state),p)
  }
  assert.deepEqual(prepTasks,original)
  assert.deepEqual(state.prep,{})
  assert.deepEqual(state.timers,{})
  for (const day of [DAYS[0],DAYS[2]]) assert.doesNotMatch(todayView(state,p,at('09:00'),day),/Start Now|Undo start/)
})

test('Eve start persists in its own mode and survives backup, merge and undo without moving timers', () => {
  const disk = storage()
  const s = configured()
  s.eveStartedAt = londonInstant(DAYS[1],'11:42')
  s.prep.P2421 = s.eveStartedAt + 2000
  s.timers.P2421 = {name:'Check oven',status:'running',expiry:s.prep.P2421+1800000,remaining:1800000}
  assert.equal(writeState(disk,'live',s),'')
  assert.deepEqual(loadState(disk,'live').state,s)
  assert.equal(loadState(disk,'test').state.eveStartedAt,null)
  const restored = parseBackup(makeBackup(s)).state
  assert.deepEqual(restored,s)
  const other = configured()
  assert.equal(importState(other,s,'merge').eveStartedAt,s.eveStartedAt)
  other.eveStartedAt = londonInstant(DAYS[1],'12:30')
  assert.equal(importState(other,s,'merge').eveStartedAt,other.eveStartedAt)
  assert.equal(importState(other,s,'replace').eveStartedAt,s.eveStartedAt)
  delete restored.eveStartedAt
  assert.equal(parseBackup(restored).state.eveStartedAt,null)
  assert.deepEqual(prepPlan(restored).tasks,prepTasks)
  assert.deepEqual(restored.timers,s.timers)
  assert.deepEqual(restored.prep,s.prep)
  for (const bad of ['no',at('10:00'),-1]) assert.throws(()=>parseBackup({...s,eveStartedAt:bad}),/Invalid event/)
})

test('Read-only preview, late potato check, midnight rollover and actual completion', () => {
  const state = configured()
  const before = copy(state)
  const preview = londonInstant('2026-12-22','12:30')
  const p = plan(state)
  const page = todayView(state,p,preview,DAYS[1],null,preview)
  assert.match(page,/Preview · 12:30 · Finish around 16:15/)
  assert.match(page,/data-id="P2421" disabled/)
  assert.match(printView(state,p,preview),/12:30–16:15/)
  assert.deepEqual(state,before)
  state.eveStartedAt = londonInstant(DAYS[1],'15:00')
  assert.match(prepPlan(state).issues.join(' '),/14:30/)
  state.prep.P2416 = londonInstant(DAYS[0],'16:30')
  assert.deepEqual(prepPlan(state).issues,[])
  state.eveStartedAt = londonInstant(DAYS[1],'22:05')
  const late = todayView(state,p,state.eveStartedAt,DAYS[1])
  assert.match(late,/Finish around 01:50 \(\+1d\)/)
  assert.match(late,/16:30 on the 24th/)
  for (const t of prepPlan(state).eve) state.prep[t.id] = state.eveStartedAt
  const done = todayView(state,p,state.eveStartedAt,DAYS[1])
  assert.match(done,/Prep complete/)
  assert.doesNotMatch(done,/data-prep-finish|Undo start|Start Now/)
})

test('A low hot-hold reading can be dealt with, so dinner is never stuck', () => {
  const state = configured()
  state.tasks.D30 = completed('17:15','17:20')
  state.tasks.DHOLD = { actualStart:at('17:28') }
  state.holds.PUREE = [{time:at('17:29'),temp:70}]
  state.holds.CABBAGE = [{time:at('17:29'),temp:61}]
  const finish = (id,time) => finishBlockers(plan(state).byId[id],state,at(time))
  assert.ok(finish('DHOLD','17:30').some(text => text.includes('CABBAGE')))
  state.holds.CABBAGE[0].action = 'serve'
  assert.deepEqual(finish('DHOLD','17:30'),[])
  assert.ok(plan(state).warnings.some(text => text.includes('Serve it by 19:20')))
  assert.ok(finish('DHOLD','19:21').length,'two hours after leaving the heat it is no longer accepted')
  state.holds.CABBAGE[0].action = 'out'
  assert.deepEqual(finish('DHOLD','19:30'),[])
  assert.deepEqual(parseBackup(makeBackup(state)).state.holds,state.holds)
  state.holds.CABBAGE.push({time:at('17:35'),temp:58})
  assert.deepEqual(unsettledLow(state,['CABBAGE'],at('17:36')),['CABBAGE'],'a new low reading needs a new decision')
  assert.throws(() => parseBackup({...state,holds:{BEEF:[{time:1,temp:60,action:'ignore'}]}}),/Invalid/)
})

test('Medium rare beef: 20 + 80 minutes, a 50°C centre and a rest below 63°C raise no conflict or block', () => {
  const state = configured()
  assert.equal(start(plan(state),'D21') - end(plan(state),'D07'),100)
  state.tasks.D21 = { actualStart:at('16:25'),readiness:{BEEF:[{temp:48,seconds:0}]} }
  assert.deepEqual(finishStops(plan(state).byId.D21,state,at('16:26')),[])
  assert.match(finishBlockers(plan(state).byId.D21,state,at('16:26')).join(' '),/50–52°C/)
  state.tasks.D21.readiness.BEEF = [{temp:51,seconds:0}]
  assert.deepEqual(finishBlockers(plan(state).byId.D21,state,at('16:26')),[])
  state.tasks.D21.actualFinish = at('16:30')
  state.holds.BEEF = [{time:at('17:39'),temp:54}]
  const p = plan(state)
  clean(p)
  assert.deepEqual(finishStops(p.byId.D36,state,at('17:44')),[])
  assert.ok(finishStops(p.byId.D36,state,at('18:31')).length)
  // Ready early: it comes out, oven B keeps its 16:50 change and dinner stays put.
  const early = configured()
  early.tasks.D07 = completed('14:55','15:05')
  early.tasks.D21 = completed('16:05','16:10',{readiness:{BEEF:[{temp:51,seconds:0}]}})
  assert.equal(start(plan(early),'D22'),minute('16:50'))
  assert.equal(clock(plan(early)),'18:00')
})

test('A saved v1.5.5 or v1.5.6 beef time moves to medium rare, unless customised or already roasting', () => {
  const old = configured({beefMinutes:145})
  old.seedHash = 'v155seed'
  old.checked['shop:potatoes'] = true
  const moved = parseBackup(old).state
  assert.equal(moved.settings.beefMinutes,100)
  assert.equal(parseBackup({...old,settings:{...old.settings,beefMinutes:80}}).state.settings.beefMinutes,100)
  assert.deepEqual(moved.checked,old.checked)
  assert.equal(parseBackup({...old,settings:{...old.settings,beefMinutes:150}}).state.settings.beefMinutes,150)
  old.tasks.D07 = completed('14:15','14:20')
  assert.equal(parseBackup(old).state.settings.beefMinutes,145)
})

test('Holding logs are optional through service, but known lows and final cooking checks still matter', () => {
  const state = configured()
  const {byId} = plan(state)
  const finish = id => finishBlockers(byId[id],state,at('18:00'))
  for (const id of ['D25']) assert.ok(finish(id).some(x => x.includes('three thick locations')))
  for (const id of ['DHOLD','D36','D38']) assert.deepEqual(finish(id),[])
  assert.equal(finish('D40').length,1)
  state.tasks.D40 = {readiness:{confirmed:true}}
  assert.deepEqual(finish('D40'),[])
  state.holds.PORK = [{time:at('17:45'),temp:60}]
  for (const id of ['D38','D40']) assert.ok(finish(id).some(x => x.includes('PORK')))
  state.holds.PORK.push({time:at('17:48'),temp:68})
  assert.deepEqual(finish('D40'),[])
})

test('Five missed probes do not delay dinner or change the saved record', () => {
  const state = configured()
  const missed = ['D09','D09B','D13','D17','D17B']
  const now = at('16:46')
  for (const task of plan(state).tasks) {
    if (missed.includes(task.id) || task.end > minute('16:45')) continue
    state.tasks[task.id] = {actualStart:at('00:00') + task.start*60000,actualFinish:at('00:00') + task.end*60000}
  }
  const live = plan(state,now)
  assert.equal(live.forecast,at('18:00'))
  for (const id of missed) {
    assert.equal(live.byId[id].status,'missed')
    assert.equal(state.tasks[id],undefined)
    assert.ok(!live.cook.some(t => t.id === id))
  }
  assert.equal(live.byId.D21.status,'pending')
  state.tasks.D09 = {deferredUntil:at('16:55')}
  assert.equal(plan(state,now).byId.D09.status,'pending')
})

test('An omitted hot-hold reminder allows carving after the minimum rest', () => {
  const state = configured()
  state.tasks.D21 = completed('16:45','16:50',{readiness:{BEEF:safe()}})
  state.tasks.D34 = completed('17:35','17:39')
  state.tasks.DHOLD = {skipped:'No reading'}
  const p = plan(state)
  assert.deepEqual(startBlockers(p.byId.D36,state,p,at('17:39')),[])
  state.tasks.D21.actualFinish = at('17:20')
  assert.ok(startBlockers(p.byId.D36,state,p,at('17:39')).length)
})

test('Pigs in blankets are on the list, scalable and allocated only to the outdoor oven', () => {
  const s = configured()
  const p = plan(s)
  const shop = shoppingItems().find(i => i.id === 'pigs-in-blankets')
  assert.equal(ingredientAmount(shop,8,true),'16')
  assert.equal(ingredientAmount(shop,10,true),'20')
  assert.match(shoppingView(s),/Ready-made pigs in blankets/)
  assert.match(todayView(s,p,at('12:00'),DAYS[2]),/Pigs in blankets/)
  assert.equal(p.forecast,p.target)
  assert.deepEqual(p.reservations.find(r=>r.id==='pigs').resources,['OUT'])
  assert.deepEqual([start(p,'DPIGPRE'),start(p,'DPIGLOAD'),start(p,'DPIGTURN'),start(p,'DPIGOUT')],[minute('16:35'),minute('17:24'),minute('17:38'),minute('17:52')])
  assert.equal(start(p,'D39'),minute('17:54'))
  for (const mins of [25,28,30]) {
    const next = plan(configured({pigMinutes:mins}))
    clean(next)
    assert.equal(next.forecast,p.target)
    assert.ok(start(next,'DPIGOUT') - end(next,'DPIGLOAD') >= mins)
  }
  s.settings.available.OUT = false
  assert.ok(plan(s).issues.some(i=>i.includes('unavailable OUT')))
  assert.ok(startBlockers(p.byId.DPIGPRE,s,p,at('16:35')).some(i=>i.includes('unavailable')))
})

test('Pigs timing follows the real load, readiness is explicit, and dinner waits for them', () => {
  const s = configured()
  s.tasks.DPIGPRE = completed('16:35','16:28')
  s.tasks.DPIGLOAD = completed('17:25','17:27',{readiness:{confirmed:true}})
  s.tasks.DPIGTURN = completed('17:39','17:40')
  s.tasks.D34 = completed('17:35','17:38')
  s.tasks.D39 = completed('17:54','17:56')
  const p = plan(s)
  const out = p.byId.DPIGOUT
  assert.equal(out.dueMinute,minute('17:52'))
  assert.ok(startBlockers(out,s,p,stamp('17:51',59)).length)
  assert.deepEqual(startBlockers(out,s,p,at('17:52')),[])
  assert.ok(startBlockers(p.byId.D40,s,p,at('17:56')).some(i=>i.includes('pigs in blankets')))
  s.tasks.DPIGOUT = {actualStart:at('17:52')}
  assert.ok(finishBlockers(out,s,at('17:54')).length)
  s.tasks.DPIGOUT.readiness = {confirmed:true}
  assert.deepEqual(finishBlockers(out,s,at('17:54')),[])
  s.tasks.DPIGOUT.actualFinish = at('17:54')
  assert.ok(startBlockers(p.byId.D40,s,p,at('17:56')).every(i=>i.includes('no passing core temperature')))
})

test('Upgrade from 1.5.2 preserves existing shopping and prep ticks and history', () => {
  const old = configured()
  old.seedHash = 'v1.5.2'
  delete old.settings.available.OUT
  delete old.settings.confirmations.pigsPacket
  for (const key of ['pigMinutes','pigTemp','pigPreheat']) delete old.settings[key]
  old.checked['shop:potatoes'] = true
  old.prep.P2301 = londonInstant(DAYS[0],'09:30')
  old.history.push({at:at('12:00'),label:'Old settings',before:copy(old.settings),diff:{}})
  const {state,seedChanged}=parseBackup(old)
  assert.equal(seedChanged,true)
  assert.equal(state.checked['shop:potatoes'],true)
  assert.equal(state.prep.P2301,old.prep.P2301)
  assert.equal(state.checked['shop:pigs-in-blankets'],undefined)
  assert.equal(state.settings.available.OUT,true)
  assert.equal(state.settings.confirmations.pigsPacket,undefined)
  assert.equal(state.settings.pigMinutes,25)
  assert.equal(state.history[0].before.pigMinutes,25)
  assert.deepEqual(parseBackup(makeBackup(state)).state,state)
})


test('The revised 2 kg porchetta profile preserves the oven handoffs and dinner at 18:00', () => {
  const s = configured()
  const p = plan(s)
  assert.equal(s.settings.porkMinutes,165)
  assert.equal(start(p,'D01'),minute('13:40'))
  assert.equal(end(p,'D03'),minute('14:15'))
  assert.equal(end(p,'D07'),minute('15:05'))
  assert.equal(start(p,'D04'),minute('14:45'))
  assert.equal(start(p,'D21'),minute('16:45'))
  assert.equal(start(p,'D25'),minute('17:00'))
  assert.equal(clock(p),'18:00')
  clean(p)
  assert.match(recipesView(s,'','PORK'),/165 min estimated/)
  assert.deepEqual(parseBackup(makeBackup(s)).state,s)
})

test('Existing four-hour default is updated without losing prep, shopping or custom settings', () => {
  const old = configured({porkMinutes:240,porkHigh:220})
  old.seedHash = 'b656ceb3'
  old.checked['shop:potatoes'] = true
  old.prep.P2301 = londonInstant(DAYS[0],'09:30')
  const migrated = parseBackup(old).state
  assert.equal(migrated.settings.porkMinutes,165)
  assert.deepEqual(migrated.checked,old.checked)
  assert.deepEqual(migrated.prep,old.prep)
  assert.equal(clock(plan(migrated)),'18:00')
  assert.equal(parseBackup({...old,settings:{...old.settings,porkMinutes:250}}).state.settings.porkMinutes,250)
  assert.equal(parseBackup({...old,settings:{...old.settings,weights:{...old.settings.weights,PORK:3000}}}).state.settings.porkMinutes,240)
  old.tasks.D03 = completed('12:55','13:00')
  assert.equal(parseBackup(old).state.settings.porkMinutes,240)
})

test('A saved v1.5.4 pork time moves to the earlier start, unless it was customised or the roast has begun', () => {
  const old = configured({porkMinutes:140,porkHigh:220,mute:true})
  old.seedHash = 'v154seed'
  old.checked['shop:potatoes'] = true
  old.prep.P2301 = londonInstant(DAYS[0],'09:30')
  const migrated = parseBackup(old).state
  assert.equal(migrated.settings.porkMinutes,165)
  assert.equal(migrated.settings.mute,true)
  assert.deepEqual(migrated.checked,old.checked)
  assert.deepEqual(migrated.prep,old.prep)
  const p = plan(migrated)
  assert.equal(end(p,'D03'),minute('14:15'))
  assert.equal(start(p,'D25'),minute('17:00'))
  assert.equal(parseBackup({...old,settings:{...old.settings,porkMinutes:150}}).state.settings.porkMinutes,150)
  old.tasks.D03 = completed('14:35','14:40')
  assert.equal(parseBackup(old).state.settings.porkMinutes,140)
  // Someone who chooses 140 on the current version keeps it.
  assert.equal(parseBackup(makeBackup(configured({porkMinutes:140}))).state.settings.porkMinutes,140)
})

test('Unticked checks and prep are notes; only food-safety readings hold back Mark done', () => {
  const s = freshState()
  const p = plan(s,at('13:40'))
  assert.equal(p.unconfirmed.length,Object.keys(preflight).length)
  assert.deepEqual(startBlockers(p.byId.D01,s,p,at('13:40')),[])
  for (const task of p.tasks) assert.ok(!['View checks'].includes(taskAction({...task,blockers:['x']})[1]),task.id)
  const held = p.tasks.filter(task => finishStops(task,s,at('18:00')).length).map(task => task.id).sort()
  assert.deepEqual(held,['D25','D30','DPIGOUT','DPOTOUT','D40'].sort())
  assert.ok(startBlockers(p.byId.D38,s,p,at('17:47')).some(text => text.includes('no passing core temperature')))
  s.tasks.D25 = { actualStart:at('17:00'),readiness:{PORK:safe()} }
  assert.deepEqual(finishStops(p.byId.D25,s,at('17:01')),[])
})

test('Starting a later step clears the unticked steps before it, but never a meat check', () => {
  const s = freshState()
  s.tasks.D03 = completed('14:10','14:15')
  s.tasks.D07 = completed('14:15','14:20')
  let p = plan(s,at('14:30'))
  for (const id of ['D01','D02','D05','D06']) assert.equal(p.byId[id].status,'missed',id)
  assert.equal(clock(p),'18:00')
  s.tasks.D22 = { actualStart:at('16:50') }
  s.tasks.D36 = { actualStart:at('17:39') }
  p = plan(s,at('17:40'))
  assert.equal(p.byId.D21.status,'pending')
  assert.equal(p.byId.D25.status,'pending')
  assert.deepEqual(parseBackup(makeBackup(s)).state,s)
})

test('Recipe text, settings and schedule give the same meat times, and planned slots never collide', () => {
  const s = configured()
  const p = plan(s)
  assert.match(recipesView(s,'','BEEF'),/200°C fan for 20 minutes, then turn down to 160°C for about 80 minutes/)
  assert.match(recipesView(s,'','PORK'),/200°C fan for 30 minutes, then turn down to 160°C for about 135 minutes/)
  assert.equal(start(p,'D21') - end(p,'D07'),s.settings.beefMinutes)
  assert.equal(start(p,'D25') - end(p,'D03'),s.settings.porkMinutes)
  for (const task of p.tasks) assert.equal(task.start,task.plannedStart,task.id)
})

test('A saved 220°C pork start moves to 200°C fan, unless customised or already roasting', () => {
  const old = configured({porkHigh:220})
  old.seedHash = 'v158seed'
  old.checked['shop:potatoes'] = true
  const moved = parseBackup(old).state
  assert.equal(moved.settings.porkHigh,200)
  assert.equal(moved.settings.porkMinutes,165)
  assert.deepEqual(moved.checked,old.checked)
  assert.match(plan(moved).byId.D01.instructions,/200°C fan/)
  assert.equal(parseBackup({...old,settings:{...old.settings,porkHigh:230}}).state.settings.porkHigh,230)
  old.tasks.D03 = completed('14:10','14:15')
  assert.equal(parseBackup(old).state.settings.porkHigh,220)
})

test('Ignoring or skipping every routine meat check leaves the dinner estimate alone', () => {
  const checks = ['D09','D09B','D13','D17','D17B','D20','D23','D23P']
  for (const skip of [false,true]) {
    const s = configured()
    if (skip) for (const id of checks) s.tasks[id] = {skipped:'Alarm is quiet'}
    for (const task of plan(s).tasks) {
      if (checks.includes(task.id) || task.start > minute('17:00')) continue
      // Tick each ordinary step on time and see the estimate at the end of every check.
      for (const check of checks) {
        const due = plan(configured()).byId[check]
        if (due.end <= task.start && due.end > task.start - 10) assert.equal(clock(plan(s,at('00:00') + due.end * 60000)),'18:00',check)
      }
      s.tasks[task.id] = { actualStart:at('00:00') + task.start * 60000,actualFinish:at('00:00') + task.end * 60000 }
    }
    const p = plan(s,at('17:06'))
    assert.equal(clock(p),'18:00')
    clean(p)
  }
})
