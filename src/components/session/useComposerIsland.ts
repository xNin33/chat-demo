import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type {
  ActiveMessageComposer,
  CloseMessageComposer,
  MessageComposer,
} from '../chatInput/messageComposer.js'

/** 小幅编辑比整屏展开更快，减少动态效果时沿用主题的 0ms。 */
const motion = (distance: number) => {
  const style = getComputedStyle(document.body)
  const raw = style.getPropertyValue('--ds-transition-duration-slow').trim()
  const value = parseFloat(raw)
  const duration = raw.endsWith('ms') ? value : value * 1000
  const travel = Math.min(1, Math.abs(distance) / 500)
  return {
    duration: (Number.isFinite(duration) ? duration : 300) * (0.72 + 0.4 * travel),
    easing: style.getPropertyValue('--ds-sheet-ease').trim() || 'cubic-bezier(0.32, 0.72, 0, 1)',
  }
}

/**
 * 随模式替换的内容。编辑与输入共用标了 data-island-keep 的底部功能栏，不参与淡入；
 * 选择文本没有功能栏，从它收起时整个输入区都要淡入。
 */
const swappedContent = (composer: HTMLElement, all = false) =>
  Array.from(
    composer.querySelectorAll<HTMLElement>(
      all ? '[data-island-content] > *' : '[data-island-content] > :not([data-island-keep])'
    )
  )

/**
 * 移动端「编辑」「选择文本」把输入框原地变成对应的面板，像灵动岛一样：
 * 输入框贴着底边向上长高，原位置留出同样高度的占位，消息列表不重排。
 *
 * 模式与外形分开管理：内容由 panel 决定，外形由输入框上的 data-island 决定。
 * 收起时外框和遮罩一起过渡，面板内容淡出后再显示原草稿。
 */
export const useComposerIsland = (enabled: boolean) => {
  const composerRef = useRef<HTMLDivElement>(null)
  const slotRef = useRef<HTMLDivElement>(null)
  const maskRef = useRef<HTMLButtonElement>(null)
  const [state, setState] = useState<(ActiveMessageComposer & { exiting: boolean }) | null>(null)
  const present = enabled ? state : null
  const latest = useRef(present)
  latest.current = present
  /** 每个元素只接管自己的过渡，拖动外框时不打断正文的淡入。 */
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

  const open = useCallback((panel: MessageComposer) => {
    const composer = composerRef.current
    if (!composer || composer.inert) {
      return
    }
    setState((current) => ({
      panel,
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
    const timing = motion(height - current.restHeight)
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

  const close: CloseMessageComposer = useCallback(() => {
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
    const timing = motion(from - current.restHeight)
    const duration = timing.duration * 0.8
    if (duration === 0) {
      flushSync(() => setState(null))
      return
    }
    composer.inert = true
    // 下拉松手直接减速，点击关闭则从静止开始加速。
    const easing = composer.hasAttribute('data-pulling')
      ? timing.easing
      : 'cubic-bezier(0.3, 0, 0.2, 1)'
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
          { opacity: 0, transform: 'translateY(4px)' },
        ],
        {
          duration: duration * 0.55,
          easing: 'ease-in',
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
        for (const element of swappedContent(composer, current.panel.kind === 'text')) {
          play(
            element,
            [
              { opacity: 0, transform: 'translateY(4px)' },
              { opacity: 1, transform: 'none' },
            ],
            {
              duration: duration * 0.4,
              easing: 'ease-out',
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

  const selectingText = present?.panel.kind === 'text' && !present.exiting
  useLayoutEffect(() => {
    const composer = composerRef.current
    const mask = maskRef.current
    if (!selectingText || !composer || !mask) {
      return
    }
    let start: Touch | null = null
    let startHeight = 0
    let startOpacity = 1
    let distance = 0
    let lastTime = 0
    let velocity = 0
    let inText = false
    const hasSelection = () => {
      const selection = window.getSelection()
      return selection && !selection.isCollapsed && composer.contains(selection.anchorNode)
    }
    const resetPull = () => {
      delete composer.dataset.pulling
      composer.style.removeProperty('height')
      mask.style.removeProperty('opacity')
    }
    const release = (dismiss: boolean) => {
      start = null
      if (!composer.hasAttribute('data-pulling')) {
        return
      }
      if (dismiss || composer.inert) {
        close()
        resetPull()
        return
      }
      const height = composer.style.height
      const opacity = mask.style.opacity
      resetPull()
      const timing = motion(distance)
      if (timing.duration) {
        // 轻拉回弹时面板与遮罩一起恢复。
        const target = composer.getBoundingClientRect().height
        play(composer, [{ height }, { height: `${target}px` }], timing)
        play(mask, [{ opacity }, { opacity: 1 }], timing)
      }
    }
    const begin = (event: TouchEvent) => {
      release(false)
      if (event.touches.length !== 1 || composer.inert || !(event.target instanceof Element)) {
        return
      }
      const body = event.target.closest<HTMLElement>('[data-selectable-message-text]')
      if (event.target.closest('button') || (body && (body.scrollTop > 0 || hasSelection()))) {
        return
      }
      inText = Boolean(body)
      start = event.touches[0]
      distance = 0
      lastTime = event.timeStamp
      velocity = 0
    }
    const move = (event: TouchEvent) => {
      if (!start || composer.inert) {
        return
      }
      const touch = event.touches[0]
      if (!event.cancelable || event.touches.length !== 1 || (inText && hasSelection())) {
        release(false)
        return
      }
      const dy = touch.clientY - start.clientY
      if (!composer.hasAttribute('data-pulling')) {
        const dx = Math.abs(touch.clientX - start.clientX)
        if (Math.max(Math.abs(dy), dx) < 5) {
          return
        }
        if (dy <= dx) {
          start = null
          return
        }
        startHeight = composer.getBoundingClientRect().height
        startOpacity = Number(getComputedStyle(mask).opacity)
        running.current.get(composer)?.cancel()
        running.current.get(mask)?.cancel()
        composer.dataset.pulling = ''
      }
      event.preventDefault()
      velocity = (dy - distance) / Math.max(1, event.timeStamp - lastTime)
      lastTime = event.timeStamp
      distance = Math.max(0, dy)
      const travel = Math.max(0, startHeight - (latest.current?.restHeight ?? 0))
      composer.style.height = `${startHeight - Math.min(travel, distance)}px`
      mask.style.opacity = String(startOpacity * Math.max(0, 1 - distance / Math.max(96, travel)))
    }
    const end = (event: TouchEvent) => {
      const flick = event.timeStamp - lastTime < 100 && velocity > 0.55 && distance >= 24
      release(event.type === 'touchend' && (distance >= 48 || flick))
    }
    composer.addEventListener('touchstart', begin, { passive: true })
    composer.addEventListener('touchmove', move, { passive: false })
    composer.addEventListener('touchend', end)
    composer.addEventListener('touchcancel', end)
    return () => {
      composer.removeEventListener('touchstart', begin)
      composer.removeEventListener('touchmove', move)
      composer.removeEventListener('touchend', end)
      composer.removeEventListener('touchcancel', end)
      resetPull()
    }
  }, [selectingText, close])

  return {
    composerRef,
    slotRef,
    maskRef,
    /** 面板内容淡出后切回普通输入框 */
    active: present && !present.exiting ? present : null,
    /** 外形与遮罩是否在场，包括收起动画期间 */
    present: isPresent,
    open,
    close,
  }
}
