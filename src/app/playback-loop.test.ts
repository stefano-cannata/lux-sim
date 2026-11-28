import { describe, expect, it, vi } from 'vitest'
import { installAnimationHarness } from '../test/animation-harness'
import { createPlaybackLoop } from './playback-loop'

describe('animation loop lifecycle', () => {
  it('cancels frames and resumes only one loop', () => {
    const animation = installAnimationHarness()
    const step = vi.fn()
    const render = vi.fn()
    const loop = createPlaybackLoop(step, render, () => 10, 8)
    try {
      loop.play()
      loop.play()
      expect(animation.pendingFrames).toBe(1)
      animation.runFrame(0)
      animation.runFrame(100)
      expect(render).toHaveBeenCalledTimes(2)
      loop.pause()
      loop.pause()
      expect(animation.pendingFrames).toBe(0)
      animation.runFrame(50000)
      expect(render).toHaveBeenCalledTimes(2)
      loop.play()
      loop.play()
      expect(animation.pendingFrames).toBe(1)
      animation.runFrame(50100)
      expect(render).toHaveBeenCalledTimes(3)
      expect(step.mock.calls).toEqual([[1]])
    } finally {
      loop.pause()
      animation.restore()
    }
  })

  it('can pause inside its callback', () => {
    const animation = installAnimationHarness()
    const render = () => loop.pause()
    const loop = createPlaybackLoop(() => {}, render, () => 10, 8)
    try {
      loop.play()
      animation.runFrame(0)
      expect(animation.pendingFrames).toBe(0)
    } finally {
      animation.restore()
    }
  })
})

describe('playback work budget', () => {
  it('accumulates fractions starting at timestamp zero and discards them on pause', () => {
    const animation = installAnimationHarness()
    const step = vi.fn()
    const render = vi.fn()
    const loop = createPlaybackLoop(step, render, () => 5, 8)
    try {
      loop.play()
      for (const t of [0, 50, 100, 150]) animation.runFrame(t)
      expect(step).not.toHaveBeenCalled()
      animation.runFrame(200)
      expect(step.mock.calls).toEqual([[1]])
      animation.runFrame(350)
      loop.pause()
      loop.play()
      animation.runFrame(10000)
      animation.runFrame(10050)
      expect(step.mock.calls).toEqual([[1]])
      animation.runFrame(10200)
      expect(step.mock.calls).toEqual([[1], [1]])
      expect(render).toHaveBeenCalledTimes(9)
    } finally {
      loop.pause()
      animation.restore()
    }
  })

  it('caps a long gap and repeated overload without leaving whole-step debt', () => {
    const animation = installAnimationHarness()
    const step = vi.fn()
    let rate = 100
    const loop = createPlaybackLoop(step, () => {}, () => rate, 8)
    try {
      loop.play()
      animation.runFrame(0)
      animation.runFrame(60005) // 6,000 due steps, retaining 5ms.
      expect(step.mock.calls).toEqual([[8]])
      animation.runFrame(60009)
      expect(step.mock.calls).toEqual([[8]])
      animation.runFrame(60010)
      expect(step.mock.calls).toEqual([[8], [1]])
      animation.runFrame(61010)
      animation.runFrame(62010)
      animation.runFrame(62011)
      expect(step.mock.calls).toEqual([[8], [1], [8], [8]])
      rate = 5
      animation.runFrame(62210)
      expect(step.mock.calls.at(-1)).toEqual([1])
    } finally {
      loop.pause()
      animation.restore()
    }
  })

  it('renders without work while the target rate is zero', () => {
    const animation = installAnimationHarness()
    const step = vi.fn()
    const render = vi.fn()
    const loop = createPlaybackLoop(step, render, () => 0, 8)
    try {
      loop.play()
      animation.runFrame(0)
      animation.runFrame(1000)
      expect(step).not.toHaveBeenCalled()
      expect(render).toHaveBeenCalledTimes(2)
    } finally {
      loop.pause()
      animation.restore()
    }
  })
})
