export const minute = time => {
  const [hour, min] = time.split(':').map(Number)
  return hour * 60 + min
}
export const DAYS = ['2026-12-23', '2026-12-24', '2026-12-25']

export const preflight = {
  supplier: 'I’ve checked the butcher’s instructions and the use-by dates',
  weights: 'I’ve checked both joint weights',
  profile: 'I’ve checked how to cook both joints safely',
  ovens: 'I’ve checked both fan ovens and the time they take to heat up',
  probes: 'The probes are clean and the batteries work',
  trays: 'Both veg trays fit together in oven B with room for air to circulate',
  hob: 'I’ve checked the four hob rings and pan sizes',
  packet: 'I’ve checked the Yorkshire packet time and temperature',
  pigsPacket: 'I’ve checked the pigs in blankets packet, outdoor oven and tray space',
  fridge: 'The fridge is at 5°C or below',
  holding: 'I’ve checked that my insulated dishes keep food at 63°C or above',
  portions: 'My pan and tray fit the potatoes and I can chill them overnight'
}
export const resourceLabels = {
  A: 'Oven A', B: 'Oven B', OUT: 'Outdoor oven', 
  H1: 'Hob 1', H2: 'Hob 2', H3: 'Hob 3', H4: 'Hob 4', HOLD: 'Insulated hot holding'
}
export const holdItems = {
  BEEF: { from: 'D21', rest: 30, carve: 'D36', quality: 65 },
  PORK: { from: 'D25', rest: 20, carve: 'D38', quality: 35 },
  POT: { from: 'DPOTOUT', rest: 0, quality: 35 },
  ROOT: { from: 'D33R', rest: 0, quality: 30 },
  CABBAGE: { from: 'D30', rest: 0, quality: 45 },
  PUREE: { from: 'D30', rest: 0, quality: 45 },
  SPROUT: { from: 'D34', rest: 0, quality: 25 },
  BGRAVY: { from: 'D33', rest: 0, quality: 45 },
  PGRAVY: { from: 'D33', rest: 0, quality: 45 },
  YORK: { from: 'D39', rest: 0, quality: 10 },
  PIGS: { from: 'DPIGOUT', rest: 0, quality: 20 }
}

const prep = (id, time, duration, title, instructions, recipeId = null, options = {}) =>
  ({ id, day: id.startsWith('P23') ? DAYS[0] : DAYS[1], plannedStart: minute(time),
    activeDurationMin: duration, passiveDurationMin: 0, title, instructions, recipeId,
    dependencies: [], resources: [], readinessGate: null, earliestStart: 0,
    latestFinish: 1440, adjustable: !options.fixed, ...options })

