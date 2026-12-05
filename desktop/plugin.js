// QQ 音乐 · Hermes Desktop 状态栏播放器
// 结构参照 netease-cloud 插件：createPlayer(ctx) 管状态，状态栏注册进 STATUSBAR_AREAS.right
import {
  atom, Button, SearchField, Popover, PopoverContent, PopoverTrigger,
  STATUSBAR_AREAS, useValue, icons
} from '@hermes/plugin-sdk'
import { useEffect, useRef, useState } from 'react'
import { jsx, jsxs } from 'react/jsx-runtime'

const ID = 'qq-music'

const CSS = `
.qqm-bar { display: inline-flex; align-items: center; gap: 6px; max-width: 320px; }
.qqm-name { max-width: 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.qqm-panel { width: 520px; max-height: 620px; display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; }
.qqm-nowbar { display: flex; align-items: center; gap: 9px; }
.qqm-nowcover { width: 36px; height: 36px; border-radius: 6px; object-fit: cover; flex: none; background: rgba(128,128,128,0.15); }
.qqm-nowmeta { flex: 1; min-width: 0; }
.qqm-nowtitle { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.3; }
.qqm-divider { height: 1px; background: var(--ui-stroke-tertiary, rgba(128,128,128,0.14)); margin: 1px 0; }
.qqm-searchrow { display: flex; align-items: center; gap: 6px; }
.qqm-searchbox { flex: 1; min-width: 0; }
.qqm-types { display: flex; gap: 2px; flex: none; }
.qqm-tabs { display: flex; gap: 3px; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
.qqm-tabs::-webkit-scrollbar { display: none; }
.qqm-list { overflow-y: auto; max-height: 440px; display: flex; flex-direction: column; gap: 2px; }
.qqm-row { display: flex; align-items: center; gap: 8px; padding: 4px 6px; border-radius: 6px; cursor: pointer; }
.qqm-row:hover { background: var(--ui-hover, rgba(128,128,128,0.12)); }
.qqm-row-active { background: rgba(128,128,128,0.18); }
.qqm-cover { width: 28px; height: 28px; border-radius: 4px; object-fit: cover; flex: none; background: rgba(128,128,128,0.15); }
.qqm-meta { min-width: 0; flex: 1; }
.qqm-title { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.qqm-sub { font-size: 11px; color: var(--ui-text-quaternary, #888); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.qqm-tabs button { padding-left: 5px !important; padding-right: 5px !important; font-size: 11px; white-space: nowrap; }
.qqm-empty { font-size: 12px; color: var(--ui-text-quaternary, #888); padding: 16px 8px; text-align: center; }
.qqm-lyric { max-height: 220px; overflow-y: auto; font-size: 12px; line-height: 1.9; text-align: center; color: var(--ui-text-quaternary, #888); }
.qqm-lyric-on { color: var(--ui-text, #ddd); font-weight: 600; }
.qqm-progress { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--ui-text-quaternary, #888); }
.qqm-progress input[type="range"] {
  flex: 1; -webkit-appearance: none; appearance: none;
  height: 2px; border-radius: 2px; outline: none; cursor: pointer;
  background: var(--ui-stroke-secondary, rgba(128,128,128,0.35));
}
.qqm-progress input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none; appearance: none;
  width: 7px; height: 7px; border-radius: 50%;
  background: var(--ui-accent, #7c8fff); border: none;
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--ui-accent, #7c8fff) 16%, transparent);
  transition: transform .12s ease;
}
.qqm-progress input[type="range"]:hover::-webkit-slider-thumb { transform: scale(1.15); }
.qqm-wave { display: block; flex: none; opacity: .95; }
.qqm-volume { display: flex; align-items: center; gap: 6px; padding-top: 6px; border-top: 1px solid var(--ui-stroke-tertiary, rgba(128,128,128,0.15)); margin-top: 4px; }
.qqm-volume input[type="range"] {
  flex: 1; -webkit-appearance: none; appearance: none; height: 2px; border-radius: 2px;
  outline: none; cursor: pointer; background: var(--ui-stroke-secondary, rgba(128,128,128,0.35));
}
.qqm-volume input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none; appearance: none; width: 7px; height: 7px; border-radius: 50%;
  background: var(--ui-accent, #7c8fff); border: none;
}
.qqm-volume span { min-width: 30px; text-align: right; }
.qqm-qr { width: 220px; height: 220px; align-self: center; border-radius: 8px; background: #fff; }
.qqm-hint { font-size: 12px; color: var(--ui-text-quaternary, #888); text-align: center; }
`

// ------------------------------------------------------------------ 工具 --
function parseLrc(text) {
  if (!text) return []
  const out = []
  for (const line of String(text).split(/\r?\n/)) {
    const m = line.match(/^\[(\d+):(\d+(?:\.\d+)?)\](.*)$/)
    if (!m) continue
    const t = parseInt(m[1], 10) * 60 + parseFloat(m[2])
    const s = m[3].trim()
    if (s) out.push({ t, text: s })
  }
  return out.sort((a, b) => a.t - b.t)
}

function fmt(sec) {
  if (!sec || !isFinite(sec)) return '0:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec % 60)
  return `${m}:${String(s).padStart(2, '0')}`
}

