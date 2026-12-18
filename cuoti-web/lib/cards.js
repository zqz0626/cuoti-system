const NON_QUESTION_MARKDOWN = /^(?:周报|重组卷)_[^/]+\.md$/i

/** Weekly reports and saved-paper markdown files live beside cards, but are not cards. */
export function isNonQuestionMarkdown(value) {
  const name = String(value || '').replace(/\\/g, '/').split('/').pop() || ''
  return NON_QUESTION_MARKDOWN.test(name)
}