// Keep existing checklist IDs when moving work between days so saved ticks still match.
export const prepTasks = [
  prep('P2301','09:30',10,'Check fridge and equipment','Verify fridge at 5°C or lower, make room for a covered bowl of potatoes and tomorrow’s cooked dishes, reserve the bottom shelf for meat and check stock and equipment.'),
  prep('P2302','11:00',60,'Errands and food storage','Collect the meat when arranged with your butcher. Ask about cooking and storage instructions, use-by dates and rolled-beef safety. Return promptly and refrigerate.',null,{ fixed:true }),
  prep('P2303','13:00',20,'Check packet timings and the kitchen kit','Note the Yorkshire pudding and pigs in blankets packet timings, check the outdoor oven, and read the butcher’s instructions. Check that the potato pan and tray are big enough, both veg trays fit in oven B together and you can keep the finished dishes safely hot.'),
  prep('P2304','14:00',30,'Finish shopping and check equipment','Check serving dishes, probes, spare batteries, and equipment in Shopping.'),
  prep('P2416','14:30',25,'Peel the potatoes and chill in water','Cut into even 5–6 cm pieces. Cover completely with cold, unsalted water, put a lid on and refrigerate at 5°C or below. Cook within 24 hours. If you plan a late start tomorrow, peel them later today.','POT',{ day:DAYS[0] }),
  prep('P2403','14:55',10,'Get the beef gravy ingredients ready','Dice the shallots and chill in a covered tub labelled “beef”. Weigh the flour and set out the unopened wine and stock according to their labels.','BGRAVY',{ day:DAYS[0] }),
  prep('P2405','15:05',10,'Get the cider gravy ingredients ready','Chop the remaining shallots and chill in a separate covered tub labelled “pork”. Weigh the flour and leave the cider and stock sealed.','PGRAVY',{ day:DAYS[0] }),
  prep('P2306','15:15',10,'Shred the red cabbage and slice the onion','Cover separately and chill straight away. Leave the apples whole until tomorrow.','CABBAGE'),
  prep('P2305','15:25',10,'Check the plan and save a backup','Look for anything that needs sorting in Settings, then save a backup.'),
  prep('P2421','10:00',5,'Heat oven B to 200°C fan','Allow 30 minutes and check the actual heat before adding the fat.','POT',{ timer:30 }),
  prep('P2422','10:05',10,'Put the potatoes on to boil','Drain the overnight water. Use one large saucepan of fresh salted water on hob 1. Wait for a rolling boil before starting the timer.','POT',{ after:[['P2416',0]] }),
  prep('P2423','10:15',0,'Start the 10-minute parboil','Tap Start when the water returns to a rolling boil. This starts the timer.','POT',{ after:[['P2422',0]], timer:10 }),
  prep('P2401','10:16',5,'Dice the apples for the cabbage','Peel, core and dice the apples. Get the sliced onion and shredded cabbage from the fridge.','CABBAGE'),
  prep('P2424','10:25',5,'Drain and roughen the potatoes','Shake them in the colander to rough up the edges. Leave to steam dry for at least 10 minutes.','POT',{ after:[['P2423',10]], timer:10 }),
  prep('P2402','10:30',5,'Start braising the cabbage','Soften the onion for 5 minutes on hob 1. Add the remaining ingredients, cover and simmer for 60–75 minutes. Stir occasionally.','CABBAGE',{ after:[['P2306',0],['P2401',0],['P2424',0]], resources:['H1'], passiveDurationMin:[60,75] }),
  prep('P2402S','10:35',2,'Check the cabbage simmer','Check heat and add a little water if needed.','CABBAGE'),
  prep('P2425','10:37',5,'Heat the fat in one roomy tray','Check oven B is at 200°C fan. Put the tray of fat in, then tap Start to time 15 minutes.','POT',{ after:[['P2421',30]], timer:15 }),
  prep('P2404','10:45',10,'Start red wine beef gravy','On hob 2, soften the beef gravy shallots in butter, stir in the flour and whisk in the wine and stock. Add herbs and simmer for 35–45 minutes.','BGRAVY',{ after:[['P2403',0]], resources:['H2'], passiveDurationMin:[35,45] }),
  prep('P2404S','10:55',2,'Check cabbage and beef gravy','Stir both pans and verify gentle simmers.','BGRAVY'),
  prep('P2426','11:00',5,'Roast the potatoes','Coat in hot fat and spread out in one layer. Tap Start once the tray is in to start the 65–75 minute roast.','POT',{ after:[['P2424',10],['P2425',15]], timer:65 }),
  prep('P2406','11:05',10,'Start cider pork gravy','On hob 3, soften the remaining shallots in butter, stir in the flour and whisk in the cider and stock. Add mustard and herbs. Simmer for 30–40 minutes.','PGRAVY',{ after:[['P2405',0]], resources:['H3'], passiveDurationMin:[30,40] }),
  prep('P2406S','11:15',3,'Stir and check the three pans','Stir both gravies and cabbage. Check liquid levels and heat.'),
  prep('P2409','11:18',15,'Peel and cube celeriac','Cut into even 2–3 cm cubes. Stir cider gravy before peeling.','PUREE'),
  prep('P2427','11:35',3,'Turn the potatoes','Give each piece a turn so it colours evenly.','POT',{ after:[['P2426',30]] }),
  prep('P2407','11:38',5,'Strain and cool beef gravy','Strain into a shallow container and start cooling. Check cider gravy as you finish.','BGRAVY'),
  prep('P2408','11:43',5,'Finish and cool cabbage','Remove spices, check seasoning and transfer into shallow containers.','CABBAGE'),
  prep('P2410','11:48',5,'Strain and cool cider gravy','Strain into a shallow container and start cooling.','PGRAVY'),
  prep('P2428','11:55',3,'Turn the potatoes again','Check the edges are crisping up.','POT',{ after:[['P2426',50]] }),
  prep('P2411','12:00',5,'Bring celeriac to the boil','Use hob 1. Once boiling, cook for 20–25 minutes. Drain when tender.','PUREE',{ after:[['P2409',0]], resources:['H1'], passiveDurationMin:[20,25] }),
  prep('P2429','12:10',5,'Check the potatoes and start cooling','Once fully cooked, take them out of oven B. Spread out in shallow containers to cool quickly. Start the cooling timer as soon as they come out.','POT',{ after:[['P2426',65]], timer:45 }),
  prep('P2413','12:15',5,'Refrigerate beef gravy and cabbage','Confirm both are chilled promptly in shallow containers in a fridge at 5°C or lower. Use an ice bath if needed.',null,{ cooling:['P2407','P2408'] }),
  prep('P2414','12:25',5,'Warm milk and cream','Warm gently on H2. Check celeriac for tenderness.','PUREE',{ resources:['H2'] }),
  prep('P2415','12:30',10,'Blend and cool celeriac purée','Drain well, blend with butter and warm dairy, season and cool in shallow containers.','PUREE'),
  prep('P2430','12:55',5,'Refrigerate the roast potatoes','Chill as soon as cool, within two hours of leaving the oven. Cover and keep separate from raw meat.','POT',{ cooling:['P2429'] }),
  prep('P2417','13:00',5,'Refrigerate cider gravy and purée','Confirm refrigeration at 5°C or lower within two hours. Use shallow containers and an ice bath if necessary.',null,{ cooling:['P2410','P2415'] }),
  prep('P2418','13:05',20,'Prepare sprouts, pancetta and chestnuts','Trim and halve large sprouts. Refrigerate all three ingredients separately.','SPROUT'),
  prep('P2419','13:25',10,'Dry porchetta skin and clean up','Dry the skin on a tray only if the supplier allows. Keep the raw joint separate and clean hands, boards and tools.','PORK'),
  prep('P2420','13:35',10,'Check preparation and back up','Check the fridge and save a fresh backup. Leave the carrots and parsnips whole for tomorrow.')
]

