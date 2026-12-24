import { recipes, cookingRecipes, ingredientAmount, shoppingItems } from '../data/recipes.js'
import { DAYS, defaultSettings, holdItems, preflight, resourceLabels, prepTasks } from '../data/schedule.js'
import { countdown, durationText, formatMinute, londonParts } from './clock.js'
import { prepPlan } from './planner.js'
import { finishBlockers, finishStops, startBlockers, holdDishes, serveBy, unsettledLow } from './kitchen.js'

export const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
})[char])
export const recipeMap = Object.fromEntries(recipes.map(recipe => [recipe.id,recipe]))
const v = escape
export const button = (action,text,attrs = '',style = 'button') => '<button type="button" class="' + style + '" data-action="' + action + '" ' + attrs + '>' + v(text) + '</button>'
const ID = id => 'data-id="' + v(id) + '"'
const badge = (label,style = '') => '<span class="badge ' + style + '">' + v(label) + '</span>'
const selected = (a,b) => a === b ? ' selected' : ''
const checked = value => value ? ' checked' : ''
const humanDate = date => new Intl.DateTimeFormat('en-GB',{ timeZone:'Europe/London',weekday:'long',day:'numeric',month:'long' }).format(new Date(date + 'T12:00:00Z'))
export const timeOf = stamp => londonParts(stamp).time
export const slotTime = (plan,value) => {
  const actual = londonParts(plan.midnight + value * 60000)
  const date = londonParts(plan.midnight).date
  return actual.time + (actual.date === date ? '' : ' (' + actual.date.slice(5) + ')')
}
export const dayOptions = date => [DAYS[0],DAYS[1],date]
const dishName = id => recipeMap[id]?.title ?? id
const hasRecipe = id => Object.hasOwn(recipeMap,id) && !recipeMap[id].bought
const recipeTone = { Roasts:'cranberry', Sides:'herb', Gravies:'mustard' }
const photoPath = recipe => './images/recipes/' + recipe.id + '.jpg'

function dayHeader(state,plan,now,day) {
  const served = state.tasks.D40?.actualFinish
  const clock = countdown(now,plan.target,served)
  const revised = plan.forecast !== plan.target && !served
  return `<header class="day-header">
    <div class="day-title"><p class="page-date">${v(humanDate(day))}</p>
      <h1>Christmas Kitchen</h1>
      <div class="day-switch" aria-label="Agenda day">${dayOptions(state.settings.date).map((date,index) =>
        button('day',[`${date.slice(-2)} Dec`,`${date.slice(-2)} Dec`,'Christmas Day'][index],
          'data-date="' + date + '" aria-pressed="' + (day === date) + '"','day-button')).join('')}</div>
    </div>
    <div class="day-clock"><span id="countdown-label">${clock.label}</span>
      <strong id="countdown">${clock.value}</strong>
      <span>${served || plan.issues.length ? 'Target ' : 'Dinner at '}${v(state.settings.serve)}${revised ? ' · Est. ' + timeOf(plan.forecast) : ''}</span>
    </div>
  </header>`
}


function activeTime(tasks,overrides = {}) {
  const minutes = tasks.reduce((sum,task) => sum + (overrides[task.id]?.duration ?? task.activeDurationMin),0)
  return timeLabel(minutes)
}

function timeLabel(minutes) {
  const hours = Math.floor(minutes / 60)
  return [hours && hours + ' hr', minutes % 60 && minutes % 60 + ' min'].filter(Boolean).join(' ') || '0 min'
}

function prepSummary(tasks) {
  const last = tasks.at(-1)
  const times = formatMinute(tasks[0].plannedStart) + '–' + formatMinute(last.plannedStart + last.activeDurationMin)
  const work = last.day === DAYS[0] ? 'including collection and shopping' : 'hands-on'
  return times + ' · ' + activeTime(tasks) + ' ' + work
}

export function prepRemaining(finishAt,now) {
  const diff = finishAt - now
  if (diff <= 0) return 'Estimated finish reached'
  return durationText(Math.ceil(diff / 1000)) + ' left'
}

function eveHeader(state,now,prep,done) {
  const { eve,total,finishAt,issues } = prep
  const live = state.eveStartedAt != null
  const preview = !live && londonParts(now).date !== DAYS[1]
  const complete = done === eve.length
  const summary = formatMinute(eve[0].plannedStart) + '–' + formatMinute(eve[0].plannedStart + total)
  const timing = complete ? 'Prep complete' : finishAt == null
    ? (preview ? 'Preview only · ' : 'Example · ') + summary
    : (live ? 'Started ' : 'Preview · ') + formatMinute(eve[0].plannedStart) +
      ' · Finish around ' + formatMinute(eve[0].plannedStart + total)
  const action = finishAt != null ? button('undo-eve',live ? 'Undo start' : 'Close preview','','link')
    : button('start-eve','Start Now','','button primary')
  return `<div class="eve-start">
    <div><strong>${timeLabel(total)} total</strong> · ${activeTime(eve)} hands-on
    <p>${timing}</p>
    ${finishAt != null && !complete ? `<strong data-prep-finish="${finishAt}" role="timer">${prepRemaining(finishAt,now)}</strong>` : ''}</div>
    ${complete ? '' : action}
  </div>
  ${!complete && preview ? `<p class="prep-tip">${finishAt != null ? 'Preview only. Close it to use the checklist.' : 'Try the timings now. Your start will only be saved on 24 December.'}</p>` : ''}
  ${!complete ? issues.map(issue => '<p class="prep-tip prep-warning">' + v(issue) + '</p>').join('') : ''}`
}

