/**
 * 通用文本格式化工具（原生 ES Module，浏览器与 Vitest 共用）。
 */

/**
 * HTML 转义。所有用户输入、模型输出、文件名在拼进 `innerHTML` 模板前必须经过它。
 * @param {unknown} value 任意值；null/undefined 转为空字符串
 * @returns {string}
 */
export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * 千分位数字格式化。
 * @param {unknown} value 可转数字的值
 * @returns {string}
 */
export function formatNumber(value) {
  return new Intl.NumberFormat('zh-CN').format(Number(value) || 0)
}
