import * as fs from 'node:fs'
import * as path from 'node:path'
import * as zlib from 'node:zlib'
import type { TeradocLetter } from '../letter-schema'
import { isSignatureEmpty, signatureToPdfPath } from '../../../lib/signature-strokes'

/**
 * Rendu fidèle du modèle « Modele lettre » (A4, Times/Tinos 13 pt) :
 * expéditeur en haut à gauche, ville + date à droite sur la même ligne, destinataire aligné à droite,
 * objet et corps alignés à gauche avec marges 70,8 pt, interligne 16,1 pt, nom de signature en bas à droite.
 */

// Géométrie officielle du modèle de lettre Teradoc (docs/reference/teradoc-lettre-modele-officiel.json) :
// A4, marges 70,8 pt, Tinos 13 pt, interligne 16,15 pt. Ne pas modifier sans la référence.
const PAGE_WIDTH = 595.32
const PAGE_HEIGHT = 841.92
const MARGIN_X = 70.8
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2
const TOP_Y = 759
const BOTTOM_Y = 70
const FONT_SIZE = 13
const LEADING = 16.15
/** Alignement horizontale du « A » du destinataire sur le début de la ligne « lieu et date ». */
const RECIPIENT_X = 327.6

export type Run = { text: string; bold: boolean; italic: boolean }
type FontKey = 'regular' | 'bold' | 'italic' | 'bolditalic'

const FONT_FILES: Record<FontKey, string> = {
  regular: 'tinos-400.ttf',
  bold: 'tinos-700.ttf',
  italic: 'tinos-400i.ttf',
  bolditalic: 'tinos-700i.ttf',
}

const CP1252: Record<number, number> = {
  0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87,
  0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91,
  0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98,
  0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f,
}

function toPdfText(value: string) {
  return Array.from(value).map(character => {
    const code = character.codePointAt(0) || 0x3f
    const byte = CP1252[code] ?? (code >= 32 && code <= 0xff ? code : 0x3f)
    if (byte < 0x20 || byte === 0x7f) return ' '
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) return `\\${String.fromCharCode(byte)}`
    return byte > 0x7e ? `\\${byte.toString(8).padStart(3, '0')}` : String.fromCharCode(byte)
  }).join('')
}

type FontMetrics = { widths: Record<number, number>; ascent: number; descent: number }

let metricsCache: Record<FontKey, FontMetrics> | null = null
function loadMetrics(): Record<FontKey, FontMetrics> {
  if (metricsCache) return metricsCache
  const dir = path.join(process.cwd(), 'public', 'fonts')
  const result = {} as Record<FontKey, FontMetrics>
  for (const key of Object.keys(FONT_FILES) as FontKey[]) {
    const buffer = fs.readFileSync(path.join(dir, FONT_FILES[key]))
    const tables: Record<string, { offset: number; length: number }> = {}
    const numTables = buffer.readUInt16BE(4)
    for (let i = 0; i < numTables; i++) {
      const pos = 12 + i * 16
      tables[buffer.toString('latin1', pos, pos + 4)] = { offset: buffer.readUInt32BE(pos + 8), length: buffer.readUInt32BE(pos + 12) }
    }
    const unitsPerEm = buffer.readUInt16BE(tables.head.offset + 18)
    const ascent = buffer.readInt16BE(tables.hhea.offset + 4) / unitsPerEm * 1000
    const descent = buffer.readInt16BE(tables.hhea.offset + 6) / unitsPerEm * 1000
    const numHMetrics = buffer.readUInt16BE(tables.hhea.offset + 34)
    const cmap: Record<number, number> = {}
    const cmapBase = tables.cmap.offset
    const subCount = buffer.readUInt16BE(cmapBase + 2)
    let format4 = 0
    let format12 = 0
    for (let i = 0; i < subCount; i++) {
      const record = cmapBase + 4 + i * 8
      const platform = buffer.readUInt16BE(record)
      const offset = buffer.readUInt32BE(record + 4) + cmapBase
      const format = buffer.readUInt16BE(offset)
      if (format === 12) format12 = offset
      else if (format === 4 && platform === 3) format4 = offset
      else if (format === 4 && !format4) format4 = offset
    }
    if (format4) {
      const segX2 = buffer.readUInt16BE(format4 + 6)
      const endCodes = format4 + 14
      const startCodes = endCodes + segX2 + 2
      const idDeltas = startCodes + segX2
      const idRange = idDeltas + segX2
      for (let seg = 0; seg < segX2 / 2; seg++) {
        const end = buffer.readUInt16BE(endCodes + seg * 2)
        const start = buffer.readUInt16BE(startCodes + seg * 2)
        const delta = buffer.readInt16BE(idDeltas + seg * 2)
        const rangeOffset = buffer.readUInt16BE(idRange + seg * 2)
        for (let code = start; code <= end && code <= 0xffff; code++) {
          if (code === 0xffff) continue
          let glyph: number
          if (!rangeOffset) glyph = (code + delta) & 0xffff
          else {
            const glyphPos = idRange + seg * 2 + rangeOffset + (code - start) * 2
            const glyphIndex = buffer.readUInt16BE(glyphPos)
            glyph = glyphIndex ? (glyphIndex + delta) & 0xffff : 0
          }
          if (glyph) cmap[code] = glyph
        }
      }
    } else if (format12) {
      const groups = buffer.readUInt32BE(format12 + 12)
      for (let i = 0; i < groups; i++) {
        const base = format12 + 16 + i * 12
        const start = buffer.readUInt32BE(base)
        const end = buffer.readUInt32BE(base + 4)
        const glyph = buffer.readUInt32BE(base + 8)
        for (let code = start; code <= end && code <= 0xffff; code++) cmap[code] = glyph + (code - start)
      }
    }
    const widths: Record<number, number> = {}
    for (let byte = 32; byte < 256; byte++) {
      const glyph = cmap[byte] ?? 0
      const index = Math.min(glyph, numHMetrics - 1)
      const width = buffer.readUInt16BE(tables.hmtx.offset + index * 4)
      widths[byte] = width / unitsPerEm * 1000
    }
    result[key] = { widths, ascent, descent }
  }
  metricsCache = result
  return result
}

