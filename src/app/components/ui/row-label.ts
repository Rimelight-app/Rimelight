import { createContext, useContext } from 'react'

/**
 * The id of the text that says what a row in Settings is for (0.8.0). A
 * switch, drop-down or field in that row takes it as its name, so nobody has
 * to give it one, and it can't be forgotten in a new row.
 */
export const RowLabel = createContext<string | undefined>(undefined)

interface Named {
  'aria-label'?: string
  'aria-labelledby'?: string
}

/** What a control is called: its own name, or its row's. */
export function useRowName(own: Named): Named {
  const row = useContext(RowLabel)
  return own['aria-label'] || own['aria-labelledby'] || !row
    ? {}
    : { 'aria-labelledby': row }
}
