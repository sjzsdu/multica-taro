import type { ReactNode } from 'react'
import { View, Text, ScrollView, Image } from '@tarojs/components'
import Taro from '@tarojs/taro'
import type { MarkdownBlock } from '@/utils/markdown'
import { resolveMediaUrl } from '@/utils/markdown'

/** One-line preview used by the table of contents. */
export function commentPreview(content?: string): string {
  const text = (content || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[#*`>|_~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return '（无文字内容）'
  return text.length > 28 ? `${text.slice(0, 28)}…` : text
}

function openUrl(url: string): void {
  if (process.env.TARO_ENV === 'h5') {
    const host = globalThis as unknown as { open?: (u: string, t?: string) => void }
    if (typeof host.open === 'function') {
      host.open(url, '_blank')
      return
    }
  }
  void Taro.setClipboardData({ data: url })
  Taro.showToast({ title: '链接已复制', icon: 'none' })
}

// Order matters: bold before italic, strike before plain text.
const INLINE_RE =
  /(\*\*[^*]+\*\*|__[^_]+__|~~[^~]+~~|\*[^*\n]+\*|`[^`]+`|\[[^\]]+\]\([^)]+\)|https?:\/\/[^\s)<>]+)/g

function renderInline(text: string): ReactNode {
  const parts = text.split(INLINE_RE)
  return parts.map((part, index) => {
    if (!part) return null
    if (part.startsWith('**') && part.endsWith('**')) {
      return (
        <Text key={index} className='detail__md-strong'>
          {part.slice(2, -2)}
        </Text>
      )
    }
    if (part.startsWith('__') && part.endsWith('__')) {
      return (
        <Text key={index} className='detail__md-strong'>
          {part.slice(2, -2)}
        </Text>
      )
    }
    if (part.startsWith('~~') && part.endsWith('~~')) {
      return (
        <Text key={index} className='detail__md-del'>
          {part.slice(2, -2)}
        </Text>
      )
    }
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <Text key={index} className='detail__md-em'>
          {part.slice(1, -1)}
        </Text>
      )
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return (
        <Text key={index} className='detail__md-inline-code'>
          {part.slice(1, -1)}
        </Text>
      )
    }
    const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part)
    if (link && link[2].startsWith('mention://')) {
      return (
        <Text key={index} className='detail__md-mention'>
          {link[1]}
        </Text>
      )
    }
    if (link) {
      return (
        <Text
          key={index}
          className='detail__md-link'
          onClick={() => openUrl(link[2])}
        >
          {link[1]}
        </Text>
      )
    }
    if (/^https?:\/\//.test(part)) {
      return (
        <Text key={index} className='detail__md-link' onClick={() => openUrl(part)}>
          {part}
        </Text>
      )
    }
    return <Text key={index}>{part}</Text>
  })
}

export function MarkdownBody({
  blocks,
  withAnchors = true,
  compact = false,
}: {
  blocks: MarkdownBlock[]
  withAnchors?: boolean
  compact?: boolean
}) {
  return (
    <View
      className={`detail__markdown ${compact ? 'detail__markdown--compact' : ''}`}
    >
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'heading':
            return (
              <View
                key={index}
                id={withAnchors ? block.id : undefined}
                className='detail__md-heading'
              >
                <Text className={`detail__md-h detail__md-h${block.level || 3}`}>
                  {renderInline(block.text)}
                </Text>
              </View>
            )
          case 'code':
            return (
              <View key={index} className='detail__md-code'>
                <View className='detail__md-code-head'>
                  <Text className='detail__md-code-lang'>{block.lang || 'code'}</Text>
                  <Text
                    className='detail__md-code-copy'
                    onClick={() => {
                      void Taro.setClipboardData({ data: block.text })
                      Taro.showToast({ title: '已复制', icon: 'none' })
                    }}
                  >
                    复制
                  </Text>
                </View>
                <ScrollView scrollX className='detail__md-code-scroll'>
                  <Text className='detail__md-code-text'>{block.text}</Text>
                </ScrollView>
              </View>
            )
          case 'table': {
            const headers = block.headers ?? []
            const rows = block.rows ?? []
            const aligns = block.aligns ?? []
            return (
              <ScrollView key={index} scrollX className='detail__md-table-wrap'>
                <View className='detail__md-table'>
                  <View className='detail__md-tr detail__md-tr--head'>
                    {headers.map((cell, cellIndex) => (
                      <Text
                        key={cellIndex}
                        className='detail__md-th'
                        style={{ textAlign: aligns[cellIndex] || 'left' }}
                      >
                        {renderInline(cell)}
                      </Text>
                    ))}
                  </View>
                  {rows.map((row, rowIndex) => (
                    <View key={rowIndex} className='detail__md-tr'>
                      {headers.map((_, cellIndex) => (
                        <Text
                          key={cellIndex}
                          className='detail__md-td'
                          style={{ textAlign: aligns[cellIndex] || 'left' }}
                        >
                          {renderInline(row[cellIndex] ?? '')}
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            )
          }
          case 'list':
            return (
              <View
                key={index}
                className='detail__md-li'
                style={{ paddingLeft: `${(block.indent || 0) * 14}px` }}
              >
                <Text className='detail__md-li-marker'>
                  {block.ordered ? `${block.marker ?? '1'}.` : '•'}
                </Text>
                <Text className='detail__md-li-text'>{renderInline(block.text)}</Text>
              </View>
            )
          case 'task':
            return (
              <View
                key={index}
                className='detail__md-task'
                style={{ paddingLeft: `${(block.indent || 0) * 14}px` }}
              >
                <View
                  className={`detail__md-task-box ${block.checked ? 'is-checked' : ''}`}
                >
                  {block.checked ? <Text className='detail__md-task-tick'>✓</Text> : null}
                </View>
                <Text className='detail__md-task-text'>{renderInline(block.text)}</Text>
              </View>
            )
          case 'quote':
            return (
              <Text key={index} className='detail__md-quote'>
                {renderInline(block.text)}
              </Text>
            )
          case 'divider':
            return <View key={index} className='detail__md-divider' />
          case 'image': {
            const src = resolveMediaUrl(block.src)
            if (!src) return null
            return (
              <View key={index} className='detail__md-figure'>
                <Image
                  className='detail__md-image'
                  src={src}
                  mode='widthFix'
                  disableDefaultSize
                  onClick={() => void Taro.previewImage({ urls: [src], current: src })}
                />
                {block.alt ? (
                  <Text className='detail__md-caption'>{block.alt}</Text>
                ) : null}
              </View>
            )
          }
          case 'space':
            return <View key={index} className='detail__md-space' />
          default:
            return (
              <Text key={index} className='detail__md-p'>
                {renderInline(block.text)}
              </Text>
            )
        }
      })}
    </View>
  )
}