function prepView(date,state,now,previewAt) {
  const prep = date === DAYS[1] ? prepPlan(state,previewAt) : null
  const tasks = prep ? prep.eve : prepTasks.filter(task => task.day === date)
  const previewing = prep && previewAt != null && state.eveStartedAt == null
  const done = tasks.filter(task => state.prep[task.id]).length
  return `<section aria-label="Preparation tasks" class="paper prep-panel">
    <div class="panel-heading"><h2>Prep checklist</h2><span class="quiet">${done} / ${tasks.length} done</span></div>
    ${prep ? eveHeader(state,now,prep,done) : `<p class="prep-tip">${prepSummary(tasks)}</p>`}
    <progress value="${done}" max="${tasks.length}" aria-label="Preparation progress"></progress>
    ${tasks.map(task => `<article class="prep-row ${state.prep[task.id] ? 'done' : ''}">
      <time class="row-time">${formatMinute(task.plannedStart)}</time>
      <details class="prep-instructions" id="prep-${task.id}"><summary>${v(task.title)}</summary>
      <p>${task.activeDurationMin ? task.activeDurationMin + ' min · ' : ''}${v(task.instructions)}</p>
      ${state.prep[task.id] ? '<small>Recorded ' + timeOf(state.prep[task.id]) + '</small>' : ''}</details>
      ${button('prep',state.prep[task.id] ? 'Undo' : task.timer ? 'Start ' + task.timer + ' min' : 'Done',ID(task.id) + (previewing ? ' disabled' : ''),'button small')}
    </article>`).join('')}
  </section>`
}

export function taskGroups(state,plan,now) {
  const groups = { due:[], overdue:[], cooking:[], upcoming:[], completed:[] }
  const local = londonParts(now)
  for (const task of plan.tasks) {
    const record = state.tasks[task.id]
    const blockers = startBlockers(task,state,plan,now)
    let kind = 'upcoming'
    if (['done','skipped','missed'].includes(task.status)) kind = 'completed'
    else if (task.status === 'active') kind = 'cooking'
    else {
      const at = plan.midnight + task.dueMinute * 60000
      if (record?.deferredUntil > now) kind = 'upcoming'
      else if (now >= at + 5 * 60000) kind = 'overdue'
      else if (now >= at) kind = 'due'
    }
    groups[kind].push({ ...task,blockers })
  }
  for (const [id,reminder] of Object.entries(state.reminders)) {
    const due = (reminder.due - plan.midnight) / 60000
    const kind = reminder.done || reminder.reason ? 'completed'
      : reminder.actualStart != null ? 'cooking' : now >= reminder.due + 5 * 60000 ? 'overdue' : now >= reminder.due ? 'due' : 'upcoming'
    groups[kind].push({ ...reminder,id,start:due,reminder:true,instructions:'Use a clean probe or stir as directed. Update the forecast if needed.',blockers:[] })
  }
  for (const reservation of plan.reservations) {
    const started = state.tasks[reservation.from]?.actualStart
    if (started == null || state.tasks[reservation.to]?.actualFinish != null) continue
    const release = plan.byId[reservation.to]
    groups.cooking.push({ ...release,id:release.id,booking:true,start:(started - plan.midnight) / 60000,
      title:reservation.label, instructions:reservation.resources.join(' / ') + ' reserved. Next release check ' + slotTime(plan,release.start) + '.', blockers:[] })
  }
  Object.values(groups).forEach(group => group.sort((a,b) => a.start - b.start || a.id.localeCompare(b.id)))
  if (local.date > state.settings.date && state.tasks.D40?.actualFinish) return { ...groups, upcoming:[] }
  return groups
}

export function taskAction(task) {
  if (task.reminder) return ['reminder',task.done || task.reason ? 'View record' : task.actualStart != null ? 'Finish check' : 'Open check']
  if (task.status === 'active') return task.readinessGate ? ['task','Check & finish'] : ['quick-finish','Mark done']
  if (task.status !== 'pending') return ['task','View record']
  if (['heat','boil','beef','pork'].includes(task.readinessGate) || ['D26','D27'].includes(task.id)) return ['task','Check & start']
  return ['quick-start','Start task']
}

function taskCard(task,plan,label,{ featured = false, preview = false } = {}) {
  const [action,caption] = preview ? [task.reminder ? 'reminder' : 'task','View task'] : taskAction(task)
  const dismiss = task.status === 'pending' || (task.reminder && task.actualStart == null && !task.done && !task.reason)
  return `<article class="${featured ? 'focus-task' : 'compact-task'}" data-task="${v(task.id)}" data-phase="${v(label)}">
    <div class="task-content">
      <div class="task-context"><span>${v(label)}</span><time>${slotTime(plan,task.status === 'pending' ? task.dueMinute ?? task.start : task.start)}</time></div>
      <h3>${v(task.title)}</h3>
      ${featured ? '<p>' + v(task.instructions) + '</p>' : ''}
      ${task.blockers.length && !preview ? '<span class="task-waiting">' + 'Worth checking: ' + v(task.blockers[0]) + '</span>' : ''}
    </div>
    <div class="task-actions">
      ${task.status === 'skipped' ? button('restore-task','Restore',ID(task.id),'button small') : ''}
      ${button(action,caption,ID(task.id),'button ' + (featured ? 'primary' : 'small'))}
      ${featured && action.startsWith('quick-') ? button('task','Details',ID(task.id),'button quiet-button') : ''}
      ${featured && hasRecipe(task.recipeId) ? '<a class="button quiet-button" href="#recipes/' + v(task.recipeId) + '">Recipe</a>' : ''}
      ${!preview && dismiss ? button('dismiss-task','Dismiss…',ID(task.id),'button quiet-button') : ''}
    </div>
  </article>`
}

