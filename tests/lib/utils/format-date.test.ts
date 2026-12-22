import { formatDate, formatSightingTime, formatTime_HH_MM, parseTime24 } from '@/lib/utils/format-date'

describe('formatDate', () => {
  // Use a fixed date for predictable output
  const testDate = '2026-03-15'

  it('formats with "full" preset', () => {
    const result = formatDate(testDate, 'full')
    expect(result).toContain('15')
    expect(result).toContain('March')
    expect(result).toContain('2026')
  })

  it('formats with "short" preset', () => {
    const result = formatDate(testDate, 'short')
    expect(result).toContain('15')
    expect(result).toContain('Mar')
  })

  it('formats with "default" preset', () => {
    const result = formatDate(testDate, 'default')
    expect(result).toContain('15')
    expect(result).toContain('Mar')
    expect(result).toContain('2026')
  })

  it('formats with "compact" preset', () => {
    const result = formatDate(testDate, 'compact')
    expect(result).toContain('15')
    expect(result).toContain('Mar')
    expect(result).toContain('2026')
  })

  it('formats with "monthYear" preset', () => {
    const result = formatDate(testDate, 'monthYear')
    expect(result).toContain('Mar')
    expect(result).toContain('2026')
  })

  it('uses "default" preset when no preset specified', () => {
    const result = formatDate(testDate)
    expect(result).toContain('Mar')
    expect(result).toContain('2026')
  })

  it('accepts Date objects', () => {
    const result = formatDate(new Date('2026-03-15'), 'compact')
    expect(result).toContain('Mar')
    expect(result).toContain('2026')
  })

  it('accepts custom options overriding preset', () => {
    const result = formatDate(testDate, 'full', { day: 'numeric', month: 'numeric' })
    // Custom options should override the preset
    expect(result).toBeDefined()
  })

  it('handles ISO datetime strings', () => {
    const result = formatDate('2026-03-15T10:30:00Z', 'compact')
    expect(result).toContain('2026')
  })

  it('formats "minimal" preset (just locale default)', () => {
    const result = formatDate(testDate, 'minimal')
    expect(result).toBeDefined()
    expect(result.length).toBeGreaterThan(0)
  })
})

// en-SG devices showed AM/PM; a post-survey 09:00 was entered as 9 PM.
describe('parseTime24', () => {
  it.each([
    ['0930', '09:30'],
    ['930', '09:30'],
    ['9:30', '09:30'],
    ['21:05', '21:05'],
    ['00:00', '00:00'],
    ['23:59', '23:59'],
  ])('reads %s as %s', (text, expected) => {
    expect(parseTime24(text)).toBe(expected)
  })

  it.each(['24:00', '12:60', '', '9', 'ab:cd', '1:2:3'])('rejects %j', (text) => {
    expect(parseTime24(text)).toBeNull()
  })
})

describe('formatSightingTime', () => {
  it('prints the stored wall-clock time in 24-hour form', () => {
    const text = formatSightingTime('2026-12-22T21:05:00+00:00')
    expect(text).toContain('21:05')
    expect(text).toContain('22 Dec 2026')
    expect(text).not.toMatch(/pm/i)
  })
})

it('prints a time just after midnight as 00:05', () => {
  expect(formatTime_HH_MM(new Date(2026, 0, 1, 0, 5))).toBe('00:05')
})
