/** Tells whether a comment to the end of the line starts at a position. */
export type StartsComment = (line: string, at: number) => boolean

/** Operands start here, and so do instructions. */
const TAB = 8
/** Where comments go if the program has no column of its own. */
const COMMENTS = 32

const expandTabs = (line: string) => {
  let out = ''
  for (const c of line) out += c === '\t' ? ' '.repeat(TAB - (out.length % TAB)) : c
  return out
}

/** Divides a line into code and comment, and tidies the spaces of the code. Null if it has a comment that can go on in the next line. */
function split(line: string, startsComment: StartsComment): { code: string; comment: string; column: number } | null {
  let code = ''
  // Wider gaps between data can be there to show groups.
  const data = /^\s*([\w.$\\@]+:\s*)*\./.test(line)
  for (let k = 0; k < line.length;) {
    // The number of a macro call, not a comment.
    if (line.startsWith('\\@', k)) { code += '\\@'; k += 2; continue }
    if (line.startsWith('/*', k)) return null
    if (startsComment(line, k)) return { code: code.trim(), comment: line.slice(k).trimEnd(), column: expandTabs(line.slice(0, k)).length }
    const c = line[k]
    if (c === '"') {
      let end = k + 1
      while (end < line.length && line[end] !== '"') end += line[end] === '\\' ? 2 : 1
      code += line.slice(k, end + 1)
      k = end + 1
    } else if (c === "'" && k + 1 < line.length) {
      const length = line[k + 1] === '\\' ? 3 : 2
      code += line.slice(k, k + length)
      k += length
      if (line[k] === "'") { code += "'"; k++ }
    } else if (/\s/.test(c)) {
      while (/\s/.test(line[k] ?? '')) k++
      if (line[k] !== ',') code += ' '
    } else if (c === ',') {
      const from = ++k
      while (/\s/.test(line[k] ?? '')) k++
      code += `,${data && k - from > 1 ? line.slice(from, k).replace(/\t/g, ' ') : ' '}`
    } else { code += c; k++ }
  }
  return { code: code.trim(), comment: '', column: 0 }
}

/** Divides code into a label, or the name before .req, and the rest. */
function parse(code: string): { head: string; rest: string } {
  const labels = /^(?:[\w.$\\@]+:\s*)*/.exec(code)![0].trimEnd()
  const rest = code.slice(labels.length).trim()
  // A name comes before .req, in the place of a label.
  const req = /^([\w.$]+) (\.req .*)$/i.exec(rest)
  return req && !labels ? { head: req[1], rest: req[2] } : { head: labels, rest }
}

/** Puts labels, instructions and operands in columns. */
function layout({ head, rest }: { head: string; rest: string }, width: number): string {
  // An assignment such as SIZE = 4 has no instruction.
  if (!rest || /^[\w.$]+ ?=/.test(rest)) return [head, rest].filter(Boolean).join(' ')
  const [, op, operands] = /^(\S+) ?(.*)$/.exec(rest)!
  const start = head ? `${head} `.padEnd(width) : ' '.repeat(TAB)
  return start + (operands ? `${op} `.padEnd(TAB) + operands : op)
}

/** Lays out a program in columns. Every line stays where it is, and its meaning does not change. */
export function format(source: string, startsComment: StartsComment): string {
  const lines = source.split('\n').map((raw) => raw.replace(/\r$/, ''))
  let open = false
  const parts = lines.map((line) => {
    // Lines with /* */ are left as they are.
    if (open) { if (line.includes('*/')) open = line.lastIndexOf('/*') > line.lastIndexOf('*/'); return null }
    const p = split(line, startsComment)
    if (!p) open = line.lastIndexOf('/*') + 1 >= line.lastIndexOf('*/')
    return p
  })
  const code = parts.map((p) => (p?.code ? parse(p.code) : null))
  // Lines in a row that all have a label line up, if the labels are not too long.
  const width = code.map(() => TAB)
  for (let k = 0; k < code.length; k++) {
    let end = k
    while (code[end]?.head && code[end]!.rest) end++
    if (end - k < 2) continue
    const longest = Math.max(...code.slice(k, end).map((c) => c!.head.length + 1))
    if (longest <= 2 * TAB) width.fill(Math.max(TAB, longest), k, end)
    k = end
  }
  const texts = code.map((c, k) => (c ? layout(c, width[k]) : ''))
  /** Where a comment goes beside code. After long code it is further to the right. */
  const place = (text: string, column: number) => Math.max(column, Math.ceil((text.length + 1) / TAB) * TAB)
  // If most comments are lined up at another column already, that one is kept.
  const beside = parts.flatMap((p, k) => (p?.comment && texts[k] ? [{ text: texts[k], column: p.column }] : []))
  const column = [COMMENTS, 24, 40, 48, 56, 64].find((c) => 2 * beside.filter((x) => x.column === place(x.text, c)).length > beside.length) ?? COMMENTS
  return lines.map((line, k) => {
    const p = parts[k]
    if (!p) return line
    const text = texts[k]
    if (!p.comment) return text
    // A comment on its own goes to the start, above the instructions, or below the comments beside them.
    if (!text) return ' '.repeat(p.column === 0 ? 0 : p.column < 20 ? TAB : column) + p.comment
    return text.padEnd(place(text, column)) + p.comment
  }).join('\n')
}

/** The changes from one text to another with as many lines, each as small as possible, so that marks and the cursor stay in place. */
export function lineChanges(from: string, to: string): { from: number; to: number; insert: string }[] {
  const target = to.split('\n')
  const out: { from: number; to: number; insert: string }[] = []
  let at = 0
  from.split('\n').forEach((a, k) => {
    const b = target[k]
    if (a !== b) {
      let start = 0
      while (start < a.length && a[start] === b[start]) start++
      let end = 0
      while (end < Math.min(a.length, b.length) - start && a.at(-1 - end) === b.at(-1 - end)) end++
      out.push({ from: at + start, to: at + a.length - end, insert: b.slice(start, b.length - end) })
    }
    at += a.length + 1
  })
  return out
}
