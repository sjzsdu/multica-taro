import { useState } from 'react'
import { View, Text, Image, ScrollView, Textarea } from '@tarojs/components'
import type { Attachment } from '@/api/types'
import { Spinner } from '@/components/ui'
import './chat-composer.scss'

/** Hard cap enforced by the server on a chat message body. */
const MAX_LENGTH = 8000

/** The counter only appears when the draft is close to the cap. */
const COUNTER_THRESHOLD = 7000

/**
 * Draft attachments are persisted in `chat-store` as plain `Attachment` rows.
 * The upload itself is owned by the page (`Taro.chooseImage` → `uploadFile`),
 * so the composer accepts two local-only fields on top of the wire shape and
 * also treats a row without a server `id` as still uploading.
 */
export interface ComposerAttachment extends Attachment {
  /** Local temp path, used as the thumbnail source before the upload returns. */
  local_path?: string
  /** True while `uploadFile` is in flight. */
  uploading?: boolean
  /** True when the upload failed; the row cannot be sent. */
  uploadError?: boolean
}

export interface ChatComposerProps {
  /** Controlled draft text; the page owns it so drafts survive session switches. */
  value: string
  /** Images/files queued for the next message. */
  attachments?: ComposerAttachment[]
  /** An agent task is running: the send affordance becomes "停止". */
  sending?: boolean
  /** Hard-disable the composer (archived session, missing permission, …). */
  disabled?: boolean
  /** Selected agent has no usable runtime; sending would never get a reply. */
  runtimeMissing?: boolean
  onChange: (value: string) => void
  /** Receives the trimmed text. Attachment ids stay with the page's own list. */
  onSend: (value: string) => void
  onStop?: () => void
  onPickImage?: () => void
  onRemoveAttachment?: (attachment: ComposerAttachment) => void
}

function isUploading(attachment: ComposerAttachment): boolean {
  return attachment.uploading === true || !attachment.id
}

function previewSource(attachment: ComposerAttachment): string {
  return (
    attachment.markdown_url ||
    attachment.url ||
    attachment.download_url ||
    attachment.local_path ||
    ''
  )
}

/**
 * `content_type` is what `uploadFile` reports, but a row the page has only just
 * picked locally has nothing but a temp path, so fall back to the extension.
 */
function isImage(attachment: ComposerAttachment): boolean {
  const type = (attachment.content_type || '').toLowerCase()
  if (type) return type.split('/')[0] === 'image'
  if (attachment.local_path) return true
  return /\.(png|jpe?g|gif|webp|bmp|heic|heif|avif)(\?|#|$)/i.test(previewSource(attachment))
}

function attachmentLabel(attachment: ComposerAttachment): string {
  return attachment.filename || previewSource(attachment).split('/').pop() || '附件'
}

function placeholderFor(
  runtimeMissing: boolean | undefined,
  disabled: boolean | undefined,
  sending: boolean | undefined,
): string {
  if (runtimeMissing) return '智能体暂不可用'
  if (disabled) return '暂时无法发送消息'
  if (sending) return '智能体正在处理…'
  return '输入消息…'
}

export function ChatComposer({
  value,
  attachments,
  sending,
  disabled,
  runtimeMissing,
  onChange,
  onSend,
  onStop,
  onPickImage,
  onRemoveAttachment,
}: ChatComposerProps) {
  const [focused, setFocused] = useState(false)

  const items = attachments ?? []
  const uploading = items.some(isUploading)
  // Empty text or an in-flight upload blocks sending; a running task swaps the
  // button for "停止", so the send path is not reachable at all.
  const canSend = !sending && !disabled && !runtimeMissing && !uploading && value.trim().length > 0

  const handleSend = () => {
    if (!canSend) return
    onSend(value.trim())
  }

  const handleStop = () => {
    if (!sending) return
    onStop?.()
  }

  return (
    <View className='chat-composer'>
      {runtimeMissing ? (
        <View className='chat-composer__notice'>
          <Text className='chat-composer__notice-text'>智能体暂不可用</Text>
          <Text className='chat-composer__notice-hint'>绑定或启动运行时后即可继续对话</Text>
        </View>
      ) : null}

      {items.length > 0 ? (
        <ScrollView
          className='chat-composer__attachments'
          scrollX
          enhanced
          showScrollbar={false}
        >
          <View className='chat-composer__attachments-track'>
            {items.map((attachment, index) => {
              const pending = isUploading(attachment)
              const source = previewSource(attachment)
              const image = isImage(attachment)
              const key = attachment.id || `${index}-${source}`
              return (
                <View
                  key={key}
                  className={`chat-composer__attachment ${
                    attachment.uploadError ? 'is-error' : ''
                  }`}
                >
                  {image && source ? (
                    <Image className='chat-composer__attachment-img' src={source} mode='aspectFill' />
                  ) : (
                    <View className='chat-composer__attachment-file'>
                      <View className='chat-composer__attachment-doc' />
                      <Text className='chat-composer__attachment-name'>{attachmentLabel(attachment)}</Text>
                    </View>
                  )}

                  {attachment.uploadError ? (
                    <View className='chat-composer__attachment-mask is-error'>
                      <Text className='chat-composer__attachment-mask-text'>!</Text>
                    </View>
                  ) : pending ? (
                    <View className='chat-composer__attachment-mask'>
                      <Spinner />
                    </View>
                  ) : null}

                  {onRemoveAttachment ? (
                    <View
                      className='chat-composer__attachment-remove'
                      onClick={() => onRemoveAttachment(attachment)}
                    >
                      <Text className='chat-composer__attachment-remove-text'>×</Text>
                    </View>
                  ) : null}
                </View>
              )
            })}
          </View>
        </ScrollView>
      ) : null}

      {value.length >= COUNTER_THRESHOLD ? (
        <Text className='chat-composer__counter'>
          {value.length}/{MAX_LENGTH}
        </Text>
      ) : null}

      <View className='chat-composer__row'>
        {onPickImage ? (
          <View
            className={`chat-composer__attach ${disabled || runtimeMissing ? 'is-disabled' : ''}`}
            onClick={() => {
              if (disabled || runtimeMissing) return
              onPickImage()
            }}
          >
            <View className='chat-composer__attach-icon'>
              <View className='chat-composer__attach-peak' />
            </View>
          </View>
        ) : null}

        <View className={`chat-composer__input-wrap ${focused ? 'is-focused' : ''}`}>
          <Textarea
            className='chat-composer__input'
            value={value}
            placeholder={placeholderFor(runtimeMissing, disabled, sending)}
            placeholderClass='input-placeholder'
            maxlength={MAX_LENGTH}
            autoHeight
            adjustPosition
            cursorSpacing={16}
            showConfirmBar={false}
            confirmType='send'
            disabled={disabled}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onInput={(event) => onChange(event.detail.value)}
            onConfirm={handleSend}
          />
        </View>

        {sending ? (
          <View
            className='chat-composer__send is-stop'
            onClick={handleStop}
          >
            <View className='chat-composer__stop-glyph' />
            <Text className='chat-composer__send-text'>停止</Text>
          </View>
        ) : (
          <View
            className={`chat-composer__send ${canSend ? 'is-active' : ''}`}
            onClick={handleSend}
          >
            <Text className='chat-composer__send-text'>发送</Text>
          </View>
        )}
      </View>
    </View>
  )
}

export default ChatComposer
