// One friendly Dutch line for anything that goes wrong; the raw text goes to the console.
export const OOPS = 'Dat lukte even niet. Check je internet en probeer het opnieuw.'

export function friendly(error: unknown, known: Record<string, string> = {}): string {
  const msg = error instanceof Error ? error.message : typeof error === 'object' && error && 'message' in error ? String((error as { message: unknown }).message) : String(error)
  console.warn(msg)
  for (const [needle, text] of Object.entries(known)) if (msg.includes(needle)) return text
  return OOPS
}
