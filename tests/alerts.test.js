import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unlockAlerts, playAlert, keepAwake } from '../src/alerts.js'

test('8d. Sound and wake controls degrade gracefully without browser capabilities', async () => {
  const originals = Object.fromEntries(['window','document','navigator'].map(key => [key,Object.getOwnPropertyDescriptor(globalThis,key)]))
  try {
    const put = (key,value) => Object.defineProperty(globalThis,key,{configurable:true,writable:true,value})
    put('window',{})
    put('document',{hidden:false})
    put('navigator',{})
    assert.equal(await unlockAlerts(),false)
    assert.doesNotThrow(() => playAlert({alertEnabled:true,mute:false,speech:true,volume:0.65},'Due'))
    let message
    await keepAwake(true,status => { message = status })
    assert.match(message,/unavailable/)
    await keepAwake(false,status => { message = status })
    assert.match(message,/off/)
    let plays = 0
    window.SpeechSynthesisUtterance = class {}
    globalThis.SpeechSynthesisUtterance = window.SpeechSynthesisUtterance
    window.speechSynthesis = { getVoices:() => [],cancel(){},speak(){ plays++ } }
    playAlert({alertEnabled:true,mute:true,speech:true,volume:0.65},'Due')
    assert.equal(plays,0)
    document.hidden = true
    playAlert({alertEnabled:true,mute:false,speech:true,volume:0.65},'Due')
    assert.equal(plays,0)
    document.hidden = false
    playAlert({alertEnabled:true,mute:false,speech:true,volume:0.65},'Due')
    assert.equal(plays,1)
  } finally {
    delete globalThis.SpeechSynthesisUtterance
    for (const [key,descriptor] of Object.entries(originals)) {
      if (descriptor) Object.defineProperty(globalThis,key,descriptor)
      else delete globalThis[key]
    }
  }
})

test('Test alert previews sound before opt-in and keeps scheduled audio off', async () => {
  const { testAlert, playAlert } = await import('../src/alerts.js?preview')
  const { defaultSettings } = await import('../data/schedule.js')
  const settings = Object.freeze({ ...defaultSettings })
  const notes = []
  const speech = []
  const node = { connect:next => next }
  globalThis.document = {hidden:false}
  globalThis.window = {
    AudioContext:class {
      state = 'suspended'
      currentTime = 0
      async resume() { this.state = 'running' }
      createOscillator() {
        return { ...node,frequency:{},start() { notes.push(this.frequency.value) },stop() {} }
      }
      createGain() {
        return { ...node,gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}} }
      }
    },
    speechSynthesis:{getVoices:()=>[],cancel(){},speak(item){ speech.push(item.text) }}
  }
  window.SpeechSynthesisUtterance = globalThis.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text }
  }
  try {
    assert.equal(settings.alertEnabled,false)
    assert.match(await testAlert(settings),/Enable alerts/)
    assert.deepEqual(notes,[523.25,659.25,783.99])
    assert.deepEqual(speech,['Kitchen alert test.'])
    playAlert(settings,'Automatic alert')
    assert.match(await testAlert({...settings,mute:true}),/muted/)
    assert.match(await testAlert({...settings,volume:0}),/zero/)
    assert.equal(notes.length,3)
    assert.equal(speech.length,1)
    await testAlert({...settings,speech:false,alertEnabled:true})
    assert.equal(notes.length,6)
    assert.equal(speech.length,1)
  } finally {
    delete globalThis.window
    delete globalThis.document
    delete globalThis.SpeechSynthesisUtterance
  }
})

test('Test alert explains when browser audio is unavailable', async () => {
  const { testAlert } = await import('../src/alerts.js?unavailable')
  globalThis.document = {hidden:false}
  globalThis.window = {AudioContext:class { async resume() { throw Error('Blocked') } }}
  try {
    assert.match(await testAlert({volume:0.65,speech:false}),/Couldn’t play/)
  } finally {
    delete globalThis.window
    delete globalThis.document
  }
})