// ---------------------------------------------------------------- 图标 --
// SDK 的 icons 只提供 Play/Pause，其余自绘 SVG（stroke=currentColor，跟随主题）
// 注意：不能用 emoji——Windows 会渲染成彩色方块，不认主题色
const svgIcon = (children) => function QmIcon(props) {
  return jsx('svg', {
    viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2,
    strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, ...props, children,
  })
}
const CUSTOM_ICONS = {
  SkipBack: svgIcon([jsx('path', { d: 'M5 5v14', key: 'a' }), jsx('path', { d: 'M20 6v12a.8.8 0 0 1-1.25.66l-8.5-6a.8.8 0 0 1 0-1.32l8.5-6A.8.8 0 0 1 20 6z', key: 'b' })]),
  SkipForward: svgIcon([jsx('path', { d: 'M19 5v14', key: 'a' }), jsx('path', { d: 'M4 6v12a.8.8 0 0 0 1.25.66l8.5-6a.8.8 0 0 0 0-1.32l-8.5-6A.8.8 0 0 0 4 6z', key: 'b' })]),
  Repeat: svgIcon([
    jsx('path', { d: 'M4 9V8a3 3 0 0 1 3-3h10', key: 'a' }),
    jsx('path', { d: 'M14 2l3 3-3 3', key: 'b' }),
    jsx('path', { d: 'M20 15v1a3 3 0 0 1-3 3H7', key: 'c' }),
    jsx('path', { d: 'M10 22l-3-3 3-3', key: 'd' })]),
  Repeat1: svgIcon([
    jsx('path', { d: 'M4 9V8a3 3 0 0 1 3-3h10', key: 'a' }),
    jsx('path', { d: 'M14 2l3 3-3 3', key: 'b' }),
    jsx('path', { d: 'M20 15v1a3 3 0 0 1-3 3H7', key: 'c' }),
    jsx('path', { d: 'M10 22l-3-3 3-3', key: 'd' }),
    jsx('path', { d: 'M11 10.5L12.5 9.5V15', key: 'e' })]),
  Shuffle: svgIcon([
    jsx('path', { d: 'M17 4l4 3-4 3', key: 'a' }),
    jsx('path', { d: 'M3 7h3.4c1.4 0 2.3.6 3.2 1.8l6 8.4c.9 1.2 1.8 1.8 3.2 1.8H21', key: 'b' }),
    jsx('path', { d: 'M17 14l4 3-4 3', key: 'c' }),
    jsx('path', { d: 'M3 17h3.4c1.1 0 1.9-.4 2.6-1.2', key: 'd' }),
    jsx('path', { d: 'M14.2 8.7l.4-.5c.9-1.2 1.7-1.2 3-1.2H21', key: 'e' })]),
  ArrowRight: svgIcon([jsx('path', { d: 'M5 12h14', key: 'a' }), jsx('path', { d: 'M13 6l6 6-6 6', key: 'b' })]),
  Add: svgIcon([jsx('path', { d: 'M12 5v14', key: 'a' }), jsx('path', { d: 'M5 12h14', key: 'b' })]),
  Heart: svgIcon([jsx('path', { d: 'M19.5 12.572l-7.5 7.428l-7.5 -7.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.5 6.572', key: 'a' })]),
  HeartFilled: svgIcon([jsx('path', { d: 'M19.5 12.572l-7.5 7.428l-7.5 -7.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.5 6.572', fill: 'currentColor', key: 'a' })]),
  Trash: svgIcon([jsx('path', { d: 'M4 7h16', key: 'a' }), jsx('path', { d: 'M10 11v6', key: 'b' }),
    jsx('path', { d: 'M14 11v6', key: 'c' }), jsx('path', { d: 'M6 7l1 13h10l1-13', key: 'd' })]),
  Volume2: svgIcon([
    jsx('path', { d: 'M11 5L6 9H3v6h3l5 4V5z', key: 'a' }),
    jsx('path', { d: 'M15.5 8.5a5 5 0 0 1 0 7', key: 'b' }),
    jsx('path', { d: 'M18.5 5.5a9 9 0 0 1 0 13', key: 'c' })]),
  VolumeX: svgIcon([
    jsx('path', { d: 'M11 5L6 9H3v6h3l5 4V5z', key: 'a' }),
    jsx('path', { d: 'M16 9l5 6', key: 'b' }),
    jsx('path', { d: 'M21 9l-5 6', key: 'c' })]),
  Queue: svgIcon([jsx('path', { d: 'M4 6h11', key: 'a' }), jsx('path', { d: 'M4 12h11', key: 'b' }),
    jsx('path', { d: 'M4 18h7', key: 'c' }), jsx('path', { d: 'M18 9v10', key: 'd' }),
    jsx('path', { d: 'M14 15l4 4 4-4', key: 'e' })]),
}
function Icon({ name, size = 14 }) {
  const C = (icons && icons[name]) || CUSTOM_ICONS[name]
  if (!C) return jsx('span', { style: { fontSize: 12, opacity: 0.6 }, children: '·' })
  return jsx(C, { size })
}

// ---------------------------------------------------------------- 波形 --
// 用 canvas 画实时频谱（数据来自 AnalyserNode）；暂停时缓慢衰减成细线
function Wave({ player, width = 52, height = 10, bars = 13, thickness = 0.34, alpha = 0.62, cap = 0.72 }) {
  const ref = useRef(null)
  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.max(1, Math.round(width * dpr))
    canvas.height = Math.max(1, Math.round(height * dpr))
    const g = canvas.getContext('2d')
    if (!g) return
    g.scale(dpr, dpr)
    let raf = 0
    const draw = () => {
      raf = requestAnimationFrame(draw)
      const data = player.readSpectrum ? player.readSpectrum() : null
      g.clearRect(0, 0, width, height)
      const cs = getComputedStyle(canvas)
      const color = (cs.getPropertyValue('--ui-accent') || '').trim() || '#7c8fff'
      g.fillStyle = color
      g.globalAlpha = alpha
      const bw = width / bars
      const playing = player.status.get() === 'playing'
      for (let i = 0; i < bars; i++) {
        let v = 0
        if (data) {
          const idx = Math.min(data.length - 1, Math.floor((i / bars) * data.length * 0.75))
          v = data[idx] / 255
        } else if (playing) {
          v = 0.12 + 0.08 * Math.sin(Date.now() / 240 + i * 0.8)
        }
        const h = Math.max(1.2, Math.min(cap, v) * height)
        const w = Math.max(1, bw * thickness)
        const x = i * bw + (bw - w) / 2
        g.beginPath()
        // 完全圆头，视觉上更细更讲究
        if (g.roundRect) { g.roundRect(x, height - h, w, h, w / 2); g.fill() }
        else { g.fillRect(x, height - h, w, h) }
      }
    }
    draw()
    return () => cancelAnimationFrame(raf)
  }, [])
  return jsx('canvas', {
    ref, className: 'qqm-wave',
    style: { width: `${width}px`, height: `${height}px` }
  })
}

