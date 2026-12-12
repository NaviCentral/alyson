import type { ReactNode } from 'react'

// The small part of markdown Claude is asked to write: paragraphs, lists, bold, italics, inline
// and fenced code, and links. Everything becomes React elements from plain text, never HTML, so
// nothing in a reply (or in a page it quotes) can inject markup. Only web links are made live,
// and they open in the browser (windows.ts sends https links there and keeps the window put).

const INLINE =
  /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*|__[^_\n]+?__)|(\[[^\]\n]+\]\(https?:\/\/[^)\s]+\))|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"*_])|(\*[^*\s](?:[^*\n]*[^*\s])?\*)/g

function Link({ href, children }: { href: string; children: ReactNode }): React.JSX.Element {
  // Only https opens in the browser; anything else is shown but not followed.
  if (!href.startsWith('https://')) return <span title={href}>{children}</span>
  return (
    <a href={href} target="_blank" rel="noreferrer" title={href}>
      {children}
    </a>
  )
}

function inline(text: string, key = 'i'): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let n = 0
  for (const m of text.matchAll(INLINE)) {
    const at = m.index
    if (at > last) out.push(text.slice(last, at))
    const k = `${key}-${n++}`
    const [whole, code, bold, link, url, italic] = m
    if (code) {
      out.push(<code key={k}>{code.slice(1, -1)}</code>)
    } else if (bold) {
      out.push(<strong key={k}>{inline(bold.slice(2, -2), k)}</strong>)
    } else if (link) {
      const split = link.lastIndexOf('](')
      out.push(
        <Link key={k} href={link.slice(split + 2, -1)}>
          {inline(link.slice(1, split), k)}
        </Link>
      )
    } else if (url) {
      out.push(
        <Link key={k} href={url}>
          {url.replace(/^https?:\/\/(www\.)?/, '')}
        </Link>
      )
    } else if (italic) {
      out.push(<em key={k}>{inline(italic.slice(1, -1), k)}</em>)
    } else {
      out.push(whole)
    }
    last = at + whole.length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

// Lines joined by single newlines keep their breaks: Claude writes short lines on purpose.
function lines(text: string, key: string): ReactNode[] {
  return text
    .split('\n')
    .flatMap((line, i) =>
      i
        ? [<br key={`${key}-br${i}`} />, ...inline(line, `${key}-${i}`)]
        : inline(line, `${key}-${i}`)
    )
}

const BULLET = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/

type Block =
  | { kind: 'p'; text: string }
  | { kind: 'heading'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'list'; ordered: boolean; start: number; items: { depth: number; text: string }[] }

function blocks(source: string): Block[] {
  const out: Block[] = []
  const src = source.replace(/\r\n?/g, '\n').split('\n')
  let para: string[] = []
  const endPara = (): void => {
    if (para.length) out.push({ kind: 'p', text: para.join('\n') })
    para = []
  }
  for (let i = 0; i < src.length; i++) {
    const line = src[i]
    if (/^\s*```/.test(line)) {
      endPara()
      const code: string[] = []
      while (++i < src.length && !/^\s*```/.test(src[i])) code.push(src[i])
      out.push({ kind: 'code', text: code.join('\n') })
      continue
    }
    if (!line.trim()) {
      endPara()
      continue
    }
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    if (heading) {
      endPara()
      out.push({ kind: 'heading', text: heading[1] })
      continue
    }
    // A table is not drawn as one; its rows are kept as written, in the code font, to line up.
    if (/^\s*\|.*\|\s*$/.test(line)) {
      endPara()
      const prev = out.at(-1)
      if (prev?.kind === 'code' && prev.text.startsWith('|')) prev.text += `\n${line.trim()}`
      else out.push({ kind: 'code', text: line.trim() })
      continue
    }
    const bullet = BULLET.exec(line)
    if (bullet) {
      endPara()
      const ordered = /\d/.test(bullet[2])
      const depth = Math.min(3, Math.floor(bullet[1].replace(/\t/g, '  ').length / 2))
      const prev = out.at(-1)
      if (prev?.kind === 'list' && (prev.ordered === ordered || depth > 0)) {
        prev.items.push({ depth, text: bullet[3] })
      } else {
        out.push({
          kind: 'list',
          ordered,
          start: ordered ? parseInt(bullet[2]) : 1,
          items: [{ depth, text: bullet[3] }]
        })
      }
      continue
    }
    const prev = out.at(-1)
    // An indented line after a list item continues it.
    if (!para.length && prev?.kind === 'list' && /^\s{2,}\S/.test(line)) {
      prev.items.at(-1)!.text += `\n${line.trim()}`
      continue
    }
    para.push(line)
  }
  endPara()
  return out
}

export function Markdown({ text }: { text: string }): React.JSX.Element {
  return (
    <div className="md">
      {blocks(text).map((block, i) => {
        const key = `b${i}`
        switch (block.kind) {
          case 'p':
            return <p key={key}>{lines(block.text, key)}</p>
          case 'heading':
            return (
              <p key={key} className="md-heading">
                <strong>{inline(block.text, key)}</strong>
              </p>
            )
          case 'code':
            return (
              <pre key={key}>
                <code>{block.text}</code>
              </pre>
            )
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul'
            return (
              <List key={key} start={block.ordered ? block.start : undefined}>
                {block.items.map((item, j) => (
                  <li key={j} className={item.depth ? `depth-${item.depth}` : undefined}>
                    {lines(item.text, `${key}-${j}`)}
                  </li>
                ))}
              </List>
            )
          }
        }
      })}
    </div>
  )
}
