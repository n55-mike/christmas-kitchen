import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { cookingRecipes } from '../data/recipes.js'
import { runInNewContext } from 'node:vm'

test('8c. Service-worker install, cold offline navigation and assets, safe cache upgrade', async () => {
  const dir = new URL('../',import.meta.url)
  const origin = 'https://example.test'
  const scope = origin + '/kitchen/'
  const listeners = new Map()
  const committed = new Map([['christmas-kitchen-public-old',new Map()],['unrelated',new Map()]])
  let claimed = false
  let offline = false
  const absolute = item => typeof item === 'string' ? new URL(item,scope).href : item.url
  const getAsset = async url => {
    if (offline) throw Error('Network disabled')
    const resource = new URL(url).pathname.replace('/kitchen/','') || 'index.html'
    return await readFile(new URL(resource,dir))
  }
  const caches = {
    async open(name) {
      const storage = committed.get(name) ?? new Map()
      committed.set(name,storage)
      return {
        async addAll(files) {
          assert.ok(files.every(file => file.cache === 'reload'),'refresh every asset on upgrade')
          const downloads = await Promise.all(files.map(async file => [absolute(file),await getAsset(absolute(file))]))
          downloads.forEach(([key,value]) => storage.set(key,value))
        },
        async match(item,options = {}) {
          const key = absolute(item)
          return storage.get(options.ignoreSearch ? key.split('?')[0] : key)
        }
      }
    },
    async keys() { return [...committed.keys()] },
    async delete(name) { return committed.delete(name) }
  }
  const self = {
    registration:{scope},location:{origin},clients:{claim:async () => { claimed = true }},
    addEventListener:(name,callback) => listeners.set(name,callback)
  }
  runInNewContext(await readFile(new URL('sw.js',dir),'utf8'),{ self,caches,URL,Request,fetch:request => getAsset(absolute(request)) })
  let deferred
  const lifecycle = { waitUntil:promise => { deferred = promise } }
  listeners.get('install')(lifecycle)
  await deferred
  assert.ok(committed.has('christmas-kitchen-public-old'),'install must leave active cache alone')
  assert.equal(claimed,false)
  listeners.get('activate')(lifecycle)
  await deferred
  assert.equal(claimed,true)
  assert.equal(committed.has('christmas-kitchen-public-old'),false)
  assert.equal(committed.has('unrelated'),true)
  offline = true
  function request(path,mode = 'same-origin') {
    let response
    listeners.get('fetch')({ request:{url:new URL(path,scope).href,mode,method:'GET'},respondWith:promise => { response = promise } })
    return response
  }
  const html = await request('./','navigate')
  assert.match(html.toString(),/Christmas Kitchen/)
  for (const file of [
    'src/app.js','src/alerts.js','src/clock.js','src/kitchen.js','src/planner.js','src/state.js','src/view.js',
    'data/baseline.js','data/schedule.js','data/recipes.js','style.css','manifest.webmanifest',
    'icons/evergreen.svg','icons/apple.png','icons/icon-192.png','icons/icon-512.png','icons/maskable.png',
    ...cookingRecipes.map(recipe => 'images/recipes/' + recipe.id + '.jpg')
  ]) assert.ok((await request('./' + file)).length > 0,file)
  assert.equal(request('https://unrelated.test/'),undefined)
})
