import { z } from 'zod'

const date = z.iso.date().refine(value => !value.startsWith('0000-'))
const range = z.strictObject({ from: date, to: date })
const validSpan = ({ from, to }) => {
  const days = (Date.parse(to) - Date.parse(from)) / 86400000
  return days >= 0 && days < 365
}
const bounded = schema => schema.refine(validSpan, 'Select between 1 and 365 consecutive days.')
export const queries = {
  summary: bounded(range),
  trends: bounded(range.extend({ groupBy: z.enum(['daily', 'weekly', 'monthly']) })),
  export: bounded(range.extend({ type: z.literal('csv') })),
}
