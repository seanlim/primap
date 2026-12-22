'use client'

import { useState } from 'react'
import { parseTime24 } from '@/lib/utils/format-date'

interface TimeInputProps {
  id?: string
  value: string
  onChange: (time: string) => void
  className?: string
}

/** A 24-hour `HH:MM` text field; native time inputs follow the device locale and show AM/PM. */
export function TimeInput({ id, value, onChange, className }: TimeInputProps) {
  const [text, setText] = useState(value)
  const [invalid, setInvalid] = useState(false)
  const [syncedValue, setSyncedValue] = useState(value)

  if (value !== syncedValue) {
    setSyncedValue(value)
    if (parseTime24(text) !== value) setText(value)
  }

  const handleChange = (raw: string) => {
    let next = raw.replace(/[^\d:]/g, '').slice(0, 5)
    if (next.length > text.length && /^\d{2}$/.test(next) && Number(next) <= 23) next += ':'
    setText(next)
    setInvalid(false)
    const parsed = parseTime24(next)
    if (parsed) onChange(parsed)
    else if (next === '') onChange('')
  }

  const handleBlur = () => {
    if (!text) return
    const parsed = parseTime24(text)
    if (parsed) setText(parsed)
    else setInvalid(true)
  }

  return (
    <>
      <input
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="HH:MM"
        maxLength={5}
        value={text}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={handleBlur}
        aria-invalid={invalid}
        className={className}
      />
      {invalid && <p className="text-xs text-red-500 mt-1">Use 24-hour time, 00:00 to 23:59.</p>}
    </>
  )
}
