import type { TeradocLetter } from '../letter-schema'

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const MARGIN_X = 64
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2
const TOP_Y = 780
const BOTTOM_Y = 64

const CP1252_SPECIAL: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91,
  0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98,
  0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
}

function pdfText(value: string) {
  return Array.from(value).map(character => {
    const point = character.codePointAt(0) || 0x3f
    let byte = CP1252_SPECIAL[point] ?? (point <= 0xff ? point : 0x3f)
    if (byte < 0x20 || byte === 0x7f) byte = 0x20
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) return `\\${String.fromCharCode(byte)}`
    return byte > 0x7e ? `\\${byte.toString(8).padStart(3, '0')}` : String.fromCharCode(byte)
  }).join('')
}

const HELVETICA_WIDTHS: Record<string, number> = {
  ' ': 278, '!': 278, '"': 355, '#': 556, '$': 556, '%': 889, '&': 667, "'": 191, '(': 333, ')': 333, '*': 389, '+': 584, ',': 278, '-': 333, '.': 278, '/': 278,
  '0': 556, '1': 556, '2': 556, '3': 556, '4': 556, '5': 556, '6': 556, '7': 556, '8': 556, '9': 556, ':': 278, ';': 278, '<': 584, '=': 584, '>': 584, '?': 556, '@': 1015,
  A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611,
  '[': 278, '\\': 278, ']': 278, '^': 469, _: 556, '`': 333, a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500,
  '{': 334, '|': 260, '}': 334, '~': 584, '•': 350, '–': 556, '—': 1000, '‘': 222, '’': 222, '“': 333, '”': 333, '…': 1000, '€': 556, '™': 980, '·': 278,
  'À': 667, 'Â': 667, 'Ä': 667, 'Ç': 722, 'È': 667, 'É': 667, 'Ê': 667, 'Ë': 667, 'Î': 278, 'Ï': 278, 'Ô': 778, 'Ö': 778, 'Ù': 722, 'Û': 722, 'Ü': 722,
  'à': 556, 'â': 556, 'ä': 556, 'ç': 500, 'è': 556, 'é': 556, 'ê': 556, 'ë': 556, 'î': 222, 'ï': 222, 'ô': 556, 'ö': 556, 'ù': 556, 'û': 556, 'ü': 556, 'ÿ': 500,
  'Œ': 1000, 'œ': 833, 'ß': 611,
}

function wrapLines(value: string, width: number, size: number) {
  const measure = (text: string) => Array.from(text).reduce((total, character) => total + (HELVETICA_WIDTHS[character] ?? 556), 0) * size / 1000
  const lines: string[] = []
  for (const paragraph of value.replace(/\r/g, '').split('\n')) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean)
    if (!words.length) { lines.push(''); continue }
    let line = ''
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word
      if (measure(candidate) <= width) { line = candidate; continue }
      if (line) { lines.push(line); line = '' }
      let chunk = ''
      for (const character of Array.from(word)) {
        if (chunk && measure(chunk + character) > width) { lines.push(chunk); chunk = character }
        else chunk += character
      }
      line = chunk
    }
    if (line) lines.push(line)
  }
  return lines
}

/** Lettre A4 sobre : expéditeur à droite, ville et date, destinataire, objet en gras, corps justifié à gauche. */
export function renderLetterPdf(letter: TeradocLetter): Buffer {
  const pages: string[][] = [[]]
  let pageIndex = 0
  let y = TOP_Y
  const push = (command: string) => pages[pageIndex].push(command)
  const text = (value: string, x: number, top: number, size = 10.5, bold = false, color = '0.12 0.14 0.18') => {
    push(`BT ${color} rg ${bold ? '/F2' : '/F1'} ${size} Tf 1 0 0 1 ${x.toFixed(2)} ${top.toFixed(2)} Tm (${pdfText(value)}) Tj ET`)
  }
  const rightText = (value: string, top: number, size = 10.5, bold = false, color = '0.12 0.14 0.18') => {
    const width = Array.from(value).reduce((total, character) => total + (HELVETICA_WIDTHS[character] ?? 556), 0) * size / 1000
    text(value, Math.max(MARGIN_X, PAGE_WIDTH - MARGIN_X - width), top, size, bold, color)
  }
  const ensure = (height: number) => {
    if (y - height >= BOTTOM_Y) return
    pages.push([]); pageIndex += 1; y = TOP_Y
  }
  const block = (value: string, { size = 10.5, bold = false, leading = 16, gapAfter = 10, color = '0.12 0.14 0.18', align = 'left' as 'left' | 'right' }) => {
    if (!value.trim()) return
    for (const lineText of wrapLines(value, CONTENT_WIDTH, size)) {
      ensure(leading)
      if (lineText) {
        if (align === 'right') rightText(lineText, y, size, bold, color)
        else text(lineText, MARGIN_X, y, size, bold, color)
      }
      y -= leading
    }
    y -= gapAfter
  }

  // En-tête : expéditeur aligné à droite (nom en gras sur la première ligne).
  const senderLines = letter.sender.split('\n').map(l => l.trim()).filter(Boolean)
  if (senderLines.length) {
    senderLines.forEach((lineText, index) => {
      const size = index === 0 ? 11.5 : 9.5
      for (const wrapped of wrapLines(lineText, CONTENT_WIDTH, size)) {
        ensure(15); rightText(wrapped, y, size, index === 0, index === 0 ? '0.12 0.14 0.18' : '0.35 0.39 0.45'); y -= size + 4
      }
    })
    y -= 22
  }
  const place = [letter.city, new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())].filter(Boolean).join(', le ')
  block(place, { size: 10.5, align: 'right', gapAfter: 26 })

  if (letter.recipient.trim()) {
    block(letter.recipient, { size: 10.5, leading: 15, gapAfter: 26 })
  }

  // Objet
  for (const lineText of wrapLines(letter.subject, CONTENT_WIDTH, 11)) {
    ensure(16); text(lineText, MARGIN_X, y, 11, true); y -= 16
  }
  y -= 24

  // Corps
  block(letter.body, { size: 10.8, leading: 16.5, gapAfter: 0 })

  const regularId = 3 + 2 * pages.length
  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>']
  objects.push(`<< /Type /Pages /Kids [${pages.map((_, index) => `${3 + 2 * index} 0 R`).join(' ')}] /Count ${pages.length} >>`)
  pages.forEach((commands, index) => {
    const pageId = 3 + 2 * index
    const contentId = pageId + 1
    const stream = commands.join('\n')
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${regularId} 0 R /F2 ${regularId + 1} 0 R >> >> /Contents ${contentId} 0 R >>`)
    objects.push(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`)
  })
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>')
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => { offsets[index + 1] = Buffer.byteLength(pdf, 'latin1'); pdf += `${index + 1} 0 obj\n${object}\nendobj\n` })
  const xref = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n `).join('\n')}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}
