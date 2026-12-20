import { createElement, useCallback, useEffect, useRef, useState, type HTMLAttributes } from 'react'

export type PressPoint = { x: number; y: number }

const interactive = 'a, button, input, textarea, select, [contenteditable], [role="menu"], dialog'
const LONG_PRESS_MS = 460
const PULSE_DELAY_MS = 140

// 短按和滚动不测量布局。消息气泡可能比接收手势的整行窄，坐标以实际高亮区域为准。
const startPulse = (layer: HTMLSpanElement | null, { x, y }: PressPoint) => {
  if (!layer?.isConnected || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    return
  }
  const bounds = layer.getBoundingClientRect()
  layer.style.setProperty('--press-x', `${Math.max(0, Math.min(x - bounds.left, bounds.width))}px`)
  layer.style.setProperty('--press-y', `${Math.max(0, Math.min(y - bounds.top, bounds.height))}px`)
  layer.dataset.pressPulse = ''
}

/** 长按打开操作菜单。手指开始滑动时取消计时，释放时不触发原来的点击。 */
export const useLongPress = (enabled: boolean) => {
  const [point, setPoint] = useState<PressPoint | null>(null)
  const pulse = useRef<HTMLSpanElement>(null)
  const press = useRef<{ id: number; point: PressPoint; timer: number; pulseTimer: number } | null>(
    null
  )
  const suppressClick = useRef(false)
  const cancel = useCallback(() => {
    window.clearTimeout(press.current?.timer)
    window.clearTimeout(press.current?.pulseTimer)
    press.current = null
    pulse.current?.removeAttribute('data-press-pulse')
  }, [])
  useEffect(() => {
    if (!enabled) {
      setPoint(null)
    }
    return cancel
  }, [cancel, enabled])

  const handlers: HTMLAttributes<HTMLElement> = enabled
    ? {
        onPointerDown: (event) => {
          suppressClick.current = false
          cancel()
          if (
            event.pointerType !== 'touch' ||
            !event.isPrimary ||
            (event.target as Element).closest(interactive)
          ) {
            return
          }
          const { pointerId, clientX, clientY, currentTarget } = event
          const origin = { x: clientX, y: clientY }
          const pulseTimer = window.setTimeout(
            () => startPulse(pulse.current, origin),
            PULSE_DELAY_MS
          )
          const timer = window.setTimeout(() => {
            cancel()
            if (!currentTarget.isConnected) {
              return
            }
            suppressClick.current = true
            currentTarget.setPointerCapture(pointerId)
            window.getSelection()?.removeAllRanges()
            setPoint(origin)
          }, LONG_PRESS_MS)
          press.current = { id: pointerId, point: origin, timer, pulseTimer }
        },
        onPointerMove: (event) => {
          const current = press.current
          if (
            current?.id === event.pointerId &&
            Math.hypot(event.clientX - current.point.x, event.clientY - current.point.y) > 10
          ) {
            cancel()
          }
        },
        onPointerUp: cancel,
        onPointerCancel: cancel,
        onLostPointerCapture: cancel,
        onClickCapture: (event) => {
          if (suppressClick.current) {
            suppressClick.current = false
            event.preventDefault()
            event.stopPropagation()
          }
        },
        onContextMenu: (event) => {
          if (press.current || suppressClick.current) {
            event.preventDefault()
          }
        },
      }
    : {}

  return {
    handlers,
    point: enabled ? point : null,
    pulse: enabled
      ? createElement('span', { ref: pulse, className: 'ds-press-pulse', 'aria-hidden': true })
      : null,
    dismiss: () => setPoint(null),
  }
}