function ovenGuide(state,plan) {
  const slot = id => plan.byId[id]
  const row = (oven,meat,release,after,load) => {
    const released = state.tasks[release]?.actualFinish != null
    const enabled = state.settings.available[oven]
    const final = oven === 'A' ? state.tasks.D39?.actualFinish : state.tasks.D33R?.actualFinish && state.tasks.DPOTOUT?.actualFinish
    const next = released ? slot(load).end : slot(release).end
    const note = final ? 'Finished' : state.tasks[load]?.actualFinish ? 'In the oven'
      : released ? 'Next tray · ' + slotTime(plan,next) : 'Est. out ' + slotTime(plan,next)
    return `<div class="oven-route"><b>${oven}</b><span>${meat} <i aria-hidden="true">→</i> ${v(after)}</span><small>${enabled ? note : 'Unavailable'}</small></div>`
  }
  return `<section class="paper oven-guide" aria-label="Oven plan"><h2>Oven plan</h2>
    ${row('A','Pork','D25','Yorkshires · ' + state.settings.yorkTemp + '°C','D37')}
    ${row('B','Beef','D21','Both trays · 190°C','D24R')}
    <div class="oven-route"><b>Out</b><span>Pigs in blankets · ${v(state.settings.pigTemp)}°C</span><small>${!state.settings.available.OUT ? 'Unavailable' : state.tasks.DPIGOUT?.actualFinish ? 'Finished' : state.tasks.DPIGLOAD?.actualFinish ? 'In the oven' : 'Load · ' + slotTime(plan,slot('DPIGLOAD').start)}</small></div>
    <p>Probe each joint before switching. Roast the potatoes on Christmas Eve, then reheat them alongside the carrots and parsnips.</p></section>`
}

function ovens(state,plan,now,activeCount) {
  const stations = Object.entries(resourceLabels).filter(([id]) => id !== 'HOLD').flatMap(([resource,title]) => {
    const slots = plan.reservations.filter(slot => slot.resources.includes(resource))
    if (!slots.length) return []
    const used = slots.find(slot => state.tasks[slot.from]?.actualStart != null && state.tasks[slot.to]?.actualFinish == null)
    const waiting = slots.find(slot => state.tasks[slot.from]?.actualStart == null)
    const temp = used?.crisp ? 220 : used?.temperatures?.filter(([id]) => state.tasks[id]?.actualStart != null).at(-1)?.[1]
    return `<div class="oven-line"><div><strong>${v(title)}</strong><small>${used ? v(used.label) : waiting ? 'Next at ' + slotTime(plan,waiting.start) + ' · ' + v(waiting.label) : 'Available'}</small></div>
      <div class="oven-value">${!state.settings.available[resource] ? badge('Unavailable','red') : used ?
        `<b>${temp == null ? 'In use' : temp + '°C'}</b><small data-elapsed="${state.tasks[used.from].actualStart}">${durationText((now - state.tasks[used.from].actualStart) / 1000)}</small>` : ''}</div></div>`
  }).join('')
  return `<details id="kitchen-station" class="paper folded">
    <summary><span>Kitchen station</span><small>${activeCount ? activeCount + ' in progress' : 'Ovens and hob'}</small></summary>
    <div class="station-content">${stations}</div>
    <div class="station-bottom">${button('holds','Record temperatures','','button small')}${button('add-reminder','Add a check','','button small')}</div></details>`
}

function issuesPanel(plan) {
  return `<details class="paper inset issue-details"${plan.issues.length ? ' open' : ''}><summary>${plan.issues.length ? 'Schedule conflicts (' + plan.issues.length + ')' : 'Planning checks and assumptions'}</summary>
  <p>${plan.issues.length ? 'Resolve these conflicts before using the affected stations.' : 'Times can move. Go by the oven, boiling water and your probe as you cook.'}</p>
  <ul>${[...plan.issues,...plan.warnings,...plan.unconfirmed.map(key => preflight[key])].map(issue => '<li>' + v(issue) + '</li>').join('') || '<li>Working schedule passed the allocation checks.</li>'}</ul></details>`
}

export function todayView(state,plan,now,day,liveGroups,previewAt = null) {
  const header = dayHeader(state,plan,now,day)
  if (day !== state.settings.date) return header + `<div class="kitchen-layout prep-layout"><div>${prepView(day,state,now,previewAt)}</div>
    <aside class="kitchen-side">${ovenGuide(state,plan)}
    <a class="plan-status" href="#settings/preflight"><span>Before you cook</span><span>${plan.issues.length ? plan.issues.length + ' conflicts' : plan.unconfirmed.length ? plan.unconfirmed.length + ' checks left' : 'Checks done'} →</span></a>
    </aside></div>`

  const groups = liveGroups ?? taskGroups(state,plan,now)
  const active = groups.cooking.filter(task => !task.booking)
  const attention = [...groups.overdue,...groups.due]
  const focus = active[0] ?? attention.find(task => !task.blockers.length) ?? attention[0] ?? groups.upcoming[0]
  const labelOf = task => active.includes(task) ? 'In progress' : groups.overdue.includes(task) ? 'Overdue'
    : groups.due.includes(task) ? 'Due now' : 'Up next'
  const otherDue = attention.filter(task => task !== focus)
  const upcoming = groups.upcoming.filter(task => task !== focus)
  const gateCount = plan.unconfirmed.length
  const status = plan.issues.length ? `<details id="dashboard-issues" class="plan-alert"${plan.issues.some(issue => issue.startsWith('Restore')) ? ' open' : ''}>
      <summary>Check the plan · ${plan.issues.length}</summary>
      <ul>${plan.issues.map(issue => '<li>' + v(issue) + '</li>').join('')}</ul>
      <a class="text-link" href="#settings">Review schedule</a></details>`
    : gateCount ? `<a class="plan-status" href="#settings/preflight"><span>Before you cook</span><span>${gateCount} checks left <span aria-hidden="true">→</span></span></a>`
    : ''

  return header + status + `<div class="kitchen-layout">
    <section aria-label="Cooking actions" class="kitchen-main">
      ${focus ? taskCard(focus,plan,labelOf(focus),{featured:true,preview:groups.upcoming.includes(focus)})
        : '<section class="paper inset"><h2>' + (state.tasks.D40?.actualFinish ? 'Dinner served' : 'Schedule complete') + '</h2></section>'}
      ${otherDue.length ? `<section class="due-list" aria-label="Other due tasks">
        <h2>${active.length || groups.upcoming.includes(focus) ? 'Due tasks' : 'Also due'} <span class="quiet">${otherDue.length}</span></h2>
        ${otherDue.slice(0,2).map(task => taskCard(task,plan,labelOf(task))).join('')}
        ${otherDue.length > 2 ? `<details id="more-due" class="paper folded"><summary><span>More due tasks</span><small>${otherDue.length - 2}</small></summary>
          ${otherDue.slice(2).map(task => taskCard(task,plan,labelOf(task))).join('')}</details>` : ''}
      </section>` : ''}
      ${upcoming.length ? `<details id="schedule" class="paper folded"><summary><span>Upcoming schedule</span><small>${upcoming.length} tasks</small></summary>
        <p class="prep-tip">${activeTime(plan.tasks,state.settings.overrides)} hands-on across the day</p>
        ${upcoming.map(task => taskCard(task,plan,'Upcoming',{preview:true})).join('')}</details>` : ''}
      ${groups.completed.length ? `<details id="task-history" class="paper folded"><summary><span>Completed and skipped</span><small>${groups.completed.length}</small></summary>
        ${groups.completed.map(task => taskCard(task,plan,task.status === 'missed' ? 'Missed' : task.status === 'skipped' || task.reason ? 'Skipped' : 'Completed')).join('')}</details>` : ''}
    </section>
    <aside class="kitchen-side" aria-label="Kitchen tools">
      ${upcoming.length ? `<section class="paper next-list"><h2>Coming up</h2>
        ${upcoming.slice(0,3).map(task => `<button class="next-row" type="button" data-action="${task.reminder ? 'reminder' : 'task'}" ${ID(task.id)}>
          <time>${slotTime(plan,task.start)}</time><span>${v(task.title)}</span><span aria-hidden="true">›</span></button>`).join('')}</section>` : ''}
      ${ovenGuide(state,plan)}
      ${ovens(state,plan,now,groups.cooking.filter(task => task.booking).length)}
      ${plan.warnings.length ? `<details id="planning-notes" class="paper folded"><summary><span>Notes on timing</span></summary>
        <ul>${plan.warnings.map(warning => '<li>' + v(warning) + '</li>').join('')}</ul></details>` : ''}
    </aside>
  </div>`
}

