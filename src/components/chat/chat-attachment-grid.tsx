import { Image, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import type { Attachment } from '@/api/types'
import { resolveMediaUrl } from '@/utils/markdown'
import './chat-attachment-grid.scss'

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i

function attachmentSrc(attachment: Attachment): string {
  return resolveMediaUrl(attachment.markdown_url || attachment.url)
}

function isImageAttachment(attachment: Attachment): boolean {
  const contentType = attachment.content_type || ''
  if (contentType.startsWith('image/')) return true
  if (contentType) return false
  return IMAGE_EXT_RE.test(attachment.filename || '')
}

/** Images from a chat message, with non-image attachments shown as file cards. */
export function ChatAttachmentGrid({
  attachments,
}: {
  attachments: readonly Attachment[]
}) {
  if (attachments.length === 0) return null

  const images = attachments
    .map((attachment) => ({ attachment, src: attachmentSrc(attachment) }))
    .filter((item) => Boolean(item.src) && isImageAttachment(item.attachment))
  const imageIds = new Set(images.map((item) => item.attachment.id))
  const files = attachments.filter((attachment) => !imageIds.has(attachment.id))
  const imageUrls = images.map((item) => item.src)

  return (
    <View className='chat-attachment-grid'>
      {images.map(({ attachment, src }) => (
        <Image
          key={attachment.id}
          className='chat-attachment-grid__image'
          src={src}
          mode='aspectFill'
          onClick={() => void Taro.previewImage({ urls: imageUrls, current: src })}
        />
      ))}
      {files.map((attachment) => (
        <View key={attachment.id} className='chat-attachment-grid__file'>
          <Text className='chat-attachment-grid__file-icon'>📎</Text>
          <Text className='chat-attachment-grid__file-name'>
            {attachment.filename || '附件'}
          </Text>
        </View>
      ))}
    </View>
  )
}