// ------------------------------------------------------------- player 状态 --
function createPlayer(ctx) {
  // 恢复上次的播放队列（退出 Hermes 重开后还在）
  function loadSavedQueue() {
    try {
      const saved = ctx.storage.get('queue', null)
      if (saved && Array.isArray(saved.list) && saved.list.length) {
        const idx = Math.min(Math.max(0, Number(saved.index) || 0), saved.list.length - 1)
        return { list: saved.list, index: idx }
      }
    } catch (e) { console.warn('[qqm] 恢复队列失败', e) }
    return { list: [], index: -1 }
  }
  const queue = atom(loadSavedQueue())
  const status = atom('idle')          // idle | loading | playing | paused | error
  const pos = atom(0)
  const dur = atom(0)
  const lyric = atom({ mid: null, lines: [] })
  const open = atom(false)
  const account = atom(null)
  const quality = atom(ctx.storage.get('quality', 'master'))
  const mode = atom(ctx.storage.get('mode', 'loop'))   // order | loop | one | shuffle
  const volume = atom(Number(ctx.storage.get('volume', 85)) || 85)   // 0-100
  const liked = atom(new Set())                                     // 已收藏的 song id
  const muted = atom(ctx.storage.get('muted', false) === true)
  const error = atom('')

  let audio = null
  let generation = 0
  // ---- 频谱（QQ CDN 允许 CORS，可以安全接 Web Audio）----
  let audioCtx = null
  let analyser = null
  let visualSource = null
  let bins = null
  let visualBroken = false

  function applyVolume() {
    if (audio) audio.volume = muted.get() ? 0 : Math.max(0, Math.min(100, volume.get())) / 100
  }

  function setVolume(v) {
    const n = Math.max(0, Math.min(100, Math.round(Number(v) || 0)))
    volume.set(n)
    ctx.storage.set('volume', n)
    if (n > 0 && muted.get()) { muted.set(false); ctx.storage.set('muted', false) }
    applyVolume()
  }

  function toggleMute() {
    const m = !muted.get()
    muted.set(m)
    ctx.storage.set('muted', m)
    applyVolume()
  }

  function ensureVisualiser() {
    if (!audio || visualBroken || audioCtx) return
    try {
      const AC = window.AudioContext || window.webkitAudioContext
      if (!AC) { visualBroken = true; return }
      audioCtx = new AC()
      visualSource = audioCtx.createMediaElementSource(audio)
      analyser = audioCtx.createAnalyser()
      analyser.fftSize = 64            // 32 bins，够画 14~20 根柱
      analyser.smoothingTimeConstant = 0.55
      visualSource.connect(analyser)
      analyser.connect(audioCtx.destination)
      bins = new Uint8Array(analyser.frequencyBinCount)
    } catch (e) {
      visualBroken = true
      console.warn('[qqm] visualiser failed:', e)
    }
  }

  function readSpectrum() {
    if (!analyser || !audio || audio.paused) return null
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {})
    analyser.getByteFrequencyData(bins)
    return bins
  }

  async function rest(path, opts) {
    const o = opts || {}
    // 1) 优先走 gateway 的插件路由（重启 gateway 后生效）
    try {
      const r = await ctx.rest(path, o)
      if (r && typeof r === 'object') {
        // 兼容通道把响应又包了一层的情况：{ok:true, data:{ok:false, error}} → 解出内层
        if (r.ok === true && r.data && typeof r.data === 'object' && r.data.ok === false) {
          return r.data
        }
        if (r.ok === true || r.ok === false) return r
      }
    } catch (e) { /* 路由未挂载时回退 */ }
    // 2) 回退：本地独立服务（server.py，8899）
    try {
      const res = await fetch('http://127.0.0.1:8899/api/plugins/qq-music' + path, {
        method: o.method || 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: o.body ? JSON.stringify(o.body) : undefined,
      })
      const j = await res.json()
      return (j && typeof j === 'object') ? j : { ok: false, error: 'bad response' }
    } catch (e) {
      return { ok: false, error: '后端不可用：' + String(e && e.message ? e.message : e) }
    }
  }

  function ensureAudio() {
    if (audio) return audio
    const el = new Audio()
    el.crossOrigin = 'anonymous'   // QQ CDN 有 CORS，接了分析器才有波形
    el.preload = 'auto'
    el.volume = muted.get() ? 0 : volume.get() / 100
    el.addEventListener('timeupdate', () => pos.set(el.currentTime || 0))
    el.addEventListener('loadedmetadata', () => dur.set(el.duration || 0))
    el.addEventListener('play', () => status.set('playing'))
    el.addEventListener('pause', () => { if (status.get() === 'playing') status.set('paused') })
    el.addEventListener('ended', () => next(true))
    el.addEventListener('error', () => {
      status.set('error')
      error.set('播放失败（可能版权受限或链接过期）')
    })
    audio = el
    return el
  }

  function currentRow() {
    const { list, index } = queue.get()
    return list[index] || null
  }

  async function loadTrack() {
    const row = currentRow()
    if (!row) return
    const token = ++generation
    status.set('loading')
    error.set('')
    pos.set(0)
    dur.set(0)
    lyric.set({ mid: row.mid, lines: [] })

    // 歌词（异步，不阻塞播放）
    void (async () => {
      const lr = await rest(`/lyric?mid=${encodeURIComponent(row.mid)}`)
      if (token === generation && lr.ok && lr.data) {
        lyric.set({ mid: row.mid, lines: parseLrc(lr.data.lyric) })
      }
    })()

    const r = await rest(`/url?mid=${encodeURIComponent(row.mid)}&quality=${quality.get()}`)
    if (token !== generation) return
    const d = r.data || {}
    if (!r.ok || !d.url) {
      const code = d.code
      status.set('error')
      error.set(code === 104003 ? '需要会员或未登录（VIP 歌曲）' : `无法播放（代码 ${code ?? '?'}）`)
      return
    }
    const el = ensureAudio()
    ensureVisualiser()
    el.src = d.url
    try {
      await el.play()
    } catch (e) {
      status.set('paused')
    }
  }

  function playFrom(list, index) {
    queue.set({ list, index })
    persistQueue()
    const row = list[index]
    if (row && row.mid) {
      void rest('/recent/add', { method: 'POST', body: {
        mid: row.mid, name: row.name, singer: row.singer,
        album: row.album, interval: row.interval, cover: row.cover,
      } })
    }
    void loadTrack()
  }

  function next(auto = false) {
    const { list, index } = queue.get()
    if (!list.length) return
    const m = mode.get()
    // 单曲循环：自动播完时重播本曲
    if (m === 'one' && auto) {
      if (audio) { audio.currentTime = 0; void audio.play().catch(() => {}) }
      return
    }
    // 随机
    if (m === 'shuffle' && list.length > 1) {
      let i = index
      let guard = 0
      while (i === index && guard++ < 20) i = Math.floor(Math.random() * list.length)
      playFrom(list, i)
      return
    }
    const nxt = index + 1
    if (nxt >= list.length) {
      // 列表循环：回到第一首；顺序播放：停
      if (m === 'loop') { playFrom(list, 0); return }
      if (auto) { status.set('idle'); return }
      playFrom(list, 0)
      return
    }
    playFrom(list, nxt)
  }

  function cycleMode() {
    const order = ['order', 'loop', 'one', 'shuffle']
    const cur = mode.get()
    const nxt = order[(order.indexOf(cur) + 1) % order.length]
    mode.set(nxt)
    ctx.storage.set('mode', nxt)
    return nxt
  }

  function persistQueue() {
    const q = queue.get()
    try {
      const slim = q.list.slice(0, 300).map(x => ({
        id: x.id, mid: x.mid, name: x.name, singer: x.singer,
        album: x.album, interval: x.interval, cover: x.cover, type: x.type || 1,
      }))
      ctx.storage.set('queue', { list: slim, index: q.index })
    } catch (e) { console.warn('[qqm] 保存队列失败', e) }
  }

  async function refreshLiked() {
    const r = await rest('/fav?num=3000')
    if (r.ok && r.data && Array.isArray(r.data.songs)) {
      liked.set(new Set(r.data.songs.map(x => x.id).filter(x => x != null)))
    }
  }

  async function toggleLike(song) {
    if (!song || song.id == null) {
      console.warn('[qqm] 无法收藏：这首歌没有 id（可能是旧的最近播放记录）', song)
      return { ok: false, error: '缺少歌曲 ID' }
    }
    const has = liked.get().has(song.id)
    const r = await rest(has ? '/unlike' : '/like', {
      method: 'POST', body: { id: song.id, type: song.type || 1 },
    })
    if (r.ok) {
      const next = new Set(liked.get())
      if (has) next.delete(song.id); else next.add(song.id)
      liked.set(next)
    } else {
      console.warn('[qqm] 收藏操作失败:', r.error, song)
    }
    return r
  }

  function removeAt(i) {
    const { list, index } = queue.get()
    if (i < 0 || i >= list.length) return
    const next = list.slice()
    next.splice(i, 1)
    let ni = index
    if (i < index) ni = index - 1
    else if (i === index) ni = Math.min(index, next.length - 1)
    if (!next.length) { clearQueue(); return }
    queue.set({ list: next, index: Math.max(0, ni) })
    persistQueue()
  }

  function clearQueue() {
    if (audio) { try { audio.pause() } catch (e) {} audio.removeAttribute('src') }
    queue.set({ list: [], index: -1 })
    persistQueue()
    status.set('idle')
    pos.set(0)
    dur.set(0)
  }

  function playNext(song) {
    const { list, index } = queue.get()
    if (!song || !song.mid) return
    const newList = list.slice()
    // 已在队列里就不重复插
    const at = newList.findIndex(x => x.mid === song.mid)
    if (at >= 0) newList.splice(at, 1)
    const pos = Math.max(0, index + 1)
    newList.splice(pos, 0, song)
    const newIndex = song.mid === (list[index] || {}).mid ? index : index
    queue.set({ list: newList, index: newIndex })
    persistQueue()
  }

  function prev() {
    const { list, index } = queue.get()
    if (!list.length) return
    playFrom(list, Math.max(0, index - 1))
  }

  function toggle() {
    const el = ensureAudio()
    if (status.get() === 'playing') { el.pause(); return }
    if (!el.src) { void loadTrack(); return }
    void el.play().catch(() => status.set('paused'))
  }

  function seek(sec) {
    if (audio) { audio.currentTime = sec; pos.set(sec) }
  }

  async function refreshAccount() {
    const r = await rest('/account')
    if (r.ok) account.set(r.data || { logged_in: false })
  }

  function setQuality(q) {
    quality.set(q)
    ctx.storage.set('quality', q)
  }

  // reload/禁用时彻底停掉本实例的音频与音频图，否则旧实例会在后台继续播
  function dispose() {
    try {
      if (audio) {
        audio.pause()
        audio.removeAttribute('src')
        audio.load()
        audio = null
      }
    } catch (e) { /* ignore */ }
    try {
      if (audioCtx && audioCtx.state !== 'closed') audioCtx.close()
    } catch (e) { /* ignore */ }
    audioCtx = null
    analyser = null
    visualSource = null
    bins = null
  }

  // 有恢复的队列 → 停在暂停态，点播放即可继续
  ;(() => {
    const q = queue.get()
    if (q.list.length && q.index >= 0) {
      status.set('paused')
      dur.set(Number(q.list[q.index] && q.list[q.index].interval) || 0)
    }
  })()

  return {
    queue, status, pos, dur, lyric, open, account, quality, mode, error,
    rest, playFrom, next, prev, toggle, seek, currentRow, refreshAccount, setQuality, cycleMode, readSpectrum, playNext, volume, muted, setVolume, toggleMute,
    liked, toggleLike, removeAt, clearQueue, refreshLiked, dispose,
  }
}

