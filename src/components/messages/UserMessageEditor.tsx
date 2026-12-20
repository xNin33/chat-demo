import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslate } from '../../i18n/index.js'
import {
  ACCEPT,
  isPreviewImage,
  MAX_COUNT,
  MAX_SIZE_MB,
  MAX_USER_DATA_SIZE_MB,
} from '../../services/attachments.js'
import type { UserMessage } from '../../services/chat/types.js'
import { Button } from '../base/Button.js'
import { IconButton } from '../base/IconButton.js'
import { IconCloseFill14, IconPaperclipOutline16 } from '../base/icons.js'
import { DraftAttachments } from '../chatInput/DraftAttachments.js'
import { hasDraggedFiles } from '../chatInput/DragMask.js'
import { MessageFile } from './MessageFile.js'
import { useMessageEdit } from './useMessageEdit.js'
import styles from './UserMessage.module.css'

export const UserMessageEditor = ({
  sessionId,
  message,
  busy,
  onClose,
}: {
  sessionId: string
  message: UserMessage
  busy: boolean
  onClose: () => void
}) => {
  const t = useTranslate()
  const edit = useMessageEdit(sessionId, message, busy, onClose)
  const { text: draft, disabled, files, addFiles } = edit
  const [dragging, setDragging] = useState(false)
  const dragDepth = useRef(0)
  const pickerRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useLayoutEffect(() => {
    const textarea = textareaRef.current
    if (textarea) {
      textarea.style.height = 'auto'
      textarea.style.height = `${Math.min(textarea.scrollHeight, 202)}px`
    }
  }, [draft])

  useLayoutEffect(() => {
    const textarea = textareaRef.current
    if (textarea) {
      textarea.focus()
      const end = textarea.value.length
      textarea.setSelectionRange(end, end)
      textarea.scrollTop = textarea.scrollHeight
    }
  }, [])

  return (
    <div
      className={styles.editor}
      onDragEnter={(event) => {
        if (hasDraggedFiles(event)) {
          event.preventDefault()
          dragDepth.current += 1
          setDragging(true)
        }
      }}
      onDragOver={(event) => {
        if (hasDraggedFiles(event)) {
          event.preventDefault()
          event.dataTransfer.dropEffect = disabled ? 'none' : 'copy'
        }
      }}
      onDragLeave={(event) => {
        if (hasDraggedFiles(event) && --dragDepth.current <= 0) {
          dragDepth.current = 0
          setDragging(false)
        }
      }}
      onDrop={(event) => {
        if (hasDraggedFiles(event)) {
          event.preventDefault()
          dragDepth.current = 0
          setDragging(false)
          addFiles(Array.from(event.dataTransfer.files))
        }
      }}
    >
      <DraftAttachments
        items={edit.attachments}
        onCrop={edit.crop}
        retained={
          files.length
            ? files.map((file) => (
                <div key={file.id} className={styles.retainedFile}>
                  <MessageFile file={file} onRetry={null} onCrop={edit.crop} />
                  <button
                    type="button"
                    className={styles.removeAttachment}
                    aria-label={t(isPreviewImage(file.name) ? 'removeImage' : 'removeAttachment', {
                      name: file.name,
                    })}
                    disabled={disabled}
                    onClick={() => edit.removeFile(file.id)}
                  >
                    <IconCloseFill14 />
                  </button>
                </div>
              ))
            : null
        }
        onRemove={edit.removeAttachment}
        onRetry={edit.retryAttachment}
      />
      <textarea
        ref={textareaRef}
        className={styles.textarea}
        aria-label={t('editMessage')}
        rows={1}
        value={draft}
        disabled={disabled}
        onChange={(event) => edit.setText(event.target.value)}
        onPaste={(event) => {
          const pasted = Array.from(event.clipboardData.files)
          if (pasted.length) {
            event.preventDefault()
            addFiles(pasted)
          }
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) {
            return
          }
          if (event.key === 'Escape') {
            onClose()
          } else if (event.key === 'Enter' && !event.shiftKey && !event.ctrlKey) {
            event.preventDefault()
            edit.submit()
          }
        }}
      />
      <div className={styles.editorActions}>
        <input
          ref={pickerRef}
          type="file"
          accept={ACCEPT}
          multiple
          hidden
          onChange={(event) => {
            addFiles(Array.from(event.currentTarget.files ?? []))
            event.currentTarget.value = ''
          }}
        />
        <IconButton
          icon={<IconPaperclipOutline16 />}
          tooltip={t('uploadFile')}
          tone="primary"
          disabled={disabled}
          onClick={() => pickerRef.current?.click()}
        />
        <Button size="s" variant="outlined" onClick={onClose}>
          {t('cancel')}
        </Button>
        <Button size="s" disabled={!edit.ready} onClick={edit.submit}>
          {t('send')}
        </Button>
      </div>
      {dragging && !disabled && (
        <div className={styles.editorDrop} role="status">
          <span>{t('dragFileToUpload')}</span>
          <span>
            {t('editorDropLimits', {
              count: MAX_COUNT,
              size: MAX_SIZE_MB,
              smallerSize: MAX_USER_DATA_SIZE_MB,
            })}
          </span>
        </div>
      )}
    </div>
  )
}