export function recipeResults(query = '') {
  const term = query.trim().toLowerCase()
  const matches = cookingRecipes.filter(recipe =>
    [recipe.title,recipe.category,...recipe.ingredients.map(item => item.name)].some(value => value.toLowerCase().includes(term)))
  const categories = [...new Set(matches.map(recipe => recipe.category))]
  return categories.map(category => `<section class="recipe-category" data-colour="${recipeTone[category]}">
    <h2>${v(category)}</h2><ul class="dish-list">
      ${matches.filter(recipe => recipe.category === category).map(recipe => `<li><a href="#recipes/${recipe.id}">
        <img src="${photoPath(recipe)}" alt="" width="1168" height="880" loading="lazy" decoding="async">
        <span class="dish-label">${v(recipe.title)}<span aria-hidden="true">↗</span></span></a></li>`).join('')}
    </ul></section>`).join('') || '<p>No recipes match your search.</p>'
}

function recipeIngredients(recipe,state) {
  return `<ul class="check-list">${recipe.ingredients.map(item => {
    const key = 'recipe:' + recipe.id + ':' + item.id
    const amount = item.ordered ? ingredientAmount({...item,amount:state.settings.weights[recipe.id]},8) : ingredientAmount(item,state.settings.guests)
    return `<li><label><input type="checkbox" data-check="${v(key)}"${checked(state.checked[key])}>
      <span>${v(item.name)} ${item.optional ? badge('Optional') : ''}</span><b>${v(amount)}</b></label></li>`
  }).join('')}</ul>`
}

function recipeFor(recipe,s) {
  if (!['BEEF','PORK'].includes(recipe.id)) return recipe
  const pork = recipe.id === 'PORK'
  const key = pork ? 'pork' : 'beef'
  const profile = 'Roast at ' + s[key+'High'] + '°C fan for ' + s[key+'HighMin'] + ' minutes, then turn down to ' + s[key+'Low'] + '°C for about ' + (s[key+'Minutes'] - s[key+'HighMin']) + ' minutes.'
  const steps = recipe.steps.map(([id,text]) => [id,id === (pork ? 'D03' : 'D07') ? profile + ' Check the core before the estimated finish. Follow the butcher’s safe instructions.' : text])
  return { ...recipe, steps, yield:(s.weights[recipe.id]/1000) + ' kg joint',
    passive:s[key+'Minutes'] + ' min estimated, plus ' + 'at least 20 min rest' }
}

function recipeMethod(recipe,interactive) {
  return `<ol class="method">${recipe.steps.map(([id,step]) =>
    `<li><p>${v(step)}</p>${interactive ? button(id.startsWith('D') ? 'task' : 'prep-link','View agenda task',ID(id),'text-link method-link') : ''}</li>`
  ).join('')}</ol>`
}

export function recipesView(state,query = '',opened = '') {
  const recipe = hasRecipe(opened) ? recipeFor(recipeMap[opened],state.settings) : null
  if (recipe) {
    const yieldText = recipe.yield.startsWith('8 servings')
      ? recipe.yield.replace('8 servings',state.settings.guests + ' servings')
      : recipe.yield + ' · ' + state.settings.guests + ' diners'
    return `<article class="recipe-page" data-colour="${recipeTone[recipe.category]}">
      <a class="back-link text-link" href="#recipes">← All recipes</a>
      <header class="recipe-heading">
        <div class="recipe-heading-copy"><p class="page-date">${v(recipe.category)}</p><h1>${v(recipe.title)}</h1>
          <p class="recipe-yield">${v(yieldText)}</p>
          ${button('new-timer','Set a timer','data-name="' + v(recipe.title) + '"')}
        </div>
        <img src="${photoPath(recipe)}" alt="${v(recipe.title)}" width="1168" height="880" decoding="async">
      </header>
      <div class="recipe-detail-grid">
        <section class="paper inset"><h2>Ingredients</h2>${recipeIngredients(recipe,state)}</section>
        <section class="paper inset"><h2>Method</h2>${recipeMethod(recipe,true)}</section>
      </div>
      <details id="recipe-notes" class="paper folded"><summary><span>Make ahead, timing and kit</span></summary>
        <div class="inset recipe-notes"><p>${v(recipe.advance)}</p><p><strong>Hands-on</strong> ${v(recipe.active)}. <strong>Cooking and resting</strong> ${v(recipe.passive)}.</p>
        <p><strong>You’ll need</strong> ${v(recipe.equipment)}.</p></div></details>
    </article>`
  }
  return `<section class="page-heading recipe-index-heading"><h1>Christmas recipes</h1>
    <label class="search-label"><span class="sr-only">Search recipes</span><input id="recipe-search" type="search" value="${v(query)}" placeholder="Search dishes or ingredients"></label></section>
    <div id="recipe-results" class="recipe-directory">${recipeResults(query)}</div>`
}