// ---------------------------------------------------------------- 状态栏 --
function QmBar({ player }) {
  const queue = useValue(player.queue)
  const status = useValue(player.status)
  const open = useValue(player.open)
  const mode = useValue(player.mode)
  const muted = useValue(player.muted)
  const MODE_ICON = { order: 'ArrowRight', loop: 'Repeat', one: 'Repeat1', shuffle: 'Shuffle' }
  const MODE_TIP = { order: '顺序播放', loop: '列表循环', one: '单曲循环', shuffle: '随机播放' }
  const row = queue.list[queue.index]
  const playing = status === 'playing'
  const label = row ? `${row.name}${row.singer ? ' — ' + row.singer : ''}` : 'QQ 音乐'

  return jsxs('div', {
    className: 'qqm-bar', children: [
      jsx(Wave, { player, width: 48, height: 10, bars: 13 }),
      jsxs(Popover, {
        open, onOpenChange: (v) => player.open.set(v), children: [
          jsx(PopoverTrigger, {
            asChild: true, children: jsx(Button, {
              variant: 'ghost', size: 'micro', 'aria-label': `QQ音乐: ${label}`,
              children: jsx('span', { className: 'qqm-name', children: label })
            })
          }),
          jsx(PopoverContent, {
            side: 'top', align: 'end', className: 'qqm-panel',
            children: jsx(Panel, { player })
          })
        ]
      }),
      jsx(Button, { variant: 'ghost', size: 'micro', onClick: () => player.prev(), 'aria-label': '上一首', children: jsx(Icon, { name: 'SkipBack' }) }),
      jsx(Button, {
        variant: 'ghost', size: 'micro', onClick: () => player.toggle(), 'aria-label': playing ? '暂停' : '播放',
        children: status === 'loading' ? jsx('span', { style: { fontSize: 11 }, children: '···' }) : jsx(Icon, { name: playing ? 'Pause' : 'Play' })
      }),
      jsx(Button, { variant: 'ghost', size: 'micro', onClick: () => player.next(), 'aria-label': '下一首', children: jsx(Icon, { name: 'SkipForward' }) }),
      jsx(Button, { variant: 'ghost', size: 'micro', title: MODE_TIP[mode] || '', 'aria-label': MODE_TIP[mode] || '播放模式', onClick: () => player.cycleMode(), children: jsx(Icon, { name: MODE_ICON[mode] }) }),
      jsx(Button, { variant: 'ghost', size: 'micro', title: muted ? '取消静音' : '静音', 'aria-label': muted ? '取消静音' : '静音', onClick: () => player.toggleMute(), children: jsx(Icon, { name: muted ? 'VolumeX' : 'Volume2' }) })
    ]
  })
}

