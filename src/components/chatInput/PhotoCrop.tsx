import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { IconCheckOutline16, IconCloseOutline16, IconRotatePhoto20 } from '../base/icons.js'
import { closeAnimatedDialog } from '../base/playExit.js'
import './mobileAttachments.css'

type Crop = { left: number; top: number; right: number; bottom: number }
const full: Crop = { left: 0, top: 0, right: 1, bottom: 1 }
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const corners = ['nw', 'ne', 'sw', 'se'] as const

// 从框外也可抓住边缘；小选区保留中间区域用于平移。
const hitAxis = (point: number, low: number, high: number, before: string, after: string) => {
  const inset = Math.min(24, (high - low) / 4)
  if (point < low - 24 || point > high + 24) {
    return null
  }
  if (point <= low + inset) {
    return before
  }
  return point >= high - inset ? after : ''
}

type PhotoCropProps = { onClose: () => void } & (
  | { file: File; onConfirm: (file: File) => void }
  | { src: string; name: string; onSend: (file: File, signal: AbortSignal) => Promise<boolean> }
)

export const PhotoCrop = (props: PhotoCropProps) => {
  const t = useTranslate()
  const send = 'onSend' in props
  const file = send ? undefined : props.file
  const name = send ? props.name : props.file.name
  const dialog = useRef<HTMLDialogElement>(null)
  const sending = useRef<AbortController>()
  const stage = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLDivElement>(null)
  const previousFrame = useRef<DOMRect>()
  const rotation = useRef<Animation>()
  const picture = useRef<HTMLImageElement>(null)
  const drag = useRef<{
    bounds: DOMRect
    start: Crop
    x: number
    y: number
    handle: string
    id: number
  }>()
  const [objectUrl, setObjectUrl] = useState('')
  const url = send ? props.src : objectUrl
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const [image, setImage] = useState({ width: 0, height: 0 })
  const [turns, setTurns] = useState(0)
  const [crop, setCrop] = useState(full)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<'cropPhotoFailed' | 'cropSendFailed'>()
  const sideways = turns % 2 !== 0
  const width = sideways ? image.height : image.width
  const height = sideways ? image.width : image.height
  const scale = width && height ? Math.min(viewport.width / width, viewport.height / height) : 0

  useLayoutEffect(() => {
    dialog.current?.showModal()
    const element = stage.current
    if (!element) {
      return
    }
    const observer = new ResizeObserver(([entry]) => {
      drag.current = undefined
      const { width, height } = entry.contentRect
      setViewport({ width, height })
    })
    observer.observe(element)
    return () => {
      observer.disconnect()
      sending.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (!file) {
      return
    }
    const src = URL.createObjectURL(file)
    setObjectUrl(src)
    return () => URL.revokeObjectURL(src)
  }, [file])

  // 用旋转前的位置和尺寸作为起点，让照片、遮罩和裁剪框一起顺时针转动。
  useLayoutEffect(() => {
    const before = previousFrame.current
    previousFrame.current = undefined
    const element = frame.current
    if (!before || !element || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return
    }
    const after = element.getBoundingClientRect()
    if (!after.width || !before.height) {
      return
    }
    const offset = before.top + before.height / 2 - (after.top + after.height / 2)
    const ratio = before.height / after.width
    const animation = element.animate(
      [
        { transform: `translateY(${offset}px) rotate(-90deg) scale(${ratio})` },
        { transform: 'translateY(0) rotate(0deg) scale(1)' },
      ],
      {
        duration: 260,
        easing: getComputedStyle(element).getPropertyValue('--ds-message-panel-ease').trim(),
      }
    )
    rotation.current = animation
    return () => animation.cancel()
  }, [turns])

  const rotate = () => {
    drag.current = undefined
    rotation.current?.finish()
    previousFrame.current = frame.current?.getBoundingClientRect()
    setTurns((count) => (count + 1) % 4)
    setCrop(({ left, top, right, bottom }) => ({
      left: 1 - bottom,
      top: left,
      right: 1 - top,
      bottom: right,
    }))
  }
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (busy || !scale || !frame.current || event.button !== 0 || !event.isPrimary) {
      return
    }
    rotation.current?.finish()
    const bounds = frame.current.getBoundingClientRect()
    const x = hitAxis(
      event.clientX - bounds.left,
      crop.left * bounds.width,
      crop.right * bounds.width,
      'w',
      'e'
    )
    const y = hitAxis(
      event.clientY - bounds.top,
      crop.top * bounds.height,
      crop.bottom * bounds.height,
      'n',
      's'
    )
    if (x === null || y === null) {
      return
    }
    event.preventDefault()
    drag.current = {
      bounds,
      start: crop,
      x: event.clientX,
      y: event.clientY,
      handle: y + x || 'move',
      id: event.pointerId,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current || current.id !== event.pointerId) {
      return
    }
    const dx = (event.clientX - current.x) / current.bounds.width
    const dy = (event.clientY - current.y) / current.bounds.height
    const { left, right, top, bottom } = current.start
    if (current.handle === 'move') {
      const x = clamp(dx, -left, 1 - right)
      const y = clamp(dy, -top, 1 - bottom)
      setCrop({ left: left + x, right: right + x, top: top + y, bottom: bottom + y })
      return
    }
    const minX = Math.min(right - left, 0.25, 44 / current.bounds.width)
    const minY = Math.min(bottom - top, 0.25, 44 / current.bounds.height)
    setCrop({
      left: current.handle.includes('w') ? clamp(left + dx, 0, right - minX) : left,
      right: current.handle.includes('e') ? clamp(right + dx, left + minX, 1) : right,
      top: current.handle.includes('n') ? clamp(top + dy, 0, bottom - minY) : top,
      bottom: current.handle.includes('s') ? clamp(bottom + dy, top + minY, 1) : bottom,
    })
  }
  const close = () => {
    sending.current?.abort()
    closeAnimatedDialog(dialog.current)
  }
  const renderCrop = async (source: HTMLImageElement) => {
    const canvas = document.createElement('canvas')
    try {
      const left = Math.floor(crop.left * width)
      const top = Math.floor(crop.top * height)
      canvas.width = Math.max(1, Math.ceil(crop.right * width) - left)
      canvas.height = Math.max(1, Math.ceil(crop.bottom * height) - top)
      const context = canvas.getContext('2d')
      if (!context) {
        throw new Error('Canvas unavailable')
      }
      context.fillStyle = '#fff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      context.translate(width / 2 - left, height / 2 - top)
      context.rotate((turns * Math.PI) / 2)
      context.drawImage(source, -image.width / 2, -image.height / 2)
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.94)
      )
      if (!blob) {
        throw new Error('Image conversion failed')
      }
      return new File([blob], `${name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`, {
        type: 'image/jpeg',
      })
    } finally {
      canvas.width = canvas.height = 0
    }
  }
  const confirm = async () => {
    const source = picture.current
    if (busy || !source || !width || !height || dialog.current?.hasAttribute('data-exiting')) {
      return
    }
    const controller = new AbortController()
    sending.current = controller
    setBusy(true)
    setError(undefined)
    try {
      const cropped = await renderCrop(source)
      if (controller.signal.aborted || !dialog.current?.open) {
        return
      }
      if (!send) {
        closeAnimatedDialog(dialog.current, () => props.onConfirm(cropped))
        return
      }
      // 发送失败时保留选区，允许直接重试。关闭时同步取消排队中的发送。
      const sent = await props.onSend(cropped, controller.signal).catch(() => false)
      if (!sent && !controller.signal.aborted) {
        setError('cropSendFailed')
      }
    } catch {
      setError('cropPhotoFailed')
    } finally {
      sending.current = undefined
      setBusy(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="photo-crop"
      aria-label={t('cropPhoto')}
      onClose={props.onClose}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <header>
        <button type="button" aria-label={t('close')} onClick={close}>
          <IconCloseOutline16 />
        </button>
        <button type="button" disabled={busy || !width} onClick={rotate}>
          <IconRotatePhoto20 /> {t('rotatePhoto')}
        </button>
      </header>
      <div
        ref={stage}
        className="photo-crop-stage"
        onPointerDown={start}
        onPointerMove={move}
        onLostPointerCapture={(event) => {
          if (drag.current?.id === event.pointerId) {
            drag.current = undefined
          }
        }}
      >
        <div
          ref={frame}
          className="photo-crop-frame"
          style={{ width: width * scale, height: height * scale }}
        >
          {url && (
            <img
              ref={picture}
              src={url}
              alt={name}
              draggable={false}
              onLoad={(event) =>
                setImage({
                  width: event.currentTarget.naturalWidth,
                  height: event.currentTarget.naturalHeight,
                })
              }
              onError={() => setError('cropPhotoFailed')}
              style={{
                width: image.width * scale,
                height: image.height * scale,
                rotate: `${turns * 90}deg`,
              }}
            />
          )}
          {scale > 0 && (
            <div
              className="photo-crop-window"
              style={{
                left: `${crop.left * 100}%`,
                right: `${(1 - crop.right) * 100}%`,
                top: `${crop.top * 100}%`,
                bottom: `${(1 - crop.bottom) * 100}%`,
              }}
            >
              <span className="photo-crop-edges" />
              {corners.map((corner) => (
                <span key={corner} data-corner={corner} />
              ))}
            </div>
          )}
        </div>
      </div>
      {error && (
        <div className="photo-crop-error" role="alert">
          {t(error)}
        </div>
      )}
      {send && busy && (
        <div className="photo-crop-status" role="status">
          {t('cropSending')}
        </div>
      )}
      <footer>
        <button
          type="button"
          className="photo-crop-confirm"
          data-send={send || undefined}
          aria-label={t(send ? 'cropAndSend' : 'confirm')}
          disabled={busy || !width}
          onClick={() => void confirm()}
        >
          {send ? t('cropAndSend') : <IconCheckOutline16 />}
        </button>
      </footer>
    </dialog>
  )
}
