// 观看历史：按视频 id 记住最近一次观看的线路、集数与播放进度，供下次进入续播。
// 纯逻辑 + localStorage 读写，便于单测（storage 可注入）；不含 Vue 依赖。

export const HISTORY_KEY = 'assetspider_watch_history'
const MAX_ENTRIES = 100
// 接近结尾视为看完：剩余不足 10 秒，或已看超过 95%，下次从头播而非停在结尾。
const TAIL_SEC = 10
const WATCHED_RATIO = 0.95

// 计算续播位置：返回应该从多少秒开始播放。
// 记录无效、接近结尾时返回 0（从头播）；否则返回记录位置（不超过时长）。
export function resumeTime(position, duration) {
  const t = Number(position)
  const d = Number(duration)
  if (!Number.isFinite(t) || t <= 0) return 0
  if (!Number.isFinite(d) || d <= 0) return t // 时长未知时按记录值尝试
  if (d - t <= TAIL_SEC || t / d >= WATCHED_RATIO) return 0
  return Math.min(t, d)
}

// 校验历史里保存的线路/集数在当前播放组中是否仍然有效。
// 站点播放组会变动（换线路、集数增减），失效时返回 null，调用方回退到默认选集。
export function restoreSelection(entry, groups) {
  if (!entry || !Array.isArray(groups)) return null
  const gi = Number(entry.group)
  const ei = Number(entry.ep)
  if (!Number.isInteger(gi) || gi < 0 || gi >= groups.length) return null
  if (!Number.isInteger(ei) || ei < 0) return null
  const episodes = groups[gi]?.episodes
  if (!Array.isArray(episodes) || ei >= episodes.length) return null
  return { group: gi, ep: ei }
}

// 读取全部历史；损坏或非对象 JSON 一律当作空，避免一处坏数据让整个功能不可用。
export function readAll(storage = globalThis.localStorage) {
  try {
    const raw = storage.getItem(HISTORY_KEY)
    if (!raw) return {}
    const obj = JSON.parse(raw)
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {}
  } catch (e) {
    return {}
  }
}

export function getEntry(videoId, storage = globalThis.localStorage) {
  if (videoId == null || videoId === '') return null
  const entry = readAll(storage)[String(videoId)]
  return entry && typeof entry === 'object' ? entry : null
}

// 删除单个视频的历史（「从头播放」用）。
export function removeEntry(videoId, storage = globalThis.localStorage) {
  if (videoId == null || videoId === '') return
  const all = readAll(storage)
  if (!(String(videoId) in all)) return
  delete all[String(videoId)]
  try { storage.setItem(HISTORY_KEY, JSON.stringify(all)) } catch (e) { /* 忽略 */ }
}

// 保存一条进度；超出上限时淘汰最久未观看的条目。
export function saveEntry(videoId, progress, storage = globalThis.localStorage) {
  if (videoId == null || videoId === '' || !progress) return
  const all = readAll(storage)
  all[String(videoId)] = { ...progress, updatedAt: Date.now() }
  const ids = Object.keys(all)
  if (ids.length > MAX_ENTRIES) {
    ids
      .sort((a, b) => (all[a].updatedAt || 0) - (all[b].updatedAt || 0))
      .slice(0, ids.length - MAX_ENTRIES)
      .forEach(id => { delete all[id] })
  }
  try { storage.setItem(HISTORY_KEY, JSON.stringify(all)) } catch (e) { /* 配额满则静默丢弃 */ }
}

// 把秒数格式化为 mm:ss / h:mm:ss，用于「继续播放」提示。
export function formatTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = String(s % 60).padStart(2, '0')
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}