// ---------------------------------------------------------------- 面板 --
function Panel({ player }) {
  const queue = useValue(player.queue)
  const status = useValue(player.status)
  const pos = useValue(player.pos)
  const dur = useValue(player.dur)
  const row = queue.list[queue.index]
  const [tab, setTab] = useState(() => (queue.list[queue.index] ? 'now' : 'search'))
  const tabs = [
    ['now', '正在播放'], ['queue', '播放列表'], ['search', '搜索'], ['rec', '推荐'],
    ['fav', '收藏'], ['recent', '最近'], ['playlists', '歌单'], ['account', '账号'],
  ]
  return jsxs('div', { children: [
    jsxs('div', { className: 'qqm-nowbar', children: [
      row && row.cover ? jsx('img', { className: 'qqm-nowcover', src: row.cover })
        : jsx('div', { className: 'qqm-nowcover' }),
      jsxs('div', { className: 'qqm-nowmeta', children: [
        jsx('div', { className: 'qqm-nowtitle', children: row ? row.name : '未在播放' }),
        jsx('div', { className: 'qqm-sub', children: row ? (row.singer || '') : '选一首歌开始' }),
      ] }),
      jsx(Wave, { player, width: 44, height: 13, bars: 10 })
    ] }),
    row ? jsxs('div', { className: 'qqm-progress', children: [
      jsx('span', { children: fmt(pos) }),
      jsx('input', {
        type: 'range', min: 0, max: dur || 0, step: 0.5, value: pos,
        onChange: (e) => player.seek(Number(e.target.value))
      }),
      jsx('span', { children: fmt(dur) })
    ] }) : null,
    jsx('div', { className: 'qqm-divider' }),
    jsxs('div', { className: 'qqm-tabs', children: tabs.map(([k, label]) =>
      jsx(Button, {
        variant: tab === k ? 'secondary' : 'ghost', size: 'micro',
        onClick: () => setTab(k), children: label
      }, k)
    ) }),
    tab === 'now' ? jsx(NowTab, { player })
      : tab === 'queue' ? jsx(QueueTab, { player })
      : tab === 'search' ? jsx(SearchTab, { player })
      : tab === 'rec' ? jsx(RecTab, { player })
      : tab === 'fav' ? jsx(FavTab, { player })
      : tab === 'recent' ? jsx(RecentTab, { player })
      : tab === 'playlists' ? jsx(PlaylistsTab, { player })
      : jsx(AccountTab, { player }),
    jsx('div', { className: 'qqm-divider' }),
    jsx(VolumeBar, { player })
  ] })
}

// ---------------------------------------------------------------- 音量 --
function VolumeBar({ player }) {
  const volume = useValue(player.volume)
  const muted = useValue(player.muted)
  return jsxs('div', { className: 'qqm-volume', children: [
    jsx(Button, {
      variant: 'ghost', size: 'micro',
      title: muted ? '取消静音' : '静音', 'aria-label': muted ? '取消静音' : '静音',
      onClick: () => player.toggleMute(),
      children: jsx(Icon, { name: muted || volume === 0 ? 'VolumeX' : 'Volume2' })
    }),
    jsx('input', {
      type: 'range', min: 0, max: 100, step: 1, value: muted ? 0 : volume,
      'aria-label': '音量',
      onChange: (e) => player.setVolume(e.target.value)
    }),
    jsx('span', { className: 'qqm-sub', children: muted ? '静音' : `${volume}%` })
  ] })
}

// -------------------------------------------------------------- 行渲染 --
function SongRow({ song, active, onClick, onNext, player, removable, onRemove }) {
  const likedSet = player ? useValue(player.liked) : null
  const isLiked = !!(likedSet && song.id != null && likedSet.has(song.id))
  return jsxs('div', {
    className: 'qqm-row' + (active ? ' qqm-row-active' : ''), onClick, children: [
      song.cover ? jsx('img', { className: 'qqm-cover', src: song.cover, loading: 'lazy' })
        : jsx('div', { className: 'qqm-cover' }),
      jsxs('div', { className: 'qqm-meta', children: [
        jsx('div', { className: 'qqm-title', children: song.name || song.title || '未知' }),
        jsx('div', { className: 'qqm-sub', children: [song.singer, song.album].filter(Boolean).join(' · ') || '—' })
      ] }),
      jsx('div', { className: 'qqm-sub', children: song.interval ? fmt(song.interval) : '' }),
      player ? jsx(Button, {
        variant: 'ghost', size: 'micro',
        title: isLiked ? '取消收藏' : '收藏', 'aria-label': isLiked ? '取消收藏' : '收藏',
        onClick: (e) => { e.stopPropagation(); void player.toggleLike(song) },
        children: jsx(Icon, { name: isLiked ? 'HeartFilled' : 'Heart' })
      }) : null,
      onNext ? jsx(Button, {
        variant: 'ghost', size: 'micro', title: '下一首播放', 'aria-label': '下一首播放',
        onClick: (e) => { e.stopPropagation(); onNext(song) },
        children: jsx(Icon, { name: 'Add' })
      }) : null,
      removable ? jsx(Button, {
        variant: 'ghost', size: 'micro', title: '从列表移除', 'aria-label': '从列表移除',
        onClick: (e) => { e.stopPropagation(); onRemove && onRemove() },
        children: jsx(Icon, { name: 'Trash' })
      }) : null
    ]
  })
}

