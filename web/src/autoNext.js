// 自动连播判定：纯逻辑，便于单测。
//
// 当前集「自然播放结束」时，若用户开启自动连播、且同一线路还有下一集，
// 就切到下一集继续播放。最后一集、空列表、关闭连播、下标越界都不切换。
// 解析播放（iframe）无法感知 ended 事件，天然不参与自动连播。

// 返回应该切换到的下一集下标；不该切换时返回 -1。
export function nextEpisodeIndex(autoNext, activeEp, episodes) {
  if (!autoNext) return -1
  if (!Array.isArray(episodes) || episodes.length === 0) return -1
  if (!Number.isInteger(activeEp) || activeEp < 0) return -1
  const next = activeEp + 1
  return next < episodes.length ? next : -1
}