export function shoppingView(state) {
  const items = [...shoppingItems(),...state.settings.extras.map(item => ({ ...item,category:'Optional extras',optional:true }))]
  const cats = Object.groupBy ? Object.groupBy(items,item => item.category) :
    items.reduce((all,item) => ((all[item.category] ??= []).push(item),all),{})
  return `<section class="page-heading"><p class="eyebrow">Christmas shopping</p><h1>Shopping list</h1><p>${state.settings.guests} diners · quantities consolidated from the recipes.</p></section>
    <p class="allergens"><strong>Check labels for allergens.</strong> Dairy, gluten, mustard, celery/celeriac and sulphites are present. Check stock, condiments and the supplier’s labels.</p>
    <div class="shopping-grid">${Object.entries(cats).map(([category,list]) => `<section class="paper inset"><h2>${v(category)}</h2><ul class="check-list">
      ${list.map(item => `<li><label><input type="checkbox" data-check="shop:${v(item.id)}"${item.ordered ? ' disabled' : ''}${checked(state.checked['shop:' + item.id] || item.ordered)}>
        <span>${v(item.name)} ${item.ordered ? badge('Ordered','green') : item.ready ? badge('Ready-made') : item.optional ? badge('Optional') : ''}</span>
        <b>${v(ingredientAmount(item,state.settings.guests,true))}</b></label></li>`).join('')}</ul></section>`).join('')}
      <section class="paper inset"><h2>Add an extra</h2><form id="extra-form"><label>Shopping item<input name="item" maxlength="120" required></label><button class="button primary">Add to shopping</button></form></section></div>`
}

const field = (label,name,value,type = 'number',attrs = '') =>
  `<label>${v(label)}<input type="${type}" name="${name}" value="${v(value)}" ${attrs}></label>`
const check = (label,name,value) => `<label class="check-field"><input type="checkbox" name="${name}"${checked(value)}> <span>${v(label)}</span></label>`