// ------------------------------------------------------------ 正在播放 --
function NowTab({ player }) {
  const queue = useValue(player.queue)
  const pos = useValue(player.pos)
  const lyric = useValue(player.lyric)
  const error = useValue(player.error)
  const status = useValue(player.status)
  const row = queue.list[queue.index]

  if (!row) return jsx('div', { className: 'qqm-empty', children: '还没播放歌曲，去「搜索」找一首' })

  const activeIdx = (() => {
    let idx = -1
    for (let i = 0; i < lyric.lines.length; i++) if (lyric.lines[i].t <= pos) idx = i
    return idx
  })()

  return jsxs('div', { children: [
    jsx('div', { style: { display: 'flex', justifyContent: 'center', padding: '2px 0' },
      children: jsx(Wave, { player, width: 260, height: 22, bars: 40, thickness: 0.28, alpha: 0.5 }) }),
    error ? jsx('div', { className: 'qqm-hint', children: error }) : null,
    status === 'loading' ? jsx('div', { className: 'qqm-hint', children: '加载中…' }) : null,
    lyric.lines.length
      ? jsx('div', { className: 'qqm-lyric', children: lyric.lines.map((l, i) =>
          jsx('div', { className: i === activeIdx ? 'qqm-lyric-on' : '', children: l.text }, i)
        ) })
      : jsx('div', { className: 'qqm-empty', children: '暂无歌词' })
  ] })
}

// ------------------------------------------------------------ 播放列表 --
function QueueTab({ player }) {
  const queue = useValue(player.queue)
  const status = useValue(player.status)
  const list = queue.list || []
  return jsxs('div', { children: [
    jsxs('div', { style: { display: 'flex', alignItems: 'center', gap: 6 }, children: [
      jsx('div', { className: 'qqm-sub', style: { flex: 1 }, children: `共 ${list.length} 首 · 当前第 ${queue.index + 1} 首 · ${status === 'playing' ? '播放中' : '已暂停'}` }),
      list.length ? jsx(Button, {
        variant: 'ghost', size: 'micro', title: '清空播放列表',
        onClick: () => player.clearQueue(),
        children: '清空'
      }) : null
    ] }),
    jsx('div', { className: 'qqm-list', children: list.length
      ? list.map((s, i) => jsx(SongRow, {
          song: s,
          active: i === queue.index,
          player,
          removable: true,
          onRemove: () => player.removeAt(i),
          onClick: () => player.playFrom(list, i),
          onNext: (x) => player.playNext(x),
        }, `${s.mid || i}-${i}`))
      : jsx('div', { className: 'qqm-empty', children: '播放列表为空，去搜索或收藏里点一首' })
    })
  ] })
}

// ---------------------------------------------------------------- 搜索 --
function SearchTab({ player }) {
  const [q, setQ] = useState('')
  const [type, setType] = useState('song')
  const [rows, setRows] = useState([])
  const [singers, setSingers] = useState([])
  const [singerView, setSingerView] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const timer = useRef(null)

  async function doSearch(keyword, typ) {
    const k = (keyword !== undefined ? keyword : q).trim()
    const t = typ || type
    if (!k) { setRows([]); return }
    setBusy(true); setErr('')
    const r = await player.rest(`/search?q=${encodeURIComponent(k)}&type=${t}&num=30`)
    setBusy(false)
    if (!r.ok) { setErr(r.error || '搜索失败'); setRows([]); return }
    const d = r.data || {}
    if (t === 'songlist') setRows((d.songlists || []).map(x => ({ ...x, __kind: 'songlist' })))
    else if (t === 'singer') setSingers(d.singers || [])
    else setRows(d.songs || [])
  }

  function onChange(v) {
    setQ(v)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void doSearch(v), 400)
  }

  if (singerView) {
    return jsx(SingerView, { player, singer: singerView, onBack: () => setSingerView(null) })
  }

  return jsxs('div', { children: [
    jsxs('div', { className: 'qqm-searchrow', children: [
      jsx('div', { className: 'qqm-searchbox', children:
        jsx(SearchField, { value: q, onChange, placeholder: '搜歌曲 / 歌单 / 歌手' }) }),
      jsxs('div', { className: 'qqm-types', children: [
        jsx(Button, { variant: type === 'song' ? 'secondary' : 'ghost', size: 'micro',
          onClick: () => { setType('song'); void doSearch(undefined, 'song') }, children: '歌曲' }),
        jsx(Button, { variant: type === 'songlist' ? 'secondary' : 'ghost', size: 'micro',
          onClick: () => { setType('songlist'); void doSearch(undefined, 'songlist') }, children: '歌单' }),
        jsx(Button, { variant: type === 'singer' ? 'secondary' : 'ghost', size: 'micro',
          onClick: () => { setType('singer'); void doSearch(undefined, 'singer') }, children: '歌手' })
      ] })
    ] }),
    err ? jsx('div', { className: 'qqm-hint', children: err }) : null,
    busy ? jsx('div', { className: 'qqm-hint', children: '搜索中…' }) : null,
    type === 'singer' ? jsx('div', { className: 'qqm-list', children: singers.length
      ? singers.map((sg, i) => jsxs('div', { className: 'qqm-row', onClick: () => setSingerView(sg), children: [
          sg.cover ? jsx('img', { className: 'qqm-cover', src: sg.cover }) : jsx('div', { className: 'qqm-cover' }),
          jsxs('div', { className: 'qqm-meta', children: [
            jsx('div', { className: 'qqm-title', children: sg.name }),
            jsx('div', { className: 'qqm-sub', children: '歌手' })
          ] }),
          jsx('div', { className: 'qqm-sub', children: '›' })
        ] }, i))
      : (busy ? null : jsx('div', { className: 'qqm-empty', children: '没有找到歌手' }))
    }) : null,
    jsx('div', { className: 'qqm-list', style: type === 'singer' ? { display: 'none' } : undefined, children: rows.length
      ? rows.map((s, i) => s.__kind === 'songlist'
        ? jsxs('div', { className: 'qqm-row', children: [
            s.cover ? jsx('img', { className: 'qqm-cover', src: s.cover }) : jsx('div', { className: 'qqm-cover' }),
            jsxs('div', { className: 'qqm-meta', children: [
              jsx('div', { className: 'qqm-title', children: s.name }),
              jsx('div', { className: 'qqm-sub', children: `${s.song_count || '?'} 首${s.creator ? ' · ' + s.creator : ''}` })
            ] })
          ] }, i)
        : jsx(SongRow, {
            song: s,
            active: false,
            player,
            onClick: () => player.playFrom(rows.filter(x => !x.__kind), rows.filter(x => !x.__kind).indexOf(s)),
            onNext: (x) => player.playNext(x)
          }, i)
      )
      : (q ? null : jsx('div', { className: 'qqm-empty', children: '输入关键词开始搜索' }))
    })
  ] })
}

