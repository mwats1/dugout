/**
 * Only a leading address list routes a draft. A copied log, quoted discussion or
 * inline reference must not add recipients. Manual routing always wins.
 */
export function leadingAddresses(text: string) {
  const matches = new Set<string>()
  let rest = text.trimStart()
  while (rest) {
    const match = rest.match(/^(@[a-z0-9-]+|#[a-z][a-z0-9-]*)(?=$|[\s,:!?])/i)
    if (!match) break
    matches.add(match[1].toLowerCase())
    rest = rest.slice(match[0].length).replace(/^[\t ,]+/, '')
  }
  return [...matches]
}

export function completing(text: string, cursor: number | undefined) {
  if (!cursor) return
  return text
    .slice(0, cursor)
    .trimStart()
    .match(/^(?:(?:@[a-z0-9-]+|#[a-z][a-z0-9-]*)[ \t,]+)*([@#][a-z0-9-]*)$/i)?.[1]
}
