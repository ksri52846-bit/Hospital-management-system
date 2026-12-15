import { z } from 'zod'

export const uuid = z.uuid()
export const email = z.string().trim().toLowerCase().pipe(z.email().max(254))
