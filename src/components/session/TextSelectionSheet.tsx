import { useCallback, useLayoutEffect, useRef } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { IconButton } from '../base/IconButton.js'
import { IconCloseOutline16 } from '../base/icons.js'
import { playExit } from '../base/playExit.js'
import styles from './TextSelectionSheet.module.css'

const resetPull = (dialog: HTMLDialogElement) => {
  delete dialog.dataset.pulling
  dialog.style.removeProperty('--sheet-offset')
}

/** 只平移面板，不改变正文的排版和滚动位置。 */
export const TextSelectionSheet = ({ text, onClose }: { text: string; onClose: () => void }) => {
  const t = useTranslate()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const sheetRef = useRef<HTMLDivElement>(null)

  const close = useCallback(() => {
    const dialog = dialogRef.current
    if (dialog?.open) {
      resetPull(dialog)
      playExit(dialog, () => dialog.close(), sheetRef.current)
    }
  }, [])

  useLayoutEffect(() => {
    const dialog = dialogRef.current
    const sheet = sheetRef.current
    if (!dialog || !sheet) {
      return
    }
    dialog.showModal()
    // 先让浏览器算出屏幕下方的起点，随后由同一组过渡驱动面板和遮罩。
    sheet.getBoundingClientRect()
    dialog.dataset.visible = ''

    let start: Touch | null = null
    let inText = false
    let offset = 0
    let height = 0
    let distance = 0
    let lastTime = 0
    let velocity = 0
    const hasSelection = () => {
      const selection = window.getSelection()
      return selection && !selection.isCollapsed && sheet.contains(selection.anchorNode)
    }
    const release = (dismiss: boolean, speed = 0) => {
      start = null
      if (!dialog.hasAttribute('data-pulling')) {
        return
      }
      // 保留手指松开时的最后一帧，下一次样式计算直接过渡到目标位置。
      const rect = sheet.getBoundingClientRect()
      if (dismiss) {
        // 按剩余行程传入每毫秒移动的比例，出场曲线用它衔接手指速度。
        const remaining = Math.max(1, dialog.getBoundingClientRect().bottom - rect.top)
        dialog.style.setProperty('--sheet-speed', String(speed / remaining))
        close()
      } else {
        resetPull(dialog)
      }
    }
    const begin = (event: TouchEvent) => {
      release(false)
      if (
        dialog.hasAttribute('data-exiting') ||
        event.touches.length !== 1 ||
        !(event.target instanceof Element) ||
        event.target.closest('button')
      ) {
        return
      }
      const body = event.target.closest<HTMLElement>('[data-selectable-message-text]')
      if (body && (body.scrollTop > 0 || hasSelection())) {
        return
      }
      inText = Boolean(body)
      start = event.touches[0]
      distance = 0
      lastTime = event.timeStamp
      velocity = 0
    }
    const move = (event: TouchEvent) => {
      if (!start || dialog.hasAttribute('data-exiting')) {
        return
      }
      if (!event.cancelable || event.touches.length !== 1 || (inText && hasSelection())) {
        release(false)
        return
      }
      const touch = event.touches[0]
      const dy = touch.clientY - start.clientY
      if (!dialog.hasAttribute('data-pulling')) {
        const dx = Math.abs(touch.clientX - start.clientX)
        if (Math.max(Math.abs(dy), dx) < 5) {
          return
        }
        if (dy <= dx) {
          start = null
          return
        }
        // 展开或回弹途中也可以接着拖动。
        const rect = sheet.getBoundingClientRect()
        height = rect.height
        offset = rect.bottom - dialog.getBoundingClientRect().bottom
        dialog.dataset.pulling = ''
      }
      event.preventDefault()
      velocity = (dy - distance) / Math.max(1, event.timeStamp - lastTime)
      lastTime = event.timeStamp
      distance = dy
      const progress = Math.max(0, Math.min(1, (offset + dy) / height))
      dialog.style.setProperty('--sheet-offset', String(progress))
    }
    const end = (event: TouchEvent) => {
      const speed = event.timeStamp - lastTime < 100 ? velocity : 0
      const dismiss = distance >= 48 || (speed > 0.55 && distance >= 24)
      release(event.type === 'touchend' && dismiss && speed > -0.5, speed)
    }
    sheet.addEventListener('touchstart', begin, { passive: true })
    sheet.addEventListener('touchmove', move, { passive: false })
    sheet.addEventListener('touchend', end)
    sheet.addEventListener('touchcancel', end)
    return () => {
      sheet.removeEventListener('touchstart', begin)
      sheet.removeEventListener('touchmove', move)
      sheet.removeEventListener('touchend', end)
      sheet.removeEventListener('touchcancel', end)
    }
  }, [close])

  return (
    <dialog
      ref={dialogRef}
      className={styles.overlay}
      aria-label={t('selectMessageText')}
      onClose={onClose}
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          close()
        }
      }}
    >
      <div ref={sheetRef} className={styles.sheet}>
        <header className={styles.header}>
          <span className={styles.grabber} aria-hidden />
          <span className={styles.title}>{t('selectMessageText')}</span>
          <IconButton
            icon={<IconCloseOutline16 />}
            size="xl"
            tone="primary"
            aria-label={t('close')}
            onClick={close}
          />
        </header>
        <div className={styles.body} data-selectable-message-text>
          {text}
        </div>
      </div>
    </dialog>
  )
}
