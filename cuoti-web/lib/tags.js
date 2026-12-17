export const MAX_TAG_LENGTH = 7
export const MAX_TAGS = 20

/**
 * Normalize a tag field from either an array or a comma/space-separated string.
 * Each tag is trimmed, limited to 7 characters (code points), and de-duplicated.
 */
export function normalizeTags(value) {
  const raw = Array.isArray(value) ? value : String(value ?? '').split(/[,，\s]+/)
  const seen = new Set()
  const tags = []
  for (const item of raw) {
    const tag = Array.from(String(item ?? '').trim()).slice(0, MAX_TAG_LENGTH).join('')
    if (!tag || seen.has(tag)) continue
    seen.add(tag)
    tags.push(tag)
    if (tags.length >= MAX_TAGS) break
  }
  return tags
}