// ---------------------------------------------------------------- 歌手 --
function SingerView({ player, singer, onBack }) {
  const [songs, setSongs] = useState([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    (async () => {
      setBusy(true)
      const r = await player.rest(`/search?q=${encodeURIComponent(singer.name || '')}&type=song&num=50`)
      setBusy(false)
      if (r.ok && r.data) setSongs(r.data.songs || [])
    })()
  }, [singer && singer.mid])

  return jsxs('div', { children: [
    jsxs('div', { style: { display: 'flex', alignItems: 'center', gap: 8 }, children: [
      jsx(Button, { variant: 'ghost', size: 'micro', onClick: onBack, children: '← 返回' }),
      singer.pic ? jsx('img', { className: 'qqm-cover', style: { width: 34, height: 34, borderRadius: 17 }, src: singer.pic })
        : jsx('div', { className: 'qqm-cover', style: { width: 34, height: 34, borderRadius: 17 } }),
      jsxs('div', { className: 'qqm-meta', children: [
        jsx('div', { className: 'qqm-title', children: singer.name }),
        jsx('div', { className: 'qqm-sub', children: '歌手' })
      ] }),
      songs.length ? jsx(Button, {
        variant: 'secondary', size: 'micro', onClick: () => player.playFrom(songs, 0), children: '全部播放'
      }) : null
    ] }),
    busy ? jsx('div', { className: 'qqm-hint', children: '加载中…' }) : null,
    jsx('div', { className: 'qqm-list', children: songs.length
      ? songs.map((x, i) => jsx(SongRow, {
          song: x, active: false, player,
          onClick: () => player.playFrom(songs, i),
          onNext: (y) => player.playNext(y),
        }, `${x.mid || i}-${i}`))
      : (busy ? null : jsx('div', { className: 'qqm-empty', children: '没有找到这位歌手的歌' }))
    })
  ] })
}

// ---------------------------------------------------------------- 推荐 --
function RecTab({ player }) {
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    (async () => {
      setBusy(true)
      const r = await player.rest('/recommend')
      setBusy(false)
      if (!r.ok) { setErr(r.error || '推荐加载失败'); return }
      setRows((r.data && r.data.songlists) || [])
    })()
  }, [])

  return jsxs('div', { children: [
    err ? jsx('div', { className: 'qqm-hint', children: err }) : null,
    busy ? jsx('div', { className: 'qqm-hint', children: '加载中…' }) : null,
    jsx('div', { className: 'qqm-list', children: rows.length
      ? rows.map((s, i) => jsxs('div', { className: 'qqm-row', children: [
          s.cover ? jsx('img', { className: 'qqm-cover', src: s.cover }) : jsx('div', { className: 'qqm-cover' }),
          jsxs('div', { className: 'qqm-meta', children: [
            jsx('div', { className: 'qqm-title', children: s.name }),
            jsx('div', { className: 'qqm-sub', children: `${s.song_count || '?'} 首` })
          ] })
        ] }, i))
      : jsx('div', { className: 'qqm-empty', children: '暂无推荐（可能需要登录）' })
    })
  ] })
}

// ---------------------------------------------------------------- 收藏 --
function FavTab({ player }) {
  const [rows, setRows] = useState([])
  const [total, setTotal] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    (async () => {
      setBusy(true)
      const r = await player.rest('/fav?num=3000')
      setBusy(false)
      if (!r.ok) { setErr(r.error || '收藏加载失败'); return }
      const d = r.data || {}
      if (d.need_login) { setErr('需要登录后才能看收藏'); return }
      setRows(d.songs || [])
      setTotal(d.total || 0)
    })()
  }, [])

  return jsxs('div', { children: [
    err ? jsx('div', { className: 'qqm-hint', children: err }) : null,
    busy ? jsx('div', { className: 'qqm-hint', children: '加载中…' }) : null,
    total ? jsx('div', { className: 'qqm-sub', children: `共 ${total} 首` }) : null,
    jsx('div', { className: 'qqm-list', children: rows.length
      ? rows.map((s, i) => jsx(SongRow, {
          song: s, active: false, player,
          onClick: () => player.playFrom(rows, i),
          onNext: (x) => player.playNext(x)
        }, i))
      : (busy || err ? null : jsx('div', { className: 'qqm-empty', children: '还没有收藏的歌曲' }))
    })
  ] })
}

// ---------------------------------------------------------------- 最近 --
function RecentTab({ player }) {
  const [rows, setRows] = useState([])
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    (async () => {
      setBusy(true)
      const r = await player.rest('/recent')
      setBusy(false)
      if (r.ok && r.data) setRows(r.data.songs || [])
    })()
  }, [])

  return jsxs('div', { children: [
    busy ? jsx('div', { className: 'qqm-hint', children: '加载中…' }) : null,
    jsx('div', { className: 'qqm-list', children: rows.length
      ? rows.map((s, i) => jsx(SongRow, {
          song: s, active: false, player,
          onClick: () => player.playFrom(rows, i),
          onNext: (x) => player.playNext(x)
        }, i))
      : (busy ? null : jsx('div', { className: 'qqm-empty', children: '还没有播放记录' }))
    })
  ] })
}

