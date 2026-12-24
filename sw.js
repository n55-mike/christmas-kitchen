const CACHE = 'christmas-kitchen-public-v1.5.10'
const shell = [
  './','./index.html','./style.css','./manifest.webmanifest',
  './icons/icon-192.png','./icons/icon-512.png','./icons/maskable.png','./icons/apple.png','./icons/evergreen.svg',
  './images/recipes/PORK.jpg','./images/recipes/BEEF.jpg','./images/recipes/POT.jpg',
  './images/recipes/ROOT.jpg','./images/recipes/SPROUT.jpg','./images/recipes/CABBAGE.jpg',
  './images/recipes/PUREE.jpg','./images/recipes/BGRAVY.jpg','./images/recipes/PGRAVY.jpg',
  './data/baseline.js','./data/recipes.js','./data/schedule.js',
  './src/app.js','./src/alerts.js','./src/clock.js','./src/kitchen.js','./src/planner.js','./src/state.js','./src/view.js'
]
self.addEventListener('install',event => {
  // Do not mix old HTTP-cached modules with a newer offline build.
  const requests = shell.map(path => new Request(new URL(path,self.registration.scope), { cache:'reload' }))
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(requests)))
})
self.addEventListener('activate',event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('christmas-kitchen-public-') && name !== CACHE) await caches.delete(name)
    }
    await self.clients.claim()
  })())
})
self.addEventListener('fetch',event => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    if (request.mode === 'navigate') return await cache.match('./index.html') ?? fetch(request)
    return await cache.match(request,{ ignoreSearch:true }) ?? fetch(request)
  })())
})
