// 自动连播判定单测：只测纯函数 nextEpisodeIndex。
import test from 'node:test'
import assert from 'node:assert/strict'
import { nextEpisodeIndex } from './autoNext.js'

const two = [{ name: '1' }, { name: '2' }]

test('关闭自动连播时不切换', () => {
  assert.equal(nextEpisodeIndex(false, 0, two), -1)
})

test('开启且非最后一集时切到下一集', () => {
  assert.equal(nextEpisodeIndex(true, 0, two), 1)
})

test('最后一集播完不切换', () => {
  assert.equal(nextEpisodeIndex(true, 1, two), -1)
})

test('空剧集列表不切换', () => {
  assert.equal(nextEpisodeIndex(true, 0, []), -1)
  assert.equal(nextEpisodeIndex(true, 0, null), -1)
  assert.equal(nextEpisodeIndex(true, 0, undefined), -1)
})

test('当前集下标越界不切换', () => {
  assert.equal(nextEpisodeIndex(true, 5, two), -1)
  assert.equal(nextEpisodeIndex(true, -1, two), -1)
})

test('单集影片不会切到自己', () => {
  assert.equal(nextEpisodeIndex(true, 0, [{ name: '1' }]), -1)
})