// ---------------------------------------------------------------- 歌单 --
function PlaylistsTab({ player }) {
  const [data, setData] = useState(null)
  const [detail, setDetail] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    (async () => {
      setBusy(true)
      const r = await player.rest('/playlists')
      setBusy(false)
      if (!r.ok) { setErr(r.error || '歌单加载失败'); return }
      setData(r.data || {})
    })()
  }, [])

  async function openList(sl) {
    setBusy(true)
    const r = await player.rest(`/playlist?dissid=${sl.dissid}&dirid=${sl.dirid || 0}&num=500`)
    setBusy(false)
    if (!r.ok || !r.data) { setErr(r.error || '歌单打开失败'); return }
    setDetail({ name: sl.name, songs: r.data.songs || [] })
  }

  if (detail) {
    return jsxs('div', { children: [
      jsxs('div', { style: { display: 'flex', alignItems: 'center', gap: 6 }, children: [
        jsx(Button, { variant: 'ghost', size: 'micro', onClick: () => setDetail(null), children: '← 返回' }),
        jsx('div', { className: 'qqm-sub', style: { flex: 1 }, children: `${detail.name} · ${detail.songs.length} 首` }),
        detail.songs.length ? jsx(Button, {
          variant: 'secondary', size: 'micro', onClick: () => player.playFrom(detail.songs, 0),
          children: '全部播放'
        }) : null
      ] }),
      jsx('div', { className: 'qqm-list', children: detail.songs.length
        ? detail.songs.map((x, i) => jsx(SongRow, {
            song: x, active: false, player,
            onClick: () => player.playFrom(detail.songs, i),
            onNext: (y) => player.playNext(y),
          }, `${x.mid || i}-${i}`))
        : jsx('div', { className: 'qqm-empty', children: '这个歌单是空的' })
      })
    ] })
  }

  const d = data || {}
  const all = [...(d.created || []), ...(d.fav || [])]
  return jsxs('div', { children: [
    err ? jsx('div', { className: 'qqm-hint', children: err }) : null,
    busy ? jsx('div', { className: 'qqm-hint', children: '加载中…' }) : null,
    jsx('div', { className: 'qqm-list', children: all.length
      ? all.map((sl, i) => jsxs('div', { className: 'qqm-row', onClick: () => openList(sl), children: [
          sl.cover ? jsx('img', { className: 'qqm-cover', src: sl.cover }) : jsx('div', { className: 'qqm-cover' }),
          jsxs('div', { className: 'qqm-meta', children: [
            jsx('div', { className: 'qqm-title', children: sl.name }),
            jsx('div', { className: 'qqm-sub', children: `${sl.song_count || '?'} 首` })
          ] }),
          jsx('div', { className: 'qqm-sub', children: '›' })
        ] }, i))
      : (busy ? null : jsx('div', { className: 'qqm-empty', children: '没有歌单（先登录）' }))
    })
  ] })
}

// ---------------------------------------------------------------- 账号 --
function AccountTab({ player }) {
  const account = useValue(player.account)
  const quality = useValue(player.quality)
  const [qr, setQr] = useState(null)       // { id, image }
  const [event, setEvent] = useState('')
  const [busy, setBusy] = useState(false)

  async function startLogin() {
    setBusy(true); setEvent('获取二维码…')
    const r = await player.rest('/qr/create', { method: 'POST', body: { type: 'wx' } })
    setBusy(false)
    if (!r.ok || !r.data) { setEvent('二维码获取失败：' + (r.error || '')); return }
    setQr({ id: r.data.identifier, image: r.data.image })
    setEvent('请用微信扫码')
  }

  // 轮询扫码状态
  useEffect(() => {
    if (!qr) return
    let stop = false
    const tick = async () => {
      while (!stop) {
        await new Promise(r => setTimeout(r, 3000))
        if (stop) return
        const r = await player.rest(`/qr/poll?id=${encodeURIComponent(qr.id)}&type=wx`)
        if (!r.ok) { setEvent('轮询失败：' + (r.error || '')); return }
        const d = r.data || {}
        if (d.logged_in) {
          setEvent('登录成功')
          setQr(null)
          await player.refreshAccount()
          return
        }
        setEvent(String(d.event || '').replace('QRCodeLoginEvents.', ''))
      }
    }
    void tick()
    return () => { stop = true }
  }, [qr && qr.id])

  async function logout() {
    await player.rest('/logout', { method: 'POST' })
    await player.refreshAccount()
    setEvent('已退出')
  }

  const logged = account && account.logged_in

  return jsxs('div', { children: [
    jsx('div', { className: 'qqm-hint', children: logged
      ? `已登录${account.musicid ? '（ID ' + account.musicid + '）' : ''}`
      : '未登录' }),
    !logged ? jsx(Button, { variant: 'secondary', size: 'micro', onClick: startLogin, children: '微信扫码登录' }) : null,
    logged ? jsx(Button, { variant: 'ghost', size: 'micro', onClick: logout, children: '退出登录' }) : null,
    qr ? jsx('img', { className: 'qqm-qr', src: qr.image }) : null,
    event ? jsx('div', { className: 'qqm-hint', children: event }) : null,
    jsxs('div', { className: 'qqm-tabs', children: [
      jsx('span', { className: 'qqm-sub', children: '音质：' }),
      [['128', '标准'], ['320', '高品质'], ['flac', '无损'], ['master', '臻品母带'], ['atmos', '全景声']].map(([q, label]) => jsx(Button, {
        variant: quality === q ? 'secondary' : 'ghost', size: 'micro',
        onClick: () => player.setQuality(q),
        children: label
      }, q))
    ] })
  ] })
}

// ---------------------------------------------------------------- 注册 --
export default {
  id: ID,
  name: 'QQ 音乐',
  description: 'QQ Music mini player in the status bar: search, recommendations, playlists, lyrics, VIP quality, WeChat QR login.',
  defaultEnabled: true,
  register(ctx) {
    const style = document.createElement('style')
    style.textContent = CSS
    document.head.append(style)
    const player = createPlayer(ctx)
    // 关键：reload/禁用时必须停掉本实例的音频，否则旧实例会在后台继续播放，
    // 造成"听到下一首、界面显示上一首"的幽灵播放器现象
    ctx.onDispose(() => {
      try { player.dispose() } catch (e) { /* ignore */ }
      try { style.remove() } catch (e) { /* ignore */ }
    })
    void player.refreshAccount()
    void player.refreshLiked()
    ctx.register({
      id: 'qqm-player',
      area: STATUSBAR_AREAS.right,
      order: 12,
      render: () => jsx(QmBar, { player, ctx })
    })
  }
}
