import { createContext } from 'react'
import type { UserMessage } from '../../services/chat/types.js'

/** 长按菜单里可复制、可选择的消息文字；回复保留 Markdown 源码。 */
export type SelectableText = { text: string }

export type MessageComposer =
  | { kind: 'edit'; message: UserMessage }
  /** 选择文本时原样展示的消息文字，回复为 Markdown 源码 */
  | { kind: 'text'; text: string }

export const OpenMessageComposer = createContext<(panel: MessageComposer) => void>(() => {})