const fontChoice = (bold: boolean, italic: boolean): FontKey => bold && italic ? 'bolditalic' : bold ? 'bold' : italic ? 'italic' : 'regular'
const winAnsiByte = (character: string) => {
  const code = character.codePointAt(0) || 0x3f
  return CP1252[code] ?? (code >= 32 && code <= 0xff ? code : 0x3f)
}

function measureRuns(runs: Run[], size: number) {
  const metrics = loadMetrics()
  return runs.reduce((total, run) => {
    const widths = metrics[fontChoice(run.bold, run.italic)].widths
    let runWidth = 0
    for (const character of run.text) runWidth += widths[winAnsiByte(character)] ?? 556
    return total + runWidth * size / 1000
  }, 0)
}

/** Transforme **gras**, *italique* et ***gras italique*** en segments stylés. */
export function parseRuns(value: string): Run[] {
  const runs: Run[] = []
  const pattern = /\*\*\*([^*]+)\*\*\*|\*\*([^*]+)\*\*|\*([^*\n]+)\*/g
  let last = 0
  for (const match of Array.from(value.matchAll(pattern))) {
    const start = match.index ?? 0
    if (start > last) runs.push({ text: value.slice(last, start), bold: false, italic: false })
    if (match[1] !== undefined) runs.push({ text: match[1], bold: true, italic: true })
    else if (match[2] !== undefined) runs.push({ text: match[2], bold: true, italic: false })
    else runs.push({ text: match[3], bold: false, italic: true })
    last = start + match[0].length
  }
  if (last < value.length) runs.push({ text: value.slice(last), bold: false, italic: false })
  return runs
}

const wrapRuns = (runs: Run[], width: number, size: number) => {
  const lines: Run[][] = [[]]
  const current = () => lines[lines.length - 1]
  let used = 0
  const epsilon = 0.001
  const append = (run: Run, text: string) => {
    const last = current()[current().length - 1]
    if (last && last.bold === run.bold && last.italic === run.italic) last.text += text
    else current().push({ ...run, text })
  }
  const newLine = () => { lines.push([]); used = 0 }
  for (const run of runs) {
    // Découpage en tokens (mot / suites d'espaces) : chaque espace saisi est un caractère qui
    // décale le texte vers la droite, exactement comme une lettre.
    const pieces = run.text.split(/(\s+)/).filter(piece => piece.length > 0)
    for (const rawPiece of pieces) {
      if (!rawPiece.trim()) {
        // Chaque espace avance le curseur ; s'il dépasse la ligne, il passe à la ligne suivante.
        for (const character of Array.from(rawPiece).filter(c => c !== '\n')) {
          const charWidth = measureRuns([{ ...run, text: character }], size)
          if (used + charWidth > width + epsilon && current().length) newLine()
          append(run, character); used += charWidth
        }
        continue
      }
      const pieceWidth = measureRuns([{ ...run, text: rawPiece }], size)
      if (used + pieceWidth <= width + epsilon) { append(run, rawPiece); used += pieceWidth; continue }
      if (current().length) newLine()
      // Mot trop long pour une ligne complète : coupe caractère par caractère.
      let rest = rawPiece
      while (rest) {
        let take = ''
        for (const character of rest) {
          const candidate = take + character
          if (measureRuns([{ ...run, text: candidate }], size) > width + epsilon && take) break
          take = candidate
        }
        append(run, take); used += measureRuns([{ ...run, text: take }], size)
        rest = rest.slice(take.length)
        if (rest) newLine()
      }
    }
  }
  return lines.filter(line => line.some(run => run.text.length > 0))
}