export function settingsView(state,plan,namespace,wakeStatus,voices) {
  const s = state.settings
  const group = (id,title,hint) => `<details class="paper folded setup-group" id="${id}"><summary><span>${title}</span><small>${v(hint)}</small></summary><div class="inset">`
  return `<section class="page-heading"><p class="eyebrow">Kitchen setup</p><h1>Settings</h1><p>Check the kit, change timings or try a practice run.</p></section>
    ${plan.issues.length ? issuesPanel(plan) : ''}
    <form id="settings-form" class="setup">
      <section class="paper inset"><div class="panel-heading"><h2 id="preflight-settings">Before you cook</h2><span class="quiet" id="setup-count">${plan.unconfirmed.length} left</span></div>
      <div class="check-columns">${Object.entries(preflight).map(([id,label]) => check(label,'confirm-' + id,s.confirmations[id])).join('')}</div>
      <p>Use a clean probe between joints. Check that your insulated dishes can keep food hot through to dinner.</p>
      ${field('How many dishes can you keep hot? (8 needed)','capacity-HOLD',s.capacities.HOLD,'number','min="0" max="50" required')}</section>
      ${group('dinner-setup','Dinner and meat',s.guests + ' people · ' + s.serve)}<div class="fields">
        ${field('Serving date','date',s.date,'date','min="2026-12-25" required')}${field('Serving time (UK)','serve',s.serve,'time','required')}
        ${field('Diners','guests',s.guests,'number','min="1" max="40" required')}
        ${field('Porchetta weight (g)','PORK',s.weights.PORK,'number','min="500" max="12000" required')}
        ${field('Beef weight (g)','BEEF',s.weights.BEEF,'number','min="500" max="12000" required')}
        ${field('Pork load-to-removal estimate (min)','porkMinutes',s.porkMinutes,'number','min="90" max="600" required')}
        ${field('Pork high setting (°C fan)','porkHigh',s.porkHigh,'number','min="140" max="240" required')}
        ${field('Pork low setting (°C fan)','porkLow',s.porkLow,'number','min="140" max="240" required')}
        ${field('Pork high phase (min)','porkHighMin',s.porkHighMin,'number','min="20" max="90" required')}
        ${field('Beef high setting (°C fan)','beefHigh',s.beefHigh,'number','min="140" max="240" required')}
        ${field('Beef low setting (°C fan)','beefLow',s.beefLow,'number','min="140" max="240" required')}
        ${field('Beef high phase (min)','beefHighMin',s.beefHighMin,'number','min="15" max="90" required')}
        ${field('Beef load-to-removal estimate (min)','beefMinutes',s.beefMinutes,'number','min="40" max="480" required')}
      </div><label>Supplier cooking, high/low profile and use-by notes<textarea name="supplier" rows="3" maxlength="4000">${v(s.supplier)}</textarea></label>
      <p>For the pork, check several thick points at 70°C for 2 minutes or a supported equivalent. For medium rare beef, take it out at 50–52°C in the centre.</p></div></details>
      ${group('appliance-setup','Ovens and hob','Two indoor ovens · outdoor oven · four rings')}<div class="fields">
      ${Object.entries(resourceLabels).map(([id,label]) => '<div>' + check(label + ' available','available-' + id,s.available[id]) +
        (s.capacities[id] != null && id !== 'HOLD' ? field('Verified food load (kg)','capacity-' + id,s.capacities[id],'number','step="0.01" min="0" max="50" required') : '') + '</div>').join('')}</div>
      ${field('Potatoes one pan and tray can hold (kg)','potatoKitKg',s.potatoKitKg ?? defaultSettings.potatoKitKg,'number','step="0.01" min="0.25" max="50" required')}
      <p>Allow for both trays together in oven B. For eight, that’s 1.75 kg of potatoes and 1.8 kg of carrots and parsnips.</p></div></details>
      ${group('packet-setup','Pre-baked Yorkshires',s.yorkTemp + '°C · ' + s.yorkMin + (s.yorkMin === s.yorkMax ? '' : '–' + s.yorkMax) + ' min')}<div class="fields">
      ${field('Packet temperature (°C)','yorkTemp',s.yorkTemp,'number','min="80" max="250" required')}
      ${field('Packet time (min)','yorkMin',s.yorkMin,'number','min="1" max="90" required')}
      ${field('Oven A heating time (min)','yorkTransition',s.yorkTransition,'number','min="5" max="90" required')}</div>
      </div></details>
      ${group('pigs-setup','Pigs in blankets',s.pigTemp + '°C · ' + s.pigMinutes + ' min')}<div class="fields">
      ${field('Packet temperature (°C)','pigTemp',s.pigTemp,'number','min="80" max="250" required')}
      ${field('Packet cooking time (min)','pigMinutes',s.pigMinutes,'number','min="10" max="90" required')}
      ${field('Outdoor oven heating time (min)','pigPreheat',s.pigPreheat,'number','min="5" max="90" required')}</div>
      <p>Default is 180°C fan (200°C conventional). Use the actual setting and time from your packet. Cook the sausages thoroughly.</p></div></details>
      ${group('hold-setup','How long to hold each dish','Quality limits')}<p>Editable quality preferences, separate from the 63°C safety threshold.</p><div class="fields">
      ${Object.entries(holdItems).map(([id,item]) => field(dishName(id) + ' (min)','quality-' + id,s.quality[id] ?? item.quality,'number','min="0" max="240" required')).join('')}</div></div></details>
      <div class="settings-save"><button type="submit" class="button primary">Save and check the plan</button></div>
    </form>
    <div class="settings-grid">
      <section class="paper inset"><h2>Sound and kitchen mode</h2>
      <div class="task-actions">${button('enable-alerts',s.alertEnabled ? 'Unlock sound on this device' : 'Enable alerts','','button primary')}${button('test-alert','Test alert')}</div>
      ${check('Mute sounds and speech','mute',s.mute)}${check('Speak task names','speech',s.speech)}${check('Keep the screen awake','wake',s.wake)}
      <label>Volume<input name="volume" type="range" min="0" max="1" step="0.05" value="${s.volume}"></label>
      <label>Voice<select name="voice"><option value="">Device default</option>${voices.map(voice => '<option value="' + v(voice.voiceURI) + '"' + selected(voice.voiceURI,s.voice) + '>' + v(voice.name) + '</option>').join('')}</select></label>
      <p id="wake-status">${v(wakeStatus)}</p><p>Keep the app visible. iOS/iPadOS may suspend timers, chimes and speech while locked or in the background.</p></section>
      <section class="paper inset"><h2>Backup and rehearsal</h2><p>Backups contain this device’s event state. Export and import manually on another device.</p>
      <div class="task-actions">${button('export','Export backup')}${button('import','Import backup')}${button('print','Print plan')}</div>
      <p>${namespace === 'test' ? 'Test mode is using separate data.' : 'Test mode uses its own clock and records.'}</p>
      ${button('toggle-test',namespace === 'test' ? 'Return to live mode' : 'Enter test mode','','button primary')}${button('reset','Reset event','','button danger')}
      <h3>Schedule changes</h3>
      ${state.history.length ? '<ul class="history">' + [...state.history].reverse().slice(0,10).map(item =>
        '<li>' + v(item.label) + ' <small>' + timeOf(item.at) + ' · ' + Object.keys(item.diff).length + ' tasks changed</small>'
        + (Object.keys(item.diff).length ? '<details><summary>Show revised times</summary><ul>' + Object.entries(item.diff).map(([id,[from,until,to,finish]]) =>
          '<li>' + v(id) + ' ' + formatMinute(from) + '–' + formatMinute(until) + ' → ' + formatMinute(to) + '–' + formatMinute(finish) + '</li>').join('') + '</ul></details>' : '') + '</li>').join('') + '</ul>' + button('undo-plan','Undo last schedule change')
        : '<p>No saved schedule changes.</p>'}</section>
      ${plan.issues.length ? '' : issuesPanel(plan)}
    </div>`
}