export const prepReservations = [
  ['H1','P2402','P2408'], ['H2','P2404','P2407'], ['H3','P2406','P2410'],
  ['H1','P2411','P2415','start'], ['H2','P2414','P2414'],
  ['H1','P2422','P2424'], ['B','P2421','P2429']
]
export const edge = (id, lag = 0, event = 'finish', forecastOnly = false) =>
  ({ id, lag, event, forecastOnly })
const day = (id, time, duration, title, instructions, recipeId, dependencies = [], readinessGate = null, passiveDurationMin = 0) =>
  ({ id, day:DAYS[2], plannedStart:minute(time), activeDurationMin:duration,
    title,instructions,recipeId,dependencies,readinessGate,passiveDurationMin,
    resources:[], earliestStart:0, latestFinish:null, adjustable:true })

export const cookingTasks = [
  day('D01','13:40',5,'Preheat oven A','Set A to 200°C fan immediately. Check probes, trays and refrigeration.','PORK',[],null,30),
  day('D02','13:50',15,'Prepare the porchetta','Pat dry, keep ties intact and push a clean probe into the thickest part, away from fat. Place on rack in tin; wash hands, board and utensils.','PORK',[edge('D01')]),
  day('D03','14:10',5,'Load porchetta into oven A','Verify actual oven heat and load. Set the pork alarm to 70°C. The high roast starts once the joint is in.','PORK',[edge('D01',30,'start'),edge('D02')],'heat',30),
  day('DROOTPREP','14:25',15,'Prepare the carrots and parsnips','Use a clean board. Peel and cut the parsnips into batons. Trim the carrots and halve any large ones. Cover and chill until it’s time to season them.','ROOT',[edge('D03')]),
  day('D04','14:45',5,'Reduce oven A to 160°C','Change the setting after 30 min at high heat. Keep A occupied for the porchetta.','PORK',[edge('D03',30)]),
  day('D05','14:20',5,'Preheat oven B','Set B to 200°C fan immediately.','BEEF',[],null,25),
  day('D06','14:05',5,'Take the beef out of the fridge','Give it about an hour out of the fridge before it goes in. Leave the fat and string on and pat it dry. Keep it covered and away from other food. Wash hands, board and utensils.','BEEF'),
  day('D07','14:55',10,'Season the beef and put it in oven B','Season with salt and pepper just before it goes in. Push a clean probe into the centre and set the beef alarm to 50°C. Check the oven has reached 200°C fan. High roasting begins once the joint is in.','BEEF',[edge('D05',25,'start'),edge('D06')],'heat',20),
  day('D08','15:25',5,'Reduce oven B to 160°C','Change the setting after 20 min at high heat.','BEEF',[edge('D07',20)]),
  day('D09','15:15',5,'Glance at the pork reading','Read the probe display with the oven door shut. Skip this if the alarm is quiet.','PORK',[edge('D04')],'probePork'),
  day('D09B','15:30',5,'Glance at both readings','Read both displays with the oven doors shut. Your ovens run hot, so the beef could be ready early. If the beef alarm has sounded at 50°C, take the beef out. If you want to baste it, be quick with the door.',null,[edge('D04'),edge('D08')],'probeBoth'),
  day('D13','15:45',5,'Glance at both readings','Leave the oven doors shut. If the beef alarm has sounded at 50°C, take the beef out. If the pork alarm has sounded at 70°C, check two other thick spots. If they pass too, turn oven A down to 80°C fan and leave the pork in, keeping it above 63°C. Skip this if both alarms are quiet.',null,[edge('D04'),edge('D08')],'probeBoth'),
  day('D17','15:55',5,'Glance at both readings again','If the beef alarm has sounded at 50°C, take the beef out. If the pork alarm has sounded at 70°C, check two other thick spots. If they pass too, turn oven A down to 80°C fan and leave the pork in, keeping it above 63°C. Skip this if both alarms are quiet.',null,[edge('D04'),edge('D08')],'probeBoth'),
  day('D18','16:20',5,'Oil and season roots','Toss the chilled carrots and parsnips with oil, salt and pepper. Spread in a single layer on one tray.','ROOT',[edge('DROOTPREP')]),
  day('D17B','16:05',5,'Glance at both readings','If the beef alarm has sounded at 50°C, take the beef out. If the pork alarm has sounded at 70°C, check two other thick spots. If they pass too, turn oven A down to 80°C fan and leave the pork in, keeping it above 63°C. Skip this if both alarms are quiet.',null,[edge('D04'),edge('D08')],'probeBoth'),
  day('D20','16:15',5,'Check the crackling and both readings','If the beef alarm has sounded at 50°C, take the beef out. If the pork alarm has sounded at 70°C, check two other thick spots. If they pass too, turn oven A down to 80°C fan and leave the pork in, keeping it above 63°C. Crisp the skin just before it comes out at about 17:00.',null,[edge('D04'),edge('D08')],'probeBoth'),
  day('D21','16:45',5,'Take the beef out at 50–52°C','Go by the alarm at 50°C, not the clock. It may sound before 16:45, so take the beef out as soon as it does. Leave oven B on for the vegetables. At 50–52°C it should rest to medium rare, with more cooked edges. If it’s under 50°C, give it 5–10 more minutes. Leave the probe in while it rests. Save the pan juices. Rest it on a warm dish on the worktop, loosely covered with foil, for at least 20 minutes. Keep it out of the cool box, which would carry on cooking it.','BEEF',[edge('D08'),edge('D07',100,'finish',true)],'beef',25),
  day('D22','16:50',5,'Set oven B to 190°C fan','Once the beef is out, allow 15 minutes for the oven to come up to temperature. Leave a shelf free for each tray.','ROOT',[edge('D21')],null,15),
  day('D23','16:30',5,'Check both joints and the crackling','Glance at both readings. If the beef alarm has sounded at 50°C, take the beef out. If the pork is cooked but the skin needs work, set oven A to 220°C now. Once hot, crisp for 10–20 minutes and watch closely. Use the crackling timer.','PORK',[edge('D04'),edge('D08')],'probeBoth'),
  day('D24R','17:05',3,'Put the carrots and parsnips in oven B','Check B has reached 190°C fan. Leave the other shelf free for the potatoes. Roast for 35–45 minutes.','ROOT',[edge('D18'),edge('D22',15,'start')],'heat',[35,45]),
  day('DREHEAT','17:08',2,'Put the roast potatoes in oven B','Spread yesterday’s cooked potatoes on their own tray. Check B is at 190°C fan. Reheat once for about 30–35 minutes, until steaming hot throughout.','POT',[edge('D24R')],'heat',30),
  day('D25','17:00',5,'Remove porchetta when safe and crisp','When the alarm sounds at 70°C, check two other thick spots with a clean probe, as one probe can sit in fat or off-centre. All three need to hold 70°C for 2 minutes. Save the juices. Rest it uncovered somewhere warm until you carve, for at least 20 minutes.','PORK',[edge('D04'),edge('D03',165,'finish',true)],'pork',20),
  day('D26','16:55',5,'Reheat cabbage and purée','Use hob rings 1 and 2. Cover the cabbage and stir both pans often. Reheat until steaming throughout.','CABBAGE',[],null,[15,20]),
  day('D27','17:10',5,'Reheat both gravies','Skim and deglaze both tins. Add the juices to the gravies and put the pans on hob rings 3 and 4.','BGRAVY',[edge('D21'),edge('D25')],null,15),
  day('D23P','16:40',5,'Check the porchetta','Check the pork reading and the crackling. Glance at the beef too if it’s still in.','PORK',[edge('D04')],'probePork'),
  day('D29','16:25',5,'Get the serving dishes ready','Set out the sprout saucepan and the pancetta pan, and fill the kettle. Prewarm the insulated dishes, set out the carving board and put spoons with the sauces.',null),
  day('D30','17:15',5,'Check and cover the cabbage and purée','Check both are steaming throughout. Transfer to prewarmed insulated dishes to free up hob rings 1 and 2.','PUREE',[edge('D26',15,'start')],'steamingSides'),
  day('D31','17:20',2,'Start the sprout water and pancetta','Boil the kettle and fill the sprout pan from it, so it’s boiling by 17:30. Put it on hob 1 and the pancetta on hob 2. Log when the pancetta goes in.','SPROUT',[edge('D30')],'pancetta',6),
  day('D28R','17:22',2,'Turn both trays','Turn the carrots and parsnips, then give the potatoes a shake. Keep oven B at 190°C fan.','ROOT',[edge('D24R',14),edge('DREHEAT',12)]),
  day('DPIGPRE','16:35',3,'Preheat the outdoor oven','Set the outdoor oven to the packet temperature. Allow time to heat up and check the heat before loading.','PIGS',[],null,30),
  day('DPIGLOAD','17:24',2,'Put the pigs in blankets in the outdoor oven','Put the chilled pigs in blankets on a separate tray in one layer. Follow the packet. Tap Mark done when the tray is in to start the cooking timer.','PIGS',[edge('DPIGPRE',30,'start')],'heat',25),
  day('D32','17:26',2,'Set oven A for the Yorkshires','Check A is free and use the packet temperature.','YORK',[edge('D25')],null,20),
  day('DHOLD','17:28',2,'Check hot food (optional)','Keep the cabbage and purée hot. If you probe them, aim for 63°C or above. The beef is still resting and will read lower. Stir the gravies. If the outside of the beef feels cool, you can put it in oven A, uncovered, at about 17:34 for 5 minutes. Take it out sooner if the centre reaches 55°C.','BEEF',[edge('D21',25),edge('D30')],'earlyHold'),
  day('D33','17:30',4,'Check the gravies and blanch the sprouts','Check both gravies are steaming and keep them hot. Log the rolling boil as the sprouts go in. Once the pancetta is golden after at least 6 minutes, add the chestnuts for 2 minutes.','SPROUT',[edge('D31',6),edge('D27',15,'start')],'sproutStart',[4,5]),
  day('D30H','17:34',1,'Glaze the carrots and parsnips','Drizzle with honey for the last 10 minutes. If the outside of the beef feels cool, put it in oven A now, uncovered, for 5 minutes.','ROOT',[edge('D24R',26),edge('D28R')],null,10),
  day('D34','17:35',3,'Drain and finish the sprouts','Drain after 4–5 minutes. Toss with the pancetta, chestnuts and butter for 3–5 minutes, then keep hot.','SPROUT',[edge('D33',5,'start'),edge('D33',1)],'sproutFinish'),
  day('DPIGTURN','17:38',1,'Turn the pigs in blankets','Turn the pigs in blankets or check progress, following the packet. Keep roasting until fully cooked.','PIGS',[edge('DPIGLOAD',12)]),
  day('D36','17:39',5,'Carve the beef','If you warmed the beef in oven A, take it out now and shut the door quickly so the oven stays hot for the Yorkshires. Remove the string and carve across the grain onto a prewarmed platter. The end slices will be the most cooked. Save the juices.','BEEF',[edge('D21',25),edge('D34')],'beefHold'),
  day('DPOTOUT','17:44',1,'Check the roast potatoes','Break open a large potato. If steaming hot throughout and crisp, take the tray out. Otherwise give it longer.','POT',[edge('DREHEAT',30),edge('D28R')],'crisp'),
  day('D33R','17:45',1,'Finish the carrots and parsnips','When tender and glazed, take them out and toss with the vinegar. Keep hot.','ROOT',[edge('D24R',35),edge('D30H',10)],'roots'),
  day('D37','17:46',1,'Put the pre-baked Yorkshires in oven A','Check the temperature. Tap Mark done once the tray is in to start the packet timer.','YORK',[edge('D32',20,'start'),edge('D36'),edge('D33R'),edge('DPOTOUT')],'heat',[7,7]),
  day('D38','17:47',5,'Carve porchetta','Carve onto a prewarmed platter after the minimum rest. Add both sets of resting juices to the gravies and bring back to steaming.','PORK',[edge('D25',20),edge('D37')],'porkHold'),
  day('DPIGOUT','17:52',2,'Take out the pigs in blankets','Check they are thoroughly cooked through, steaming hot in the centre with no pink sausage meat (or probe at 70°C for 2 minutes or equivalent), and the bacon is crisp. Follow the packet and keep them hot for serving. If not ready, continue cooking.','PIGS',[edge('DPIGLOAD',25),edge('DPIGTURN')],'pigsReady'),
  day('D39','17:54',2,'Take out the Yorkshires','Remove the puddings when the packet timer rings. Check the gravies are steaming and pour into warm jugs.','YORK',[edge('D37',7),edge('D38'),edge('D33')],'packet'),
  day('D40','17:56',4,'Serve dinner','Check the food is ready and the gravies are steaming, and serve with the pigs in blankets, apple sauce and horseradish. Chill leftovers promptly within two hours.','SAUCE',[edge('D39'),edge('D34'),edge('DPIGOUT')],'service')
]

