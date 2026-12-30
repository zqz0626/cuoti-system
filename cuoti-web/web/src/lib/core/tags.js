/**
 * 标签规范化：与后端 `lib/tags.js` 保持同一规则。
 * 每个标签按 Unicode 码点截断到 7 个字，去重，最多 20 个。
 */
export const MAX_TAG_LENGTH = 7
export const MAX_TAGS = 20

/**
 * @param {string[] | string | null | undefined} value 数组或逗号/空白分隔的字符串
 * @returns {string[]}
 */
export function normalizeTagList(value) {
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