export function taskDialog(task,state,plan,now) {
  const record = state.tasks[task.id] ?? {}
  const gate = task.readinessGate
  const pending = task.status === 'pending'
  const active = task.status === 'active'
  const editable = pending || active
  const starts = startBlockers(task,state,plan,now)
  const stops = active ? finishStops(task,state,now) : []
  const notes = pending ? starts : active ? finishBlockers(task,state,now).filter(item => !stops.includes(item)) : []
  const list = (heading,items,type) => items.length ? `<div class="gate-list${type}"><strong>${heading}</strong><ul>${items.map(item => '<li>' + v(item) + '</li>').join('')}</ul></div>` : ''
  const probeKeys = ({ beef:['BEEF'], pork:['PORK'], probeBoth:['BEEF','PORK'], probePork:['PORK'] })[gate] ?? []
  const confirmations = {
    heat:'I verified the oven reached the required temperature', boil:'The water has reached a rolling boil',
    pork:'The crackling is ready', steamingSides:'Both sides are steaming throughout',
    pigsReady:'The sausages are cooked through and hot in the centre',
    crisp:'The potatoes are crisp and steaming hot all the way through',
    roots:'The roots are tender and glazing is finished', sproutStart:'Both gravies are steaming, the water boiled and the pancetta is cooked',
    sproutFinish:'Sprouts are hot and have been tossed for at least three minutes',
    packet:'Yorkshires are out at the packet endpoint; both gravies are steaming',
    service:'All dishes are ready and both gravies are steaming hot'
  }
  return `<p class="dialog-meta">${slotTime(plan,task.start)}–${slotTime(plan,task.end)}${slotTime(plan,task.start) !== formatMinute(task.plannedStart) ? ' · Originally ' + formatMinute(task.plannedStart) : ''}</p>
    <p>${v(task.instructions)}</p>
    ${list('Before you mark it done',stops,'')}
    ${list('Worth checking',notes,' note-list')}
    ${record.actualStart != null ? '<p>Actual start ' + timeOf(record.actualStart) + (record.actualFinish == null ? '' : ' · Finished ' + timeOf(record.actualFinish)) + '</p>' : ''}
    ${record.skipped ? '<p><strong>Skipped</strong> ' + v(record.skipped) + '</p>' + button('restore-task','Restore to agenda',ID(task.id),'button primary') : ''}
    ${editable ? `<form id="task-form" data-id="${task.id}">
      ${probeKeys.filter(id => !(gate === 'probeBoth' && state.tasks[holdItems[id].from]?.actualFinish != null)).map(id => {
        const full = ['beef','pork'].includes(gate)
        const existing = record.readiness?.[id] ?? []
        return `<fieldset><legend>${v(dishName(id))} probe readings</legend>
          ${gate === 'beef' ? '<p>Enter the lowest reading you can find in the centre. The other two are optional.</p>' : full ? '<p>Enter the lowest stable temperature and actual seconds held at each of three thick points. Clean the probe between joints.</p>' : ''}
          ${Array.from({length:full ? 3 : 1},(_,index) => '<div class="fields">'
            + field('Point ' + (index + 1) + ' (°C)',id + '-temp-' + index,existing[index]?.temp ?? '','number','min="-20" max="150" step="0.1"')
            + (id === 'BEEF' ? '<input type="hidden" name="BEEF-hold-' + index + '" value="0">'
              : field('Seconds held',id + '-hold-' + index,existing[index]?.seconds ?? (full ? '' : 0),'number','min="0" max="3600"')) + '</div>').join('')}</fieldset>`
      }).join('')}
      ${task.id === 'DREHEAT' ? check('I fully roasted the potatoes, chilled them within two hours and kept them at 5°C or below. This is their first reheat.','chilled',record.readiness?.chilled) : ''}
      ${['D26','D27'].includes(task.id) ? check('Both dishes were promptly refrigerated, kept at 5°C or lower, and are within the safe storage window','chilled',record.readiness?.chilled) : ''}
      ${confirmations[gate] ? check(confirmations[gate],'ready',record.readiness?.confirmed) : ''}
      ${active && ({ D26:'sidesOn',D27:'graviesOn',D31:'pancettaOn',D39:'packetOut' })[task.id] ? (() => {
        const key = ({ D26:'sidesOn',D27:'graviesOn',D31:'pancettaOn',D39:'packetOut' })[task.id]
        const text = ({ D26:'Both side pans on',D27:'Both gravy pans on',D31:'Pancetta on the heat',D39:'Yorkshires out' })[task.id]
        return '<p>' + button('milestone',record[key] == null ? 'Log ' + text.toLowerCase() : text + ' · ' + timeOf(record[key]),'data-key="' + key + '" ' + ID(task.id)) + '</p>'
      })() : ''}
      ${active && task.id === 'D33' ? '<div class="task-actions">' +
        button('milestone',record.rollingBoil ? 'Boil logged ' + timeOf(record.rollingBoil) : 'Log actual rolling boil','data-key="rollingBoil" ' + ID(task.id)) +
        button('milestone',record.chestnuts ? 'Chestnuts logged ' + timeOf(record.chestnuts) : 'Log chestnuts in pan','data-key="chestnuts" ' + ID(task.id)) + '</div>' : ''}
      ${['D20','D23','D25'].includes(task.id) && !state.tasks.D25?.actualFinish ? '<p>' + button('crisp','Optional crackling finish') + '</p>' : ''}
      ${['DHOLD','D36','D38','D40'].includes(task.id) ? '<p>' + button('holds','Record temperatures (optional)','data-return="' + task.id + '"')
        + (unsettledLow(state,holdDishes(task.id),now).length ? ' ' + button('low-hold','Deal with a low temperature','data-return="' + task.id + '"') : '') + '</p>' : ''}
      <div class="task-actions"><button class="button primary" name="intent" value="${active ? 'finish' : 'start'}">${active ? 'Mark done' : task.id === 'D14' ? 'Confirm boil and start timer' : 'Start task'}</button>
      ${probeKeys.length ? '<button class="button" name="intent" value="save">Save readings</button>' : ''}</div>
      <details class="task-notes"${record.notes ? ' open' : ''}><summary>Notes</summary>
        <label><span class="sr-only">Task notes</span><textarea name="notes" rows="2" maxlength="4000">${v(record.notes)}</textarea></label>
        ${probeKeys.length ? '' : '<button class="button small" name="intent" value="save">Save notes</button>'}</details>
    </form>` : record.notes ? '<p>' + v(record.notes) + '</p>' : ''}
    <details class="task-notes"><summary>More actions</summary><div class="task-actions">
      ${hasRecipe(task.recipeId) ? '<a class="button" href="#recipes/' + v(task.recipeId) + '" data-action="close-link">Open recipe</a>' : ''}
      ${button('new-timer','Set timer','data-name="' + v(task.title) + '"')}
      ${pending ? button('edit-task','Edit forecast',ID(task.id)) + button('snooze','Snooze 5 min',ID(task.id)) + button('skip','Skip with a reason',ID(task.id),'button danger') : ''}
      ${['probeBoth','probePork'].includes(gate) ? button('repeat-probe','Repeat check in 15 min','data-key="' + (gate === 'probeBoth' ? 'both' : 'pork') + '"') : ''}
    </div></details>`
}

