import { getApiBaseUrl } from '@/api'

export interface MarkdownHeading {
  id: string
  level: number
  label: string
}

export interface MarkdownBlock {
  type:
    | 'heading'
    | 'paragraph'
    | 'list'
    | 'task'
    | 'quote'
    | 'code'
    | 'space'
    | 'divider'
    | 'table'
    | 'image'
  text: string
  level?: number
  id?: string
  headers?: string[]
  aligns?: ('left' | 'center' | 'right')[]
  rows?: string[][]
  src?: string
  alt?: string
  lang?: string
  ordered?: boolean
  marker?: string
  indent?: number
  checked?: boolean
}

const HEADING_RE = /^(#{1,6})\s+(.*)$/
const TASK_RE = /^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/
const LIST_RE = /^(\s*)[-*+]\s+(.*)$/
const ORDERED_LIST_RE = /^(\s*)(\d+)\.\s+(.*)$/
const QUOTE_RE = /^>\s?(.*)$/
const DIVIDER_RE = /^\s*([-*_])\1{2,}\s*$/
const FENCE_RE = /^\s*```\s*([\w+#.-]*)\s*$/
// Inline / standalone image syntax: ![alt](url "optional title").
const MD_IMAGE_RE = /!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g
// Raw <img src="..."> often pasted straight into comments.
const HTML_IMAGE_RE = /<img[^>]*\bsrc=["']([^"']+)["'][^>]*>/i

/**
 * Turns a possibly-relative media path into something an <Image> can load.
 * Server-relative paths (`/api/...`) get the API base prefixed; absolute and
 * data/blob URLs pass through untouched.
 */
export function resolveMediaUrl(url?: string | null): string {
  if (!url) return ''
  if (/^(https?:|data:|blob:)/i.test(url)) return url
  if (url.startsWith('//')) return `https:${url}`
  const base = getApiBaseUrl().replace(/\/+$/, '')
  return url.startsWith('/') ? `${base}${url}` : `${base}/${url}`
}

function isTableRow(line: string): boolean {
  // Outer pipes are optional in GFM: `a | b` is a valid row too.
  return line.includes('|') && line.trim() !== ''
}

function isTableSeparator(line: string): boolean {
  return /^\s*\|?[\s:|-]+\|?\s*$/.test(line) && line.includes('-')
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim())
}

/** Reads `:---`, `:---:`, `---:` into per-column alignment. */
function parseAligns(separator: string): ('left' | 'center' | 'right')[] {
  return splitTableRow(separator).map((cell) => {
    const left = cell.startsWith(':')
    const right = cell.endsWith(':')
    if (left && right) return 'center'
    if (right) return 'right'
    return 'left'
  })
}

function indentOf(whitespace: string): number {
  return Math.min(3, Math.floor(whitespace.replace(/\t/g, '  ').length / 2))
}

/**
 * Splits a single line into paragraph / image blocks so images pasted into a
 * comment (markdown `![]()` or a raw `<img>` tag) actually render instead of
 * showing up as literal text.
 */
function pushLineWithImages(line: string, blocks: MarkdownBlock[]): void {
  const hasMarkdownImage = /!\[[^\]]*\]\(/.test(line)
  const hasHtmlImage = HTML_IMAGE_RE.test(line)
  if (!hasMarkdownImage && !hasHtmlImage) {
    // Soft line breaks inside a paragraph stay in one block (rendered with
    // pre-wrap), matching remark-breaks instead of adding paragraph gaps.
    const last = blocks[blocks.length - 1]
    if (last && last.type === 'paragraph') {
      last.text = `${last.text}\n${line.trim()}`
    } else {
      blocks.push({ type: 'paragraph', text: line.trim() })
    }
    return
  }

  MD_IMAGE_RE.lastIndex = 0
  let last = 0
  let matched = false
  let match: RegExpExecArray | null
  while ((match = MD_IMAGE_RE.exec(line)) !== null) {
    matched = true
    const before = line.slice(last, match.index).trim()
    if (before) blocks.push({ type: 'paragraph', text: before })
    blocks.push({ type: 'image', text: '', alt: match[1], src: match[2] })
    last = match.index + match[0].length
  }
  if (matched) {
    const rest = line.slice(last).trim()
    if (rest) blocks.push({ type: 'paragraph', text: rest })
    return
  }

  const htmlMatch = HTML_IMAGE_RE.exec(line)
  if (htmlMatch) {
    blocks.push({ type: 'image', text: '', src: htmlMatch[1] })
    return
  }
  blocks.push({ type: 'paragraph', text: line.trim() })
}

/**
 * Markdown splitter for issue descriptions and comments.
 *
 * Models the GFM features the desktop renderer supports (task lists, tables,
 * fenced code with a language hint, nested lists, blockquotes) while keeping
 * inline emphasis for render time.
 */
export function parseMarkdown(markdown: string): {
  blocks: MarkdownBlock[]
  headings: MarkdownHeading[]
} {
  const blocks: MarkdownBlock[] = []
  const headings: MarkdownHeading[] = []
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  let inCode = false
  let codeLines: string[] = []
  let codeLang = ''

  const flushCode = () => {
    blocks.push({ type: 'code', text: codeLines.join('\n'), lang: codeLang })
    codeLines = []
    codeLang = ''
  }

  let index = 0
  while (index < lines.length) {
    const rawLine = lines[index]
    const line = rawLine.replace(/\s+$/, '')

    const fence = FENCE_RE.exec(line)
    if (fence) {
      if (inCode) {
        inCode = false
        flushCode()
      } else {
        inCode = true
        codeLines = []
        codeLang = fence[1] || ''
      }
      index += 1
      continue
    }

    if (inCode) {
      codeLines.push(rawLine)
      index += 1
      continue
    }

    // Table: a header row followed by a separator row and data rows.
    if (isTableRow(line) && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      const headers = splitTableRow(line)
      const aligns = parseAligns(lines[index + 1])
      const rows: string[][] = []
      index += 2
      while (index < lines.length && isTableRow(lines[index])) {
        rows.push(splitTableRow(lines[index]))
        index += 1
      }
      blocks.push({ type: 'table', text: '', headers, aligns, rows })
      continue
    }

    if (!line.trim()) {
      if (blocks.length > 0 && blocks[blocks.length - 1]!.type !== 'space') {
        blocks.push({ type: 'space', text: '' })
      }
      index += 1
      continue
    }

    if (DIVIDER_RE.test(line)) {
      blocks.push({ type: 'divider', text: '' })
      index += 1
      continue
    }

    const heading = HEADING_RE.exec(line.trim())
    if (heading) {
      const level = heading[1].length
      const label = heading[2].trim()
      const id = `section-${headings.length}`
      headings.push({ id, level, label })
      blocks.push({ type: 'heading', text: label, level, id })
      index += 1
      continue
    }

    const task = TASK_RE.exec(line)
    if (task) {
      blocks.push({
        type: 'task',
        text: task[3].trim(),
        checked: task[2].toLowerCase() === 'x',
        indent: indentOf(task[1]),
      })
      index += 1
      continue
    }

    const list = LIST_RE.exec(line)
    if (list) {
      blocks.push({
        type: 'list',
        text: list[2].trim(),
        ordered: false,
        indent: indentOf(list[1]),
      })
      index += 1
      continue
    }

    const ordered = ORDERED_LIST_RE.exec(line)
    if (ordered) {
      blocks.push({
        type: 'list',
        text: ordered[3].trim(),
        ordered: true,
        marker: ordered[2],
        indent: indentOf(ordered[1]),
      })
      index += 1
      continue
    }

    const quote = QUOTE_RE.exec(line)
    if (quote) {
      const quoteLines = [quote[1]]
      while (index + 1 < lines.length) {
        const nextQuote = QUOTE_RE.exec(lines[index + 1])
        if (!nextQuote) break
        quoteLines.push(nextQuote[1])
        index += 1
      }
      blocks.push({ type: 'quote', text: quoteLines.join('\n').trim() })
      index += 1
      continue
    }

    pushLineWithImages(line, blocks)
    index += 1
  }

  if (inCode) flushCode()

  return { blocks, headings }
}
