// 观看历史纯逻辑单测。
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  HISTORY_KEY, resumeTime, restoreSelection, readAll, getEntry, saveEntry, formatTime,
} from './watchHistory.js'

function fakeStorage() {
  const m = new Map()
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    raw: m,
  }
}

test('resumeTime: 无效或接近结尾从头播', () => {
  assert.equal(resumeTime(0, 100), 0)
  assert.equal(resumeTime(-5, 100), 0)
  assert.equal(resumeTime(NaN, 100), 0)
  assert.equal(resumeTime(95, 100), 0)   // 达 95%
  assert.equal(resumeTime(92, 100), 0)   // 剩余不足 10 秒
})

test('resumeTime: 中间位置续播', () => {
  assert.equal(resumeTime(30, 100), 30)
  assert.equal(resumeTime(1, 100), 1)
})

test('resumeTime: 记录位置超过时长视为脏数据，从头播', () => {
  assert.equal(resumeTime(120, 100), 0)
})

test('resumeTime: 时长未知时按记录值尝试', () => {
  assert.equal(resumeTime(42, 0), 42)
  assert.equal(resumeTime(42, undefined), 42)
})

test('restoreSelection: 有效选集原样恢复', () => {
  const groups = [{ episodes: [{}, {}] }, { episodes: [{}] }]
  assert.deepEqual(restoreSelection({ group: 0, ep: 1 }, groups), { group: 0, ep: 1 })
  assert.deepEqual(restoreSelection({ group: 1, ep: 0 }, groups), { group: 1, ep: 0 })
})

test('restoreSelection: 失效选集返回 null', () => {
  const groups = [{ episodes: [{}, {}] }]
  assert.equal(restoreSelection(null, groups), null)
  assert.equal(restoreSelection({ group: 5, ep: 0 }, groups), null)
  assert.equal(restoreSelection({ group: 0, ep: 9 }, groups), null)
  assert.equal(restoreSelection({ group: -1, ep: 0 }, groups), null)
  assert.equal(restoreSelection({ group: 0, ep: 0 }, null), null)
  assert.equal(restoreSelection({ group: 0, ep: 0 }, [{ episodes: [] }]), null)
})

test('readAll 对损坏 JSON 兜底为空', () => {
  const st = fakeStorage()
  st.setItem(HISTORY_KEY, '{bad json')
  assert.deepEqual(readAll(st), {})
  st.setItem(HISTORY_KEY, '[1,2,3]')
  assert.deepEqual(readAll(st), {})
})

test('saveEntry 写入后可 getEntry 读回，并更新时间', () => {
  const st = fakeStorage()
  saveEntry(7, { group: 1, ep: 2, position: 30, duration: 100 }, st)
  const entry = getEntry(7, st)
  assert.equal(entry.group, 1)
  assert.equal(entry.ep, 2)
  assert.equal(entry.position, 30)
  assert.ok(typeof entry.updatedAt === 'number')
})

test('saveEntry 覆盖同一视频的旧进度', () => {
  const st = fakeStorage()
  saveEntry(7, { group: 0, ep: 0, position: 10, duration: 100 }, st)
  saveEntry(7, { group: 0, ep: 1, position: 20, duration: 100 }, st)
  assert.equal(getEntry(7, st).ep, 1)
  assert.equal(Object.keys(readAll(st)).length, 1)
})

test('getEntry 对空 id 返回 null', () => {
  const st = fakeStorage()
  assert.equal(getEntry(null, st), null)
  assert.equal(getEntry('', st), null)
})

test('saveEntry 超出上限淘汰最旧条目', () => {
  const st = fakeStorage()
  for (let i = 1; i <= 105; i++) {
    saveEntry(i, { group: 0, ep: 0, position: 1, duration: 100 }, st)
    // 用更新时间拉开差距，确保淘汰顺序确定。
    const all = readAll(st)
    all[String(i)].updatedAt = i
    st.setItem(HISTORY_KEY, JSON.stringify(all))
  }
  const all = readAll(st)
  assert.equal(Object.keys(all).length, 100)
  assert.equal(getEntry(1, st), null)   // 最旧的 5 条被淘汰
  assert.ok(getEntry(105, st))          // 最新的保留
})

test('formatTime 输出 mm:ss / h:mm:ss', () => {
  assert.equal(formatTime(0), '0:00')
  assert.equal(formatTime(65), '1:05')
  assert.equal(formatTime(3725), '1:02:05')
  assert.equal(formatTime(-3), '0:00')
})