export function holdDialog(state,from) {
  const relevant = holdDishes(from)
  return `<p>Use a clean probe. Hold hot food at 63°C or above. If below, assess how long it has been out of safe holding. Chill promptly where safe or reheat once until steaming throughout if appropriate. Discard if safety is uncertain. Medium rare beef will read lower while it rests. Serve it within two hours of leaving the oven.</p>
    <form id="hold-form" data-return="${v(from)}">${relevant.map(id => {
      const prior = state.holds[id]?.at(-1)
      return '<div class="hold-row">' + field(dishName(id) + ' (°C)',id,'','number','min="-20" max="150" step="0.1"')
        + '<small>' + (prior ? 'Last ' + v(prior.temp) + '°C at ' + timeOf(prior.time) : 'No reading yet') + '</small></div>'
    }).join('')}<label>Notes or corrective action<textarea name="notes" rows="2" maxlength="4000"></textarea></label>
    <button class="button primary">Save temperatures</button></form>`
}

export function lowHoldDialog(state,from,now) {
  const dishes = unsettledLow(state,holdDishes(from),now)
  return `<p>Hot food can fall below 63°C once, for up to two hours, before you serve it. After that, or if you’re unsure how long it’s been, don’t serve it.</p>
    <form id="low-hold-form" data-return="${v(from)}">${dishes.map(id => {
      const limit = serveBy(state,id)
      const canServe = limit != null && now <= limit
      return `<fieldset><legend>${v(dishName(id))} · ${v(state.holds[id].at(-1).temp)}°C</legend>
        ${canServe ? `<label class="check-field"><input type="radio" name="${id}" value="serve"> <span>Serve it by ${timeOf(limit)}</span></label>`
          : '<p>It’s been too long to serve this as it is.</p>'}
        <label class="check-field"><input type="radio" name="${id}" value="again"> <span>Heat it up, then check it again</span></label>
        <label class="check-field"><input type="radio" name="${id}" value="out"> <span>Leave it out of dinner</span></label></fieldset>`
    }).join('')}<button class="button primary">Save and carry on</button></form>`
}

export function timersDialog(state,now) {
  const timers = Object.entries(state.timers).filter(([,timer]) => timer.status !== 'cancelled')
  return `<p>Timers use their own clocks. Keep the app visible for alerts.</p>${button('new-timer','New timer','','button primary')}
    ${timers.length ? timers.map(([id,timer]) => `<article class="timer-row"><div><h3>${v(timer.name)}</h3>
      <b data-timer-id="${v(id)}">${timer.status === 'expired' ? 'Time’s up' : durationText(Math.ceil((timer.status === 'paused' ? timer.remaining : timer.expiry - now) / 1000))}</b></div>
      <div class="task-actions">${timer.status === 'running' ? button('timer-pause','Pause',ID(id),'button small') : timer.status === 'paused' ? button('timer-resume','Resume',ID(id),'button small') : ''}
      ${button('timer-cancel',timer.status === 'expired' ? 'Dismiss' : 'Cancel',ID(id),'button small')}</div></article>`).join('') : '<p>No timers yet.</p>'}`
}

export function printView(state,plan,previewAt = null) {
  const prep = prepPlan(state,previewAt)
  return `<h1>Christmas Kitchen</h1><p>${v(humanDate(state.settings.date))} · ${state.settings.guests} diners · Target ${v(state.settings.serve)} · Forecast ${timeOf(plan.forecast)} ${plan.unconfirmed.length ? ' (provisional)' : ''}</p>
    ${issuesPanel(plan).replace('<details','<details open')}${DAYS.slice(0,2).map(date => {
      const tasks = prep.tasks.filter(task => task.day === date)
      const extra = date === DAYS[1] ? ' · ' + timeLabel(prep.total) + ' total' +
        (state.eveStartedAt == null ? ' (example)' : '') + prep.issues.map(issue => '<br>' + v(issue)).join('') : ''
      return '<h2>' + humanDate(date) + '</h2><p>' + prepSummary(tasks) + extra + '</p><ul>' + tasks.map(task =>
        '<li>' + formatMinute(task.plannedStart) + ' · <strong>' + v(task.title) + '</strong> ' + v(task.instructions) + '</li>').join('') + '</ul>'
    }).join('')}
    <h2>Christmas Day agenda</h2><p>${activeTime(plan.tasks,state.settings.overrides)} hands-on across the day</p><table><thead><tr><th>Working time</th><th>Baseline</th><th>Task</th></tr></thead><tbody>${plan.tasks.map(task =>
      '<tr><td>' + slotTime(plan,task.start) + '–' + slotTime(plan,task.end) + '</td><td>' + formatMinute(task.plannedStart) + '</td><td><strong>' + task.id + ' ' + v(task.title) + '</strong><br>' + v(task.instructions) + '</td></tr>').join('')}</tbody></table>
    <h2>Recipes</h2>${cookingRecipes.map(recipe => recipeFor(recipe,state.settings)).map(recipe => `<section class="print-recipe"><h3>${v(recipe.title)}</h3>
      <p>${v(recipe.yield)} · ${v(recipe.active)} active · ${v(recipe.passive)} passive</p>
      <p><strong>Equipment</strong> ${v(recipe.equipment)}</p>${recipeIngredients(recipe,state)}
      ${recipeMethod(recipe,false)}<p><strong>Make ahead</strong> ${v(recipe.advance)}</p></section>`).join('')}
    <h2>For the table</h2>${recipes.filter(recipe => recipe.bought).map(recipe =>
      '<p><strong>' + v(recipe.title) + '</strong> ' + v(recipe.advance) + '</p>').join('')}`
}

export const displayDate = humanDate
