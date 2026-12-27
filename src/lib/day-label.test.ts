import { describe, expect, it } from 'vitest'
import { formatClockTime, formatDayLabel, formatDayOnly, formatListDay } from './day-label'

// Référence : samedi 27 décembre 2026 vers 15h UTC (= 16h à Libreville).
const NOW = new Date('2026-12-27T15:00:00Z')

describe('day-label — mention du jour + heure (heure de Libreville)', () => {
  it('aujourd’hui → heure seule (« HH:MM »)', () => {
    expect(formatDayLabel('2026-12-27 13:09:31', NOW)).toBe('14:09')
    expect(formatDayLabel('2026-12-27T13:09:31Z', NOW)).toBe('14:09')
  })

  it('hier → « Hier à HH:MM »', () => {
    expect(formatDayLabel('2026-12-26 14:32:00', NOW)).toBe('Hier à 15:32')
    expect(formatDayLabel('2026-12-26 22:15:00', NOW)).toBe('Hier à 23:15')
  })

  it('avant-hier → « Avant-hier à HH:MM »', () => {
    expect(formatDayLabel('2026-12-25 18:54:57', NOW)).toBe('Avant-hier à 19:54')
  })

  it('au-delà → date en dur « 19/12/2026 à 19:05 »', () => {
    expect(formatDayLabel('2026-12-19 18:05:00', NOW)).toBe('19/12/2026 à 19:05')
    expect(formatDayLabel('2026-12-20 20:48:11', NOW)).toBe('20/12/2026 à 21:48')
    expect(formatDayLabel('2026-01-05 08:00:00', NOW)).toBe('05/01/2026 à 09:00')
  })

  it('le passage de minuit se fait en heure de Libreville, pas en UTC', () => {
    // 23:30 UTC le 26 = 00:30 le 27 à Libreville → heure seule.
    expect(formatDayLabel('2026-12-26 23:30:00', NOW)).toBe('00:30')
    // 22:59 UTC le 26 = 23:59 le 26 à Libreville → « Hier ».
    expect(formatDayLabel('2026-12-26 22:59:00', NOW)).toBe('Hier à 23:59')
  })

  it('date invalide ou vide → chaîne vide', () => {
    expect(formatDayLabel('', NOW)).toBe('')
    expect(formatDayLabel('pas une date', NOW)).toBe('')
  })

  it('variantes : heure seule et jour seul', () => {
    expect(formatClockTime('2026-12-19 18:05:00')).toBe('19:05')
    expect(formatDayOnly('2026-12-27 13:09:31', NOW)).toBe('')
    expect(formatDayOnly('2026-12-26 14:32:00', NOW)).toBe('Hier')
    expect(formatDayOnly('2026-12-25 18:54:57', NOW)).toBe('Avant-hier')
    expect(formatDayOnly('2026-12-19 18:05:00', NOW)).toBe('19/12/2026')
  })

  it('liste des conversations : heure aujourd’hui, Hier/Date sans heure au-delà', () => {
    expect(formatListDay('2026-12-27 13:09:31', NOW)).toBe('14:09')
    expect(formatListDay('2026-12-26 14:32:00', NOW)).toBe('Hier')
    expect(formatListDay('2026-12-25 18:54:57', NOW)).toBe('Avant-hier')
    expect(formatListDay('2026-12-24 09:15:00', NOW)).toBe('24/12/2026')
    expect(formatListDay('2026-12-19 18:05:00', NOW)).toBe('19/12/2026')
    expect(formatListDay('', NOW)).toBe('')
  })
})