// Calendars reserve exclusive appliances across the intervening active steps.
export const bookings = [
  { id:'pork', steps:['D03', 'D04'], resources:['A'], from:'D01', to:'D25', temperatures:[['D01',200],['D04',160]], label:'Porchetta' },
  { id:'york', steps:['D37'], resources:['A'], from:'D32', to:'D39', temperatures:[['D32',200]], label:'Yorkshire puddings' },
  { id:'beef', steps:['D07', 'D08'], resources:['B'], from:'D05', to:'D21', temperatures:[['D05',200],['D08',160]], label:'Rolled rib of beef' },
  { id:'vegetables', steps:['D24R', 'DREHEAT', 'D28R', 'D30H', 'DPOTOUT'], resources:['B'], from:'D22', to:'D33R', temperatures:[['D22',190]], label:'Carrots, parsnips and roast potatoes' },
  { id:'sides', resources:['H1','H2'], from:'D26', to:'D30', label:'Cabbage and purée' },
  { id:'gravy', steps:['D33', 'D39'], resources:['H3','H4'], from:'D27', to:'D40', label:'Both gravies' },
  { id:'pigs', steps:['DPIGLOAD','DPIGTURN'], resources:['OUT'], from:'DPIGPRE', to:'DPIGOUT', temperatures:[['DPIGPRE',180]], label:'Pigs in blankets' },
  { id:'sprouts', steps:['D33'], resources:['H1','H2'], from:'D31', to:'D34', label:'Sprouts and pancetta' }
]

export const nominalMinutes = 18 * 60
export const defaultSettings = {
  date:DAYS[2], serve:'18:00', guests:8, weights:{PORK:2000,BEEF:2000}, supplier:'', porkMinutes:165, beefMinutes:100,
  porkHigh:200, porkLow:160, porkHighMin:30, beefHigh:200, beefLow:160, beefHighMin:20,
  yorkMin:7, yorkMax:7, yorkTemp:200, yorkTransition:20,
  pigMinutes:25, pigTemp:180, pigPreheat:30,
  available:{A:true,B:true,OUT:true,H1:true,H2:true,H3:true,H4:true,HOLD:true},
  capacities:{A:2.5,B:4,HOLD:0},
  potatoKitKg:1.75, confirmations:{}, quality:{}, overrides:{}, extras:[],
  alertEnabled:false, mute:false, volume:0.65, voice:'', speech:true, wake:false
}
