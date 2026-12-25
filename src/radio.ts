import type { Call } from './script.ts'
import { speak } from './voice.ts'

export class FlightRadio {
  calls: Call[] = []
  index = -1
  enabled = false
  player = new Audio()
  private token = 0
  private pending = false
  private paused = false
  private pace = document.querySelector<HTMLInputElement>('#radio-pace')!
  get pacing() {
    return this.enabled && this.pace.checked && this.active >= 0
  }
  queue: number[] = []
  active = -1
  log = document.getElementById('calls')!
  toggle = document.getElementById('sound')!
  status = document.getElementById('radio-status')!
  constructor() {
    this.player.onended = () => this.next()
    this.toggle.onclick = () => {
      this.enabled = !this.enabled
      this.pace.parentElement!.hidden = !this.enabled
      this.toggle.setAttribute('aria-pressed', String(this.enabled))
      this.toggle.querySelector('span')!.textContent = this.enabled ? 'Voice on' : 'Voice off'
      this.stop()
      if (this.enabled) this.exchange(this.index)
    }
  }
  load(calls: Call[]) {
    this.stop()
    this.calls = calls
    this.index = -1
    this.log.replaceChildren()
    this.calls.forEach(({ speaker, text, sector, minute }, i) => {
      const button = document.createElement('button')
      button.className = speaker === 'Pilot' ? 'pilot' : 'controller'
      button.title = 'Replay transmission'
      const info = document.createElement('span')
      const time = document.createElement('time')
      const seconds = Math.round(minute * 60)
      time.textContent = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
        .map((v) => String(v).padStart(2, '0'))
        .join(':')
      info.textContent = speaker + ' · ' + sector
      info.append(time)
      button.append(info, text)
      button.onclick = () => {
        this.stop()
        this.queue = [i]
        this.next()
      }
      this.log.append(button)
    })
  }
  sync(minutes: number, playing: boolean) {
    const i = this.calls.findLastIndex((c) => c.minute <= minutes)
    if (i === this.index) return
    const previous = this.index
    this.index = i
    Array.from(this.log.children).forEach((node, j) => {
      ;(node as HTMLElement).hidden = j > i
    })
    this.log.scrollTop = this.log.scrollHeight
    if (playing && this.enabled) {
      // Skip stale exchanges at high time compression. Never overlap voices.
      if (i < previous) this.stop()
      const first = this.opening(i)
      const current = this.calls[this.active]?.exchange
      this.queue = this.queue.filter((j) => j >= first || this.calls[j].exchange === current)
      for (let j = first; j <= i; j++) {
        if ((j > previous || i < previous) && j !== this.active && !this.queue.includes(j))
          this.queue.push(j)
      }
      if (this.active < 0) this.next()
    }
  }
  // The first call of the exchange that includes call i.
  private opening(i: number) {
    return this.calls.findIndex((call) => call.exchange === this.calls[i]?.exchange)
  }
  exchange(i: number) {
    if (i < 0) return
    const first = this.opening(i)
    this.queue = Array.from({ length: i - first + 1 }, (_, j) => first + j)
    this.next()
  }
  pause() {
    this.paused = true
    this.player.pause()
    if (this.active >= 0) {
      this.log.children[this.active].classList.remove('transmitting')
      this.status.textContent = 'Simulated · Paused'
    }
  }
  resume(atOrigin: boolean) {
    this.paused = false
    if (this.active >= 0 && this.player.paused) {
      if (!this.pending) this.transmit()
    } else if (atOrigin && this.enabled && this.active < 0) this.exchange(0)
  }
  stop() {
    this.player.pause()
    this.queue = []
    this.next()
  }
  next() {
    const token = ++this.token
    if (this.player.src.startsWith('blob:')) URL.revokeObjectURL(this.player.src)
    this.pending = false
    this.paused = false
    this.log.children[this.active]?.classList.remove('transmitting')
    this.active = this.queue.shift() ?? -1
    if (this.active < 0) {
      this.status.textContent = 'Simulated · Select a call to replay'
      return
    }
    this.status.textContent = 'Simulated · Tuning'
    this.pending = true
    const { speaker, words } = this.calls[this.active]
    speak(speaker === 'Pilot' ? 'pilot' : 'controller', words)
      .then((url) => {
        if (token !== this.token) {
          URL.revokeObjectURL(url)
          return
        }
        this.pending = false
        this.player.src = url
        if (!this.paused) this.transmit()
      })
      .catch(() => {
        if (token === this.token) {
          this.stop()
          this.status.textContent = 'Voice unavailable'
        }
      })
  }
  private transmit() {
    this.status.textContent =
      (this.pacing ? 'Simulated · 1× · ' : 'Simulated · Receiving · ') + this.calls[this.active].speaker
    this.log.children[this.active].classList.add('transmitting')
    const token = this.token
    this.player.play().catch((e) => {
      if (token !== this.token) return
      if (e.name === 'AbortError') return
      this.stop()
      this.status.textContent = 'Voice unavailable · Select a call to retry'
    })
  }
}
