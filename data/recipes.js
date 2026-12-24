const ingredient = (id, name, amount, unit, category, options = {}) =>
  ({ id, name, amount, unit, category, ...options })
const produce = (id, name, amount, unit = 'g', options) => ingredient(id, name, amount, unit, 'Produce', options)
const chilled = (id, name, amount, unit = 'g', options) => ingredient(id, name, amount, unit, 'Chilled', options)
const pantry = (id, name, amount, unit = '', options) => ingredient(id, name, amount, unit, 'Pantry', options)
const liquids = (id, name, amount, options) => ingredient(id, name, amount, 'ml', 'Drinks and stock', options)
const butter = amount => chilled('butter', 'Butter', amount, 'g', { pack: 250 })
const shallots = produce('shallots', 'Shallots', 2, '')
const thyme = produce('thyme', 'Fresh thyme', 2, 'sprigs')
const bay = pantry('bay', 'Bay leaves', 1)
const flour = pantry('flour', 'Plain flour', 30, 'g')
const oil = pantry('neutral', 'Neutral oil', 1, 'tbsp')
const seasoning = pantry('seasoning', 'Salt and pepper', null)

export const potatoGrams = 1750

export const recipes = [
  {
    id: 'PORK', title: 'Seasoned porchetta', category: 'Roasts', yield: '2 kg ordered joint', active: '40 min plus checks', passive: '2 h 45 min estimated, plus about 40 min rest',
    equipment: 'Oven A, roasting tin and rack, clean probe, carving board',
    ingredients: [
      ingredient('pork', 'Seasoned porchetta', 2000, 'g', 'Meat order', { ordered: true }),
      { ...oil, optional: true }, { ...seasoning, name: 'Extra salt on skin only if the butcher advises', optional: true }
    ],
    advance: 'On Christmas Eve, dry the skin on a tray in the fridge if the butcher says it’s OK. Keep the pork away from ready-to-eat food and leave the string on.',
    steps: [
      ['D02', 'Unwrap the pork and pat it dry. Set it on a rack in a roasting tin. The butcher has seasoned it with garlic and herbs. Add oil or salt to the skin only if the butcher recommends it.'],
      ['D03', 'Start at 200°C fan for 30 minutes, then turn the oven down to 160°C. Check the centre well before you expect it to be done. Follow the butcher’s safe cooking instructions if they differ.'],
      ['D20', 'Set the probe alarm to 70°C when the pork goes in. When it sounds, check two other thick spots with a clean probe, avoiding pockets of fat. Look for 70°C for 2 minutes or an equivalent time and temperature. If it’s cooked early, turn the oven down to 80°C fan and leave the pork in, keeping it above 63°C. To finish the crackling, turn the oven up to 220°C about 30 minutes before the pork comes out. Give it 10–20 minutes once hot and keep an eye on it.'],
      ['D25', 'Rest the pork uncovered somewhere warm until you carve, for at least 20 minutes. Leaving it uncovered keeps the crackling crisp. Save the tin juices and skim off the fat. Check that it stays safely hot.'],
      ['D38', 'Carve at the last minute and tip the juices from the board into the gravy.']
    ]
  },
  {
    id: 'BEEF', title: 'Boned and rolled rib of beef', category: 'Roasts', yield: '2 kg ordered joint', active: '35 min plus checks', passive: '1 h 40 min estimated, plus about 50 min rest',
    equipment: 'Oven B, roasting tin, clean probe, carving board, loose foil',
    ingredients: [ingredient('beef', 'Boned and rolled rib of beef', 2000, 'g', 'Meat order', { ordered: true }), oil, seasoning],
    advance: 'Keep the joint wrapped on the bottom shelf of the fridge at 5°C or below. Ask the butcher about the use-by date and cooking instructions when you collect it.',
    steps: [
      ['D06', 'Take the beef out of the fridge about an hour before cooking. Leave the fat and string on and pat it dry.'],
      ['D07', 'Roast at 200°C fan for 20 minutes, then turn down to 160°C for about 80 minutes. The time in the schedule is a guide.'],
      ['D13', 'The butcher suggests 20 minutes per 500g for medium rare, so 80 minutes at 160°C for 2 kg after the first 20 minutes at 200°C. Set the probe alarm to 50°C when the beef goes in and glance at the reading from 15:30. It may be ready early, so take it out as soon as the alarm sounds.'],
      ['D21', 'Save the juices from the tin. Rest the beef on a warm dish, loosely covered with foil, for at least 20 minutes. It will carry on warming to medium rare. UK food safety advice is to cook rolled joints all the way through, so cook slices through for anyone pregnant, very young, older or unwell.'],
      ['D36', 'If the outside feels cool after resting, put the beef in oven A, uncovered, for 5 minutes at about 17:34, while the oven heats for the Yorkshires. Take it out sooner if the centre reaches 55°C. Snip off the string, carve across the grain and save the resting juices for the gravy. The end slices will be the most cooked.']
    ]
  },
  {
    id: 'POT', title: 'Crispy roast potatoes', category: 'Sides', yield: '8 servings', active: '25 min on the 23rd, 46 min on Christmas Eve and 5 min on the day', passive: '10 min boil, 10 min steam-dry, 15 min fat heating, 65–75 min roast, then 30–35 min to reheat',
    equipment: 'One large saucepan, colander, one roomy roasting tray, oven B',
    ingredients: [produce('potatoes', 'Maris Piper or King Edward potatoes', potatoGrams), chilled('fat', 'Goose fat or neutral high-heat oil', 90, 'g', { max: 110 }), seasoning],
    advance: 'Peel on 23 December and roast fully on Christmas Eve. Cool quickly in shallow containers and refrigerate within two hours at 5°C or below. Reheat just once on Christmas Day.',
    steps: [
      ['P2416', 'On 23 December, peel and cut into even 5–6 cm pieces. Submerge in cold, unsalted water. Cover and refrigerate at 5°C or below. Cook within 24 hours.'],
      ['P2423', 'On Christmas Eve, heat oven B to 200°C fan. Drain the potatoes and parboil in fresh salted water for 10 minutes from a rolling boil.'],
      ['P2424', 'Drain, shake in the colander to rough up the edges and steam dry for 10 minutes.'],
      ['P2425', 'Heat the fat in the roasting tray for 15 minutes.'],
      ['P2426', 'Roll the potatoes in hot fat and spread out in one layer. Roast for 65–75 minutes, turning at 30 and 50 minutes. Cook them all the way through.'],
      ['P2430', 'Spread out in shallow containers to cool quickly. Cover and refrigerate within two hours at 5°C or below.'],
      ['DREHEAT', 'On Christmas Day put them back in a single layer in oven B at 190°C fan alongside the carrots and parsnips. Allow 30–35 minutes, shaking halfway.'],
      ['DPOTOUT', 'Break one open. Give them longer if needed until crisp and steaming hot right through. Reheat only once.']
    ]
  },
  {
    id: 'ROOT', title: 'Honey-roasted parsnips and Chantenay carrots', category: 'Sides', yield: '8 servings', active: '15 min prep plus 12 min handling', passive: '35–45 min roasting',
    equipment: 'Oven B, shallow root trays, large bowl',
    ingredients: [produce('parsnips', 'Parsnips', 1000), produce('carrots', 'Chantenay carrots', 800), pantry('olive', 'Olive oil', 45, 'ml'), pantry('honey', 'Honey', 2, 'tbsp'), pantry('red-vinegar', 'Red wine vinegar', 1, 'tbsp'), seasoning],
    advance: 'Leave the roots whole until Christmas Day. Prep them while the pork roasts.',
    steps: [
      ['DROOTPREP', 'On a clean board, peel the parsnips and cut into even batons. Trim the carrots and halve larger ones. Cover and chill until you’re ready to season them.'],
      ['D18', 'Toss the carrots and parsnips with olive oil, salt and pepper. Give them enough tray space to sit in one layer.'],
      ['D24R', 'Roast at 190°C fan for 35–45 minutes and give them a turn halfway through. If the beef is still in, use a checked alternative or give dinner a little longer.'],
      ['D30H', 'Drizzle over the honey for the last 10 minutes.'],
      ['D33R', 'Toss with the red wine vinegar just before they go to the table.']
    ]
  },
  {
    id: 'SPROUT', title: 'Brussels sprouts with pancetta and chestnuts', category: 'Sides', yield: '8 servings', active: '20 min prep plus 12 min finishing', passive: '4–5 min blanch; 6–8 min fry, 2 min chestnuts and 3–5 min toss',
    equipment: 'Two hob rings, saucepan and large sauté pan, colander',
    ingredients: [produce('sprouts', 'Brussels sprouts', 1000), chilled('pancetta', 'Diced pancetta', 250), pantry('chestnuts', 'Cooked peeled chestnuts', 200, 'g'), butter(25), seasoning],
    advance: 'Trim and halve large sprouts on the 24th. Refrigerate sprouts, pancetta and chestnuts separately. Earlier blanching is possible if chilled promptly.',
    steps: [
      ['D33', 'Blanch the sprouts for 4–5 minutes from a rolling boil. Drain them when they’re almost tender.'],
      ['D31', 'Fry the pancetta for 6–8 minutes until cooked and golden, then give the chestnuts 2 minutes in the same pan.'],
      ['D34', 'Add the sprouts and butter and toss everything together for 3–5 minutes. Taste for seasoning and serve hot.']
    ]
  },
  {
    id: 'CABBAGE', title: 'Braised red cabbage', category: 'Sides', yield: '8 servings', active: '25 min plus stir checks', passive: '60–75 min simmer, then 15–20 min reheat',
    equipment: 'Covered saucepan and shallow cooling container',
    ingredients: [produce('cabbage', 'Red cabbage', 1000), produce('apples', 'Eating apples', 2, ''), produce('onion', 'Red onion', 1, ''), butter(30), pantry('sugar', 'Brown sugar', 2, 'tbsp'), pantry('red-vinegar', 'Red wine vinegar', 3, 'tbsp'), ingredient('water', 'Water', 100, 'ml', null), pantry('cinnamon', 'Cinnamon stick', 1), pantry('cloves', 'Cloves', 3), seasoning],
    advance: 'Cook on the 24th. Cool promptly in a shallow container and refrigerate within 1–2 h.',
    steps: [
      ['P2306', 'On 23 December, shred the cabbage and slice the onion. Cover separately and chill.'],
      ['P2401', 'On Christmas Eve, peel, core and dice the apples just before cooking.'],
      ['P2402', 'Soften the onion in butter for 5 minutes. Add the rest, cover and simmer gently for 60–75 minutes. Stir now and then and add a splash of water if it’s looking dry.'],
      ['P2408', 'Fish out the cinnamon and cloves. Taste for sweetness and sharpness before cooling.'],
      ['D26', 'Reheat covered for 15–20 min, stirring until steaming throughout. Serve hot.']
    ]
  },
  {
    id: 'PUREE', title: 'Celeriac purée', category: 'Sides', yield: '8 servings', active: '25 min prep plus stirring', passive: '20–25 min from boil, then 15–20 min reheat',
    equipment: 'Saucepans, colander, blender, shallow container',
    ingredients: [produce('celeriac', 'Celeriac', 1200, 'g', { purchase: 1500, detail: 'trimmed' }), chilled('milk', 'Whole milk', 200, 'ml', { extra: 'plus a little to loosen' }), chilled('cream', 'Double cream', 100, 'ml'), butter(50), seasoning],
    advance: 'Cook on the 24th. Cool promptly and refrigerate.',
    steps: [
      ['P2409', 'Peel the celeriac and cut it into 2–3 cm cubes.'],
      ['P2411', 'Boil in lightly salted water for 20–25 min until soft. Drain well.'],
      ['P2415', 'Warm the milk and cream. Blend the drained celeriac with the butter, adding the warm milk and cream a little at a time until smooth. Taste and season.'],
      ['D26', 'Reheat gently for 15–20 min, stirring often, until steaming throughout. Loosen with milk as needed.']
    ]
  },
  {
    id: 'BGRAVY', title: 'Red wine beef gravy', category: 'Gravies', yield: 'About 1 litre', active: '25 min prep plus finishing', passive: '35–45 min simmer',
    equipment: 'Saucepan, whisk, sieve, roasting tin, gravy jug',
    ingredients: [liquids('wine', 'Dry red wine', 500, { pack: 750, extra: 'allow for deglazing' }), liquids('beef-stock', 'Low-salt beef stock', 1000, { extra: 'allow for deglazing' }), shallots, butter(30), flour, thyme, bay, pantry('jelly', 'Redcurrant jelly', 1, 'tsp', { optional: true }), seasoning, ingredient('beef-juices', 'Beef pan and resting juices', null, '', null)],
    advance: 'Prep the shallots on the 23rd and make the base on Christmas Eve. Cool in a shallow container and refrigerate promptly.',
    steps: [
      ['P2403', 'On the 23rd, chop the shallots and refrigerate in a covered tub labelled “beef”. Weigh the flour separately.'],
      ['P2404', 'On Christmas Eve, soften the shallots in butter for 5 minutes. Stir in the flour for 2 minutes, then whisk in the wine and stock a little at a time. Add the herbs and simmer for 35–45 minutes, until you’ve got about 0.9–1 litre. Strain, season and stir in a little redcurrant jelly if you like.'],
      ['D27', 'Skim the fat off the beef juices. Pour a splash of stock or wine into the tin, scrape up the sticky bits and tip it into the gravy. Simmer, then taste and adjust the thickness.'],
      ['D38', 'Stir in the juices from the resting beef and bring the gravy back to steaming hot before serving.']
    ]
  },
  {
    id: 'PGRAVY', title: 'Cider and pork gravy', category: 'Gravies', yield: 'About 1 litre', active: '25 min prep plus finishing', passive: '30–40 min simmer',
    equipment: 'Saucepan, whisk, sieve, roasting tin, gravy jug',
    ingredients: [liquids('cider', 'Dry cider', 500, { pack: 750, extra: 'allow for deglazing' }), liquids('pork-stock', 'Low-salt chicken or pork stock', 750), shallots, butter(30), flour, pantry('mustard', 'Dijon mustard', 1, 'tsp'), thyme, bay, pantry('cider-vinegar', 'Cider vinegar', 1, 'tsp'), seasoning, ingredient('pork-juices', 'Pork pan and resting juices', null, '', null)],
    advance: 'Prep the shallots on the 23rd and make the base on Christmas Eve. Cool in a shallow container and refrigerate promptly.',
    steps: [
      ['P2405', 'On the 23rd, chop the shallots and refrigerate in a covered tub labelled “pork”. Weigh the flour separately.'],
      ['P2406', 'On Christmas Eve, soften the shallots in butter for 5 minutes. Stir in the flour for 2 minutes, then whisk in the cider and stock. Stir in the mustard and herbs. Simmer for 30–40 minutes until the gravy is as thick as you like, then strain it.'],
      ['D27', 'Skim the fat off the pork juices. Splash some cider into the tin and scrape up the sticky bits. Add everything to the gravy and bring it to a simmer.'],
      ['D38', 'Stir in the resting juices and cider vinegar. Taste for seasoning and serve steaming hot.']
    ]
  },
  {
    id: 'YORK', bought: true, title: 'Frozen Yorkshire puddings', category: 'Sides', yield: '12–16 puddings', active: '3 min', passive: '7 min from loading',
    equipment: 'Oven A and baking tray',
    ingredients: [ingredient('yorks', 'Frozen Yorkshire puddings', 12, '', 'Frozen', { max: 16, ready: true })],
    advance: 'Keep frozen. Verify packet time, temperature and tray capacity. Thaw only if directed.',
    steps: [['D32', 'Preheat oven A after pork, using the packet setting.'], ['D37', 'Load frozen puddings on a tray. Use the packet time and temperature.'], ['D39', 'Remove at the actual packet endpoint and serve promptly.']]
  },
  {
    id: 'PIGS', bought: true, title: 'Pigs in blankets', category: 'Sides', yield: '16 pieces', active: '5 min plus preheat', passive: 'About 25 min, follow packet',
    equipment: 'Outdoor oven and separate baking tray',
    ingredients: [chilled('pigs-in-blankets', 'Ready-made pigs in blankets', 16, '', { ready: true })],
    advance: 'Keep chilled and check the use-by date. Follow the packet temperature and cooking time, allowing enough space on the tray.',
    steps: [['DPIGPRE', 'Preheat the outdoor oven to the packet setting.'], ['DPIGLOAD', 'Arrange on a separate tray in one layer. Start the timer when loaded.'], ['DPIGTURN', 'Turn or check halfway through as directed.'], ['DPIGOUT', 'Cook thoroughly, check the centre and serve hot.']]
  },
  {
    id: 'SAUCE', bought: true, title: 'Apple sauce and horseradish', category: 'Condiments', yield: 'One jar of each', active: '2 min', passive: 'None',
    equipment: 'Two serving dishes and separate clean spoons',
    ingredients: [ingredient('apple-sauce', 'Bramley apple sauce', 200, 'g', 'Condiments', { max: 300, jars: true, ready: true }), ingredient('horseradish', 'Horseradish', 150, 'g', 'Condiments', { max: 200, jars: true, ready: true })],
    advance: 'Follow label storage instructions.',
    steps: [['D40', 'Serve separately with clean spoons. Set out bowls and spoons while prewarming dishes.']]
  }
]