const dateFormatter = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' })

/** Lettre A4 au modèle fourni : Tinos (Times) 13 pt, interligne 16,15 pt, marges 70,8 pt. */
export function renderLetterPdf(letter: TeradocLetter): Buffer {
  const pages: string[][] = [[]]
  let pageIndex = 0
  let y = TOP_Y
  const push = (command: string) => pages[pageIndex].push(command)
  const ensure = (height: number) => {
    if (y - height >= BOTTOM_Y) return
    pages.push([]); pageIndex += 1; y = TOP_Y
  }
  const emitRuns = (runs: Run[], top: number, align: 'left' | 'right') => {
    const totalWidth = measureRuns(runs, FONT_SIZE)
    let x = align === 'right' ? PAGE_WIDTH - MARGIN_X - totalWidth : MARGIN_X
    for (const run of runs) {
      if (run.text) push(`BT 0 0 0 rg /${fontChoice(run.bold, run.italic) === 'regular' ? 'F1' : fontChoice(run.bold, run.italic) === 'bold' ? 'F2' : fontChoice(run.bold, run.italic) === 'italic' ? 'F3' : 'F4'} ${FONT_SIZE.toFixed(2)} Tf 1 0 0 1 ${x.toFixed(2)} ${top.toFixed(2)} Tm (${toPdfText(run.text)}) Tj ET`)
      x += measureRuns([run], FONT_SIZE)
    }
    return x
  }
  const emitLine = (runs: Run[], top: number, align: 'left' | 'right' = 'left') => { ensure(LEADING); emitRuns(runs, top, align); y -= LEADING }

  // Chaque retour à la ligne saisi dans un champ produit une ligne correspondante dans le document
  // (une ligne vide = un espace vertical, ce qui permet d'aérer librement chaque bloc).
  const lines = (value: string) => value.replace(/\r\n?/g, '\n').split('\n')
  const emitBlankLines = (count: number) => { for (let i = 0; i < count; i++) { ensure(LEADING); y -= LEADING } }
  const emitFieldLines = (value: string, align: 'left' | 'right' = 'left', linkLast = false) => {
    const source = lines(value)
    const lastNonEmpty = source.reduce((index, line, current) => line.trim() ? current : index, -1)
    source.forEach((line, index) => {
      if (!line.trim()) { ensure(LEADING); y -= LEADING; return }
      const isLink = linkLast && index === lastNonEmpty && (/@/.test(line) || /https?:\/\//.test(line))
      const baseline = y
      for (const wrapped of wrapRuns([{ text: line, bold: false, italic: false }], CONTENT_WIDTH, FONT_SIZE)) {
        const wrappedBaseline = y
        emitLine(wrapped, y, align)
        if (isLink) {
          const fullWidth = measureRuns(wrapped, FONT_SIZE)
          const leadingText = wrapped.map(run => run.text).join('').match(/^\s*/)?.[0] || ''
          const indent = measureRuns([{ text: leadingText, bold: false, italic: false }], FONT_SIZE)
          const trimmedWidth = fullWidth - indent - measureRuns([{ text: (wrapped.map(run => run.text).join('').match(/\s*$/) || [''])[0], bold: false, italic: false }], FONT_SIZE)
          const startX = align === 'right' ? PAGE_WIDTH - MARGIN_X - fullWidth + indent : MARGIN_X + indent
          push(`0.02 0.39 0.76 RG 0.65 w ${startX.toFixed(2)} ${(wrappedBaseline - 1.6).toFixed(2)} m ${(startX + trimmedWidth + 0.6).toFixed(2)} ${(wrappedBaseline - 1.6).toFixed(2)} l S`)
        }
      }
      void baseline
    })
  }

  // 1. Expéditeur (gauche) et ligne « lieu et date » (droite) sur la même ligne de base.
  //    La ligne est saisie librement par l'utilisateur ; à défaut on compose « Ville le date du jour ».
  const city = letter.city.trim()
  const customPlaceDate = (letter.placeDate || '').trim()
  const placeDate = customPlaceDate || (city ? `${city} le ${dateFormatter.format(new Date())}` : '')
  const headerTop = y
  emitFieldLines(letter.sender, 'left', true)
  const afterSenderY = y
  y = headerTop
  if (placeDate) emitRuns([{ text: placeDate, bold: false, italic: false }], headerTop, 'right')
  y = afterSenderY - 8.0
  // Début de la ligne « lieu et date » (texte aligné à droite) : le « A » du destinataire
  // s'aligne horizontalement sur ce début, comme demandé.
  const placeDateStartX = placeDate ? PAGE_WIDTH - MARGIN_X - measureRuns([{ text: placeDate, bold: false, italic: false }], FONT_SIZE) : null

  // (écart expéditeur → destinataire : 1,5 interligne comme sur le modèle : 24,1 pt sous la dernière ligne)
  // 2. Destinataire : reproduit exactement la disposition du modèle de référence.
  //    La première ligne (« A ») se place à 68 pt à gauche de la marge droite (x = 456,82 pt sur A4),
  //    et les lignes suivantes démarrent au même x que sur le modèle (327,6 pt), alignées à gauche.
  if (letter.recipient.trim()) {
    const recipientLines = lines(letter.recipient)
    const MODEL_RECIPIENT_X = RECIPIENT_X
    // Le « A » s'aligne horizontalement sur le début de la ligne « lieu et date » (défaut : 456,82 pt,
    // l'emplacement du modèle de référence quand aucune ligne n'est saisie). Pour une ligne très
    // longue, on ne descend pas à gauche du début du bloc destinataire (327,6 pt) afin d'éviter
    // que le « A » ne se retrouve hors du bloc.
    const MODEL_FIRST_LINE_X = placeDateStartX !== null ? Math.max(placeDateStartX, MODEL_RECIPIENT_X) : 456.82
    // La largeur disponible du bloc destinataire s'arrête à la marge droite (524,52 pt) :
    // toute ligne plus longue revient à la ligne suivante.
    const RECIPIENT_RIGHT_X = PAGE_WIDTH - MARGIN_X
    const recipientWidth = RECIPIENT_RIGHT_X - MODEL_RECIPIENT_X
    const firstNonEmpty = recipientLines.findIndex(line => line.trim().length > 0)
    const emitRecipientLine = (text: string, x: number, width: number) => {
      for (const wrapped of wrapRuns([{ text, bold: false, italic: false }], width, FONT_SIZE)) {
        ensure(LEADING)
        const joined = wrapped.map(run => run.text).join('')
        push(`BT 0 0 0 rg /F1 ${FONT_SIZE.toFixed(2)} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${toPdfText(joined)}) Tj ET`)
        y -= LEADING
      }
    }
    recipientLines.forEach((line, index) => {
      if (!line.trim()) { ensure(LEADING); y -= LEADING; return }
      if (index === firstNonEmpty && (line.trim() === 'A' || /^A\b/.test(line))) {
        // « A » à l'emplacement exact du modèle (x = 456,82 pt). Le reste éventuel de la ligne
        // poursuit en dessous, aligné comme les autres lignes (x = 327,6 pt), sans dépasser la marge.
        const trimmed = line.trim()
        // Le « A » est posé seul à l'emplacement du modèle ; tout le texte qui le suit sur la même
        // ligne saisie (ex. « A Monsieur le Directeur… ») reprend en dessous, aligné sur les autres
        // lignes du destinataire, et se replie à la marge droite si nécessaire.
        ensure(LEADING)
        push(`BT 0 0 0 rg /F1 ${FONT_SIZE.toFixed(2)} Tf 1 0 0 1 ${MODEL_FIRST_LINE_X.toFixed(2)} ${y.toFixed(2)} Tm (A) Tj ET`)
        y -= LEADING
        const rest = trimmed === 'A' ? '' : trimmed.slice(1).trimStart()
        if (rest) emitRecipientLine(rest, MODEL_RECIPIENT_X, recipientWidth)
        return
      }
      emitRecipientLine(line, MODEL_RECIPIENT_X, recipientWidth)
    })
    y -= 32.1
  }

  // 3. Objet (aligné à gauche, sans gras imposé : la mise en forme suit la saisie).
  //    « Objet : » n'est préfixé qu'une fois, sur la première ligne non vide ; les retours à la ligne
  //    saisis dans le champ produisent des lignes supplémentaires (une ligne vide = un espace).
  let subjectPrefixed = false
  for (const line of lines(letter.subject)) {
    if (!line.trim()) { ensure(LEADING); y -= LEADING; continue }
    const content = subjectPrefixed ? line : `Objet : ${line}`
    subjectPrefixed = true
    for (const lineRuns of wrapRuns(parseRuns(content), CONTENT_WIDTH, FONT_SIZE)) emitLine(lineRuns, y)
  }
  y -= 8.1

  // 4. Corps : chaque ligne saisie est une ligne ; une ligne vide crée un espace vertical.
  const bodyLines = lines(letter.body)
  for (const line of bodyLines) {
    if (!line.trim()) { ensure(LEADING); y -= LEADING; continue }
    for (const lineRuns of wrapRuns(parseRuns(line), CONTENT_WIDTH, FONT_SIZE)) emitLine(lineRuns, y)
  }

  // 5. Nom de signature + signature manuscrite : bloc aligné à DROITE en bas de page.
  //    Le nom est inscrit à droite ; la signature manuscrite est placée SOUS le nom, CENTRÉE
  //    horizontalement sur ce nom (milieu du nom = milieu de la signature), large et libre
  //    (elle occupe toute sa largeur naturelle, sans compression).
  const rawSignature = (letter.signatureName || letter.title || '').replace(/\r\n?/g, '\n')
  const hasName = Boolean(rawSignature.trim())
  // Signature manuscrite désactivée pour le moment : même si une lettre ancienne en contient
  // une, elle n'est pas tracée dans le PDF tant que SIGNATURE_ENABLED n'est pas activé.
  const SIGNATURE_ENABLED = false
  const hasSignature = SIGNATURE_ENABLED && !isSignatureEmpty(letter.signature)
  const SIGNATURE_FONT_SIZE = FONT_SIZE
  /** Cadre de la signature : large et libre (220 pt de large × 86 pt de haut). */
  const SIGNATURE_BOX_WIDTH = 220
  const SIGNATURE_BOX_HEIGHT = 86
  const SIGNATURE_BOX_PADDING = 6
  const nameWidth = hasName
    ? Math.max(...rawSignature.split('\n').map(line => measureRuns([{ text: line, bold: false, italic: false }], SIGNATURE_FONT_SIZE)).concat([0]))
    : 0
  if (hasName || hasSignature) {
    const needed = (hasName ? rawSignature.split('\n').length * LEADING : 0) + (hasSignature ? SIGNATURE_BOX_HEIGHT + SIGNATURE_BOX_PADDING : 0)
    y -= 40.3
    if (y - needed < BOTTOM_Y) y = BOTTOM_Y + needed
    const rightLimit = PAGE_WIDTH - MARGIN_X
    if (hasSignature) {
      // Signature manuscrite LARGE et CENTRÉE horizontalement sous le nom (milieu de la signature =
      // milieu du nom). Sans nom, elle s'aligne à droite comme le nom du modèle.
      const boxWidth = Math.min(SIGNATURE_BOX_WIDTH, CONTENT_WIDTH)
      const naturalNameCenter = rightLimit - nameWidth / 2
      // Le milieu du bloc est ramené dans les marges pour que la signature (220 pt) reste dans la
      // page ; le nom suit le même axe : nom et signature partagent exactement le même centre.
      const blockCenterX = hasName
        ? Math.min(Math.max(naturalNameCenter, MARGIN_X + boxWidth / 2), rightLimit - boxWidth / 2)
        : rightLimit - boxWidth / 2
      if (hasName) {
        // Nom centré sur le même axe que la signature (bord droit du nom = centre + moitié du nom).
        const nameRightX = blockCenterX + nameWidth / 2
        for (const line of rawSignature.split('\n')) {
          if (!line.trim()) { ensure(LEADING); y -= LEADING; continue }
          for (const lineRuns of wrapRuns([{ text: line, bold: false, italic: false }], CONTENT_WIDTH, SIGNATURE_FONT_SIZE)) {
            ensure(LEADING)
            const width = measureRuns(lineRuns, SIGNATURE_FONT_SIZE)
            const x = Math.max(MARGIN_X, nameRightX - width)
            push(`BT 0 0 0 rg /F1 ${FONT_SIZE.toFixed(2)} Tf 1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${toPdfText(lineRuns.map(run => run.text).join(''))}) Tj ET`)
            y -= LEADING
          }
        }
      }
      const boxX = blockCenterX - boxWidth / 2
      const boxHeight = SIGNATURE_BOX_HEIGHT
      let boxY = y - boxHeight - SIGNATURE_BOX_PADDING
      if (boxY < BOTTOM_Y) boxY = BOTTOM_Y
      const path = signatureToPdfPath(letter.signature!, { x: boxX, y: boxY, width: boxWidth, height: boxHeight })
      // Le tracé est en plus DÉLIMITÉ par le cadre (clip) : aucun trait ne peut sortir de la zone
      // sous le nom, même avec un tracé inhabituel.
      if (path.length) push(`q ${boxX.toFixed(2)} ${boxY.toFixed(2)} ${boxWidth.toFixed(2)} ${boxHeight.toFixed(2)} re W n 0 0 0 RG 1.5 w 1 J 1 j\n${path.join('\n')}\nS Q`)
      y = boxY
    } else if (hasName) {
      for (const line of rawSignature.split('\n')) {
        if (!line.trim()) { ensure(LEADING); y -= LEADING; continue }
        for (const lineRuns of wrapRuns([{ text: line, bold: false, italic: false }], CONTENT_WIDTH, SIGNATURE_FONT_SIZE)) emitLine(lineRuns, y, 'right')
      }
    }
  }

  // Documentation PDF : polices TrueType embarquées (Tinos = métriques Times New Roman).
  const fontKeys: FontKey[] = ['regular', 'italic', 'bold', 'bolditalic']
  const metrics = loadMetrics()
  const dir = path.join(process.cwd(), 'public', 'fonts')
  const pageCount = pages.length
  const firstFontId = 3 + 2 * pageCount
  const objects: string[] = ['<< /Type /Catalog /Pages 2 0 R >>']
  objects.push(`<< /Type /Pages /Kids [${pages.map((_, index) => `${3 + 2 * index} 0 R`).join(' ')}] /Count ${pageCount} >>`)
  pages.forEach((commands, index) => {
    const pageId = 3 + 2 * index
    const stream = commands.join('\n')
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 ${firstFontId} 0 R /F2 ${firstFontId + 2} 0 R /F3 ${firstFontId + 1} 0 R /F4 ${firstFontId + 3} 0 R >> >> /Contents ${pageId + 1} 0 R >>`)
    objects.push(`<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`)
  })
  fontKeys.forEach((key, index) => {
    const widths = Array.from({ length: 224 }, (_, offset) => Math.round(metrics[key].widths[offset + 32] ?? 500)).join(' ')
    objects.push(`<< /Type /Font /Subtype /TrueType /BaseFont /Tinos-${key} /FirstChar 32 /LastChar 255 /Encoding /WinAnsiEncoding /FontDescriptor ${firstFontId + 4 + index} 0 R /Widths [${widths}] >>`)
  })
  fontKeys.forEach((key, index) => {
    const m = metrics[key]
    objects.push(`<< /Type /FontDescriptor /FontName /Tinos-${key} /Flags 2 /FontBBox [-568 -307 2046 1036] /ItalicAngle ${key.includes('italic') ? -15 : 0} /Ascent ${Math.round(m.ascent)} /Descent ${Math.round(m.descent)} /CapHeight 700 /StemV 80 /FontFile2 ${firstFontId + 8 + index} 0 R >>`)
  })
  fontKeys.forEach(key => {
    const raw = fs.readFileSync(path.join(dir, FONT_FILES[key]))
    const compressed = zlib.deflateSync(raw)
    objects.push(`<< /Length ${compressed.byteLength} /Length1 ${raw.byteLength} /Filter /FlateDecode >>\nstream\n${compressed.toString('latin1')}\nendstream`)
  })
  let pdf = '%PDF-1.5\n'
  const offsets = [0]
  objects.forEach((object, index) => { offsets[index + 1] = Buffer.byteLength(pdf, 'latin1'); pdf += `${index + 1} 0 obj\n${object}\nendobj\n` })
  const xref = Buffer.byteLength(pdf, 'latin1')
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n `).join('\n')}\ntrailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}
