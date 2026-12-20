import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { UserMessage } from '../../services/chat/types.js'

type Editor = { message: UserMessage; restHeight: number; exiting: boolean }

/** 短消息收起也给草稿留足淡入时间，减少动态效果时沿用主题的 0ms。 */
const motion = (distance: number, phase: 'open' | 'restore') => {
  const style = getComputedStyle(document.body)
  const raw = style.getPropertyValue('--ds-transition-duration-slow').trim()
  const value = parseFloat(raw)
  const ms = raw.endsWith('ms') ? value : value * 1000
  const duration = Number.isFinite(ms) ? ms : 300
  const travel = Math.min(1, Math.abs(distance) / 500)
  const restoring = phase === 'restore'
  const curve = restoring ? '--ds-edit-restore-ease' : '--ds-sheet-ease'
  return {
    duration: duration * (restoring ? 1.15 + 0.25 * travel : 0.9 + 0.3 * travel),
    easing: style.getPropertyValue(curve).trim() || 'ease-out',
  }
}

/** 编辑与输入共用底部功能栏，只有标题、正文和附件参与切换。 */
const swappedContent = (composer: HTMLElement) =>
  Array.from(
    composer.querySelectorAll<HTMLElement>('[data-island-content] > :not([data-island-keep])')
  )

/**
 * 移动端编辑时输入框贴底展开，保留原高度占位，避免消息列表重排。
 * 恢复草稿后继续收拢外框，等遮罩淡出再撤掉占位。
 */
export const useComposerIsland = (enabled: boolean) => {
  const composerRef = useRef<HTMLDivElement>(null)
  const slotRef = useRef<HTMLDivElement>(null)
  const maskRef = useRef<HTMLButtonElement>(null)
  const [state, setState] = useState<Editor | null>(null)
  const present = enabled ? state : null
  const latest = useRef(present)
  latest.current = present
  /** 只取消本组件发起的过渡，保留附件等元素自己的动画。 */
  const running = useRef(new Map<Element, Animation>())

  const play = (element: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) => {
    running.current.get(element)?.cancel()
    const animation = element.animate(keyframes, options)
    running.current.set(element, animation)
    return animation
  }
  const cancelRunning = () => {
    running.current.forEach((animation) => animation.cancel())
    running.current.clear()
  }

  const open = useCallback((message: UserMessage) => {
    const composer = composerRef.current
    if (!composer || composer.inert) {
      return
    }
    setState((current) => ({
      message,
      restHeight: current?.restHeight ?? composer.getBoundingClientRect().height,
      exiting: false,
    }))
  }, [])

  const isPresent = present !== null
  useLayoutEffect(() => {
    const composer = composerRef.current
    const slot = slotRef.current
    const current = latest.current
    if (!isPresent || !composer || !slot || !current) {
      return
    }
    // 占位保持展开前的高度；输入框改为贴底的绝对定位后按新内容测出展开高度，再从原高度长上去。
    slot.style.setProperty('--composer-rest-height', `${current.restHeight}px`)
    composer.dataset.island = ''
    cancelRunning()
    const height = composer.getBoundingClientRect().height
    const timing = motion(height - current.restHeight, 'open')
    if (timing.duration) {
      play(composer, [{ height: `${current.restHeight}px` }, { height: `${height}px` }], timing)
      if (maskRef.current) {
        play(maskRef.current, [{ opacity: 0 }, { opacity: 1 }], timing)
      }
      for (const element of swappedContent(composer)) {
        const header = element.tagName === 'HEADER'
        play(
          element,
          [
            { opacity: 0, transform: `translateY(${header ? 0 : 8}px)` },
            { opacity: 1, transform: 'none' },
          ],
          {
            duration: timing.duration * 0.7,
            delay: header ? 0 : timing.duration * 0.1,
            easing: 'ease-out',
            fill: 'backwards',
          }
        )
      }
    }
    return () => {
      cancelRunning()
      slot.style.removeProperty('--composer-rest-height')
      delete composer.dataset.island
      composer.inert = false
    }
  }, [isPresent])

  useEffect(() => {
    if (!enabled) {
      setState(null)
    }
  }, [enabled])

  const close = useCallback(() => {
    const composer = composerRef.current
    const current = latest.current
    if (!composer || !current || composer.inert) {
      return
    }
    if (
      document.activeElement instanceof HTMLElement &&
      composer.contains(document.activeElement)
    ) {
      document.activeElement.blur()
    }
    // 先记下当前的实际高度和透明度，展开途中收起也能接上。
    const mask = maskRef.current
    const from = composer.getBoundingClientRect().height
    const maskFrom = mask ? getComputedStyle(mask).opacity : '1'
    const outgoing = swappedContent(composer).map((element) => {
      const { opacity, transform } = getComputedStyle(element)
      return { element, opacity, transform }
    })
    cancelRunning()
    const { duration, easing } = motion(from - current.restHeight, 'restore')
    if (duration === 0) {
      flushSync(() => setState(null))
      return
    }
    composer.inert = true
    // 先收回大部分高度，剩余行程缓慢贴合草稿，底栏始终贴底。
    const options = { duration, easing, fill: 'forwards' } as const
    const shrink = play(
      composer,
      [{ height: `${from}px` }, { height: `${current.restHeight}px` }],
      options
    )
    if (mask) {
      play(mask, [{ opacity: maskFrom }, { opacity: 0 }], options)
    }
    const fades = outgoing.map(({ element, opacity, transform }) =>
      play(
        element,
        [
          { opacity, transform },
          { opacity: 0, transform: 'translateY(6px)' },
        ],
        {
          duration: duration * 0.36,
          easing: 'ease-in-out',
          fill: 'forwards',
        }
      )
    )
    Promise.all(fades.map((animation) => animation.finished)).then(
      () => {
        if (!composer.inert || running.current.get(composer) !== shrink) {
          return
        }
        flushSync(() => setState((value) => value && { ...value, exiting: true }))
        fades.forEach((animation) => animation.cancel())
        for (const element of swappedContent(composer)) {
          play(
            element,
            [
              { opacity: 0, transform: 'translateY(6px)' },
              { opacity: 1, transform: 'none' },
            ],
            {
              duration: duration * 0.6,
              easing,
            }
          )
        }
      },
      () => {}
    )
    shrink.finished.then(
      // 先在同一帧内撤掉遮罩和外形，再取消停在终点的动画，避免回弹一帧。
      () => flushSync(() => setState(null)),
      () => {}
    )
  }, [])

  return {
    composerRef,
    slotRef,
    maskRef,
    /** 面板内容淡出后切回普通输入框 */
    active: present && !present.exiting ? present.message : null,
    /** 外形与遮罩是否在场，包括收起动画期间 */
    present: isPresent,
    open,
    close,
  }
}
