import { fireEvent, render, screen } from '@testing-library/react'
import { TimeInput } from '@/components/report/time-input'

function renderInput(value = '') {
  const onChange = vi.fn()
  const utils = render(<TimeInput id="t" value={value} onChange={onChange} />)
  return { onChange, input: screen.getByRole('textbox'), ...utils }
}

it('adds the colon after the hour digits', () => {
  const { input } = renderInput()
  fireEvent.change(input, { target: { value: '21' } })
  expect(input).toHaveValue('21:')
})

it('reports a complete 24-hour time as it is typed', () => {
  const { input, onChange } = renderInput()
  fireEvent.change(input, { target: { value: '21:05' } })
  expect(onChange).toHaveBeenLastCalledWith('21:05')
})

it('pads a short time when leaving the field', () => {
  const { input, onChange } = renderInput()
  fireEvent.change(input, { target: { value: '930' } })
  fireEvent.blur(input)
  expect(input).toHaveValue('09:30')
  expect(onChange).toHaveBeenLastCalledWith('09:30')
})

it('flags an impossible time and keeps the last good one', () => {
  const { input, onChange } = renderInput('08:00')
  fireEvent.change(input, { target: { value: '24:00' } })
  fireEvent.blur(input)
  expect(onChange).not.toHaveBeenCalled()
  expect(screen.getByText('Use 24-hour time, 00:00 to 23:59.')).toBeInTheDocument()
})

it('shows a new value from outside, such as a photo time', () => {
  const { input, rerender } = renderInput('07:30')
  rerender(<TimeInput id="t" value="07:42" onChange={vi.fn()} />)
  expect(input).toHaveValue('07:42')
})