export const cookingRecipes = recipes.filter(recipe => !recipe.bought)

export const extras = [
  ...['Foil', 'Kitchen paper', 'Storage containers', 'Probe batteries', 'Heatproof serving dishes'].map((name, index) =>
    ingredient('kit-' + index, name, null, '', 'Equipment and consumables'))
]

export function ingredientAmount(item, count, shopping = false) {
  const multiplier = item.ordered ? 1 : count / 8
  const round = value => {
    if (item.unit === 'g' && value >= 1000) return String(Math.round(value / 10) / 100) + ' kg'
    const amount = item.unit ? Math.round(value * 100) / 100 : Math.ceil(value)
    return String(amount) + (item.unit ? ' ' + item.unit : '')
  }
  if (item.amount == null) return ''
  const quantity = round((shopping && item.purchase ? item.purchase : item.amount) * multiplier)
  const range = item.max ? quantity + '–' + round(item.max * multiplier) : quantity
  if (shopping && item.jars) return Math.ceil(multiplier) + (multiplier > 1 ? ' jars' : ' jar') + ' (' + range + ')'
  if (shopping && item.pack && item.pack >= item.amount * multiplier) return round(item.pack) + ' pack/bottle'
  return range + (item.detail && !shopping ? ' ' + item.detail : '') + (shopping && item.extra ? ' · ' + item.extra : '')
}

export function shoppingItems() {
  const items = new Map()
  for (const item of [...recipes.flatMap(recipe => recipe.ingredients), ...extras]) {
    if (!item.category) continue
    const previous = items.get(item.id)
    if (previous) {
      if (item.amount != null) previous.amount += item.amount
      previous.optional = previous.optional && item.optional
    } else items.set(item.id, { ...item })
  }
  return [...items.values()]
}
