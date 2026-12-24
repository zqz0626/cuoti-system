import crypto from 'node:crypto'
import { GridFSBucket, ObjectId } from 'mongodb'
import { mongoDatabase } from './mongo-store.js'
import { logDataAuditEvent } from './data-audit.js'

const DEFAULT_GUIDELINES = `欢迎来到错题系统社区。

一、发帖前先选分类：遇到学习或使用问题选“求助”，愿意分享经验、方法或资源选“分享”。
二、描述问题请说清背景、已经尝试过什么、希望得到怎样的帮助；分享内容请尽量真实、具体。
三、尊重每一位同学和老师，不发布侮辱、攻击、泄露隐私、广告推销或与学习无关的内容。
四、引用他人的图片、视频和文字前，请先确认获得许可，并注明来源。
五、管理员会审核稿件并维护社区秩序；违规内容可以被撤下，情节严重的账号会被限制使用。
六、遇到不合适的内容可以通过帖子详情页联系管理员处理；请共同维护友善、互助的社区氛围。`

const MAX_MEDIA = 8
const IMAGE_LIMIT = 8 * 1024 * 1024
const VIDEO_LIMIT = 20 * 1024 * 1024
const IMAGE_TYPES = new Map([['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/jpg', 'jpg'], ['image/webp', 'webp'], ['image/gif', 'gif']])
const VIDEO_TYPES = new Map([['video/mp4', 'mp4'], ['video/webm', 'webm'], ['video/ogg', 'ogg']])

let indexPromise = null

function httpError(statusCode, message) {
  const error = new Error(message)
  error.statusCode = statusCode
  return error
}

function db() {
  const value = mongoDatabase()
  if (!value) throw httpError(503, '社区数据库未连接，请检查 MongoDB')
  return value
}

function posts() { return db().collection('community_posts') }
function comments() { return db().collection('community_comments') }
function settings() { return db().collection('community_settings') }
function users() { return db().collection('users') }
function mediaBucket() { return new GridFSBucket(db(), { bucketName: 'community_media' }) }

async function ensureCommunityIndexes() {
  if (!indexPromise) {
    indexPromise = Promise.all([
      posts().createIndex({ id: 1 }, { unique: true }),
      posts().createIndex({ status: 1, createdAt: -1 }),
      posts().createIndex({ authorId: 1, createdAt: -1 }),
      comments().createIndex({ id: 1 }, { unique: true }),
      comments().createIndex({ postId: 1, status: 1, createdAt: 1 }),
    ]).catch(error => {
      indexPromise = null
      throw error
    })
  }
  await indexPromise
}

function iso(value) {
  if (!value) return ''
  const date = value instanceof Date ? value : new Date(value)
  return Number.isFinite(date.getTime()) ? date.toISOString() : ''
}

function cleanText(value, max = 2000) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .trim()
    .slice(0, max)
}

function cleanLine(value, max = 200) {
  return cleanText(value, max).replace(/\s*\n\s*/g, ' ').replace(/\s+/g, ' ').trim()
}

function authorSnapshot(user) {
  return {
    id: user.id,
    accountId: Number.isSafeInteger(user.accountId) ? user.accountId : null,
    displayName: cleanLine(user.displayName || '未命名用户', 40) || '未命名用户',
    role: user.role === 'super_admin' ? 'super_admin' : 'user',
  }
}

function publicMedia(media = []) {
  return media.map(item => ({
    id: item.id,
    type: item.type,
    mime: item.mime,
    name: item.name || '',
    size: Number(item.size) || 0,
    url: `/api/community/media/${item.id}`,
  }))
}

function publicPost(doc, actor) {
  const likedBy = Array.isArray(doc.likedBy) ? doc.likedBy : []
  return {
    id: doc.id,
    kind: doc.kind === 'share' ? 'share' : 'help',
    title: doc.title || '',
    content: doc.content || '',
    media: publicMedia(doc.media || []),
    mentions: doc.mentions || [],
    status: doc.status || 'published',
    reviewNote: doc.reviewNote || '',
    removedReason: doc.removedReason || '',
    createdAt: iso(doc.createdAt),
    updatedAt: iso(doc.updatedAt),
    reviewedAt: iso(doc.reviewedAt),
    removedAt: iso(doc.removedAt),
    author: doc.author || { id: doc.authorId, accountId: doc.authorAccountId ?? null, displayName: doc.authorDisplayName || '未知用户', role: 'user' },
    likesCount: Math.max(0, Number(doc.likesCount) || likedBy.length),
    liked: likedBy.includes(actor?.id),
    commentCount: Math.max(0, Number(doc.commentCount) || 0),
  }
}

function publicComment(doc, actor) {
  const likedBy = Array.isArray(doc.likedBy) ? doc.likedBy : []
  return {
    id: doc.id,
    postId: doc.postId,
    content: doc.content || '',
    mentions: doc.mentions || [],
    status: doc.status || 'published',
    createdAt: iso(doc.createdAt),
    author: doc.author || { id: doc.authorId, accountId: doc.authorAccountId ?? null, displayName: doc.authorDisplayName || '未知用户', role: 'user' },
    likesCount: Math.max(0, Number(doc.likesCount) || likedBy.length),
    liked: likedBy.includes(actor?.id),
  }
}

async function getCommunitySettings() {
  await ensureCommunityIndexes()
  const doc = await settings().findOne({ _id: 'main' })
  return {
    guidelines: doc?.guidelines || DEFAULT_GUIDELINES,
    reviewRequired: doc?.reviewRequired !== false,
    updatedAt: iso(doc?.updatedAt),
  }
}

export async function saveCommunitySettings(actor, input = {}) {
  if (actor?.role !== 'super_admin') throw httpError(403, '需要超级管理员权限')
  await ensureCommunityIndexes()
  const current = await getCommunitySettings()
  const guidelines = cleanText(input.guidelines ?? current.guidelines, 6000)
  if (!guidelines) throw httpError(400, '社区公约不能为空')
  const reviewRequired = input.reviewRequired === undefined ? current.reviewRequired : Boolean(input.reviewRequired)
  await settings().updateOne(
    { _id: 'main' },
    { $set: { guidelines, reviewRequired, updatedAt: new Date(), updatedBy: actor.id } },
    { upsert: true },
  )
  await logDataAuditEvent('community_settings_updated', actor, { reviewRequired, guidelinesLength: guidelines.length })
  return getCommunitySettings()
}

async function resolveMentions(content) {
  const tokens = [...new Set([...String(content || '').matchAll(/@([^\s@，,。.！!？?：:；;、()（）\[\]【】]{1,40})/g)].map(match => match[1]))]
  if (!tokens.length) return []
  const numericIds = tokens.filter(token => /^\d+$/.test(token)).map(Number)
  const or = [{ displayName: { $in: tokens } }]
  if (numericIds.length) or.push({ accountId: { $in: numericIds } })
  const found = await users().find({ status: 'active', $or: or }).limit(30).toArray()
  return found.map(user => ({ id: user.id, accountId: user.accountId ?? null, displayName: user.displayName || user.username || '' }))
}

function parseMediaDataUrl(value) {
  const match = String(value || '').match(/^data:(image\/(?:png|jpeg|jpg|webp|gif)|video\/(?:mp4|webm|ogg));base64,([A-Za-z0-9+/=\r\n]+)$/i)
  if (!match) throw httpError(400, '只能上传图片（PNG/JPEG/WebP/GIF）或视频（MP4/WebM/OGG）')
  const mime = match[1].toLowerCase().replace('image/jpg', 'image/jpeg')
  const type = mime.startsWith('video/') ? 'video' : 'image'
  const extension = type === 'video' ? VIDEO_TYPES.get(mime) : IMAGE_TYPES.get(mime)
  if (!extension) throw httpError(400, '不支持的文件格式')
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64')
  const limit = type === 'video' ? VIDEO_LIMIT : IMAGE_LIMIT
  if (!buffer.length) throw httpError(400, '上传内容为空')
  if (buffer.length > limit) throw httpError(413, `${type === 'video' ? '视频' : '图片'}不能超过 ${Math.round(limit / 1024 / 1024)}MB`)
  return { type, mime, extension, buffer }
}

async function savePostMedia(actor, postId, mediaInput = []) {
  if (!Array.isArray(mediaInput)) throw httpError(400, '媒体附件格式无效')
  if (mediaInput.length > MAX_MEDIA) throw httpError(400, `最多上传 ${MAX_MEDIA} 个图片或视频`)
  const bucket = mediaBucket()
  const saved = []
  try {
    for (const item of mediaInput) {
      const parsed = parseMediaDataUrl(item?.dataUrl)
      const name = cleanLine(item?.name || `${parsed.type}-${saved.length + 1}.${parsed.extension}`, 120)
      const upload = bucket.openUploadStream(`${parsed.type}-${Date.now()}-${crypto.randomUUID()}.${parsed.extension}`, {
        metadata: {
          postId,
          authorId: actor.id,
          mediaType: parsed.type,
          contentType: parsed.mime,
          name,
          size: parsed.buffer.length,
        },
      })
      await new Promise((resolve, reject) => {
        upload.on('error', reject)
        upload.on('finish', resolve)
        upload.end(parsed.buffer)
      })
      saved.push({ id: String(upload.id), type: parsed.type, mime: parsed.mime, name, size: parsed.buffer.length })
    }
    return saved
  } catch (error) {
    for (const item of saved) {
      try { await bucket.delete(new ObjectId(item.id)) } catch {}
    }
    throw error
  }
}

export async function createCommunityPost(actor, input = {}) {
  if (!actor?.id) throw httpError(401, '请先登录')
  await ensureCommunityIndexes()
  const kind = input.kind === 'share' ? 'share' : 'help'
  const title = cleanLine(input.title, 100)
  const content = cleanText(input.content, 5000)
  const mediaInput = Array.isArray(input.media) ? input.media : []
  if (!title) throw httpError(400, '请填写帖子标题')
  if (!content && !mediaInput.length) throw httpError(400, '请填写内容，或上传至少一张图片/一个视频')
  const current = await getCommunitySettings()
  const postId = `post_${crypto.randomUUID()}`
  const media = await savePostMedia(actor, postId, mediaInput)
  const now = new Date()
  const doc = {
    id: postId,
    kind,
    title,
    content,
    media,
    mentions: await resolveMentions(content),
    status: current.reviewRequired ? 'pending' : 'published',
    authorId: actor.id,
    author: authorSnapshot(actor),
    likedBy: [],
    likesCount: 0,
    commentCount: 0,
    createdAt: now,
    updatedAt: now,
  }
  try {
    await posts().insertOne(doc)
  } catch (error) {
    for (const item of media) {
      try { await mediaBucket().delete(new ObjectId(item.id)) } catch {}
    }
    throw error
  }
  await logDataAuditEvent('community_post_created', actor, { postId, kind, title, postStatus: doc.status, mediaCount: media.length })
  return publicPost(doc, actor)
}

function pageInfo(total, page, pageSize) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const currentPage = Math.min(Math.max(1, Number(page) || 1), totalPages)
  return { total, page: currentPage, pageSize, totalPages }
}

export async function listCommunityPosts(actor, params = {}) {
  if (!actor?.id) throw httpError(401, '请先登录')
  await ensureCommunityIndexes()
  const view = ['feed', 'mine', 'admin'].includes(params.view) ? params.view : 'feed'
  if (view === 'admin' && actor.role !== 'super_admin') throw httpError(403, '需要超级管理员权限')
  const pageSize = Math.min(50, Math.max(5, Number(params.pageSize) || 6))
  const kind = ['help', 'share'].includes(params.kind) ? params.kind : 'all'
  const base = {}
  if (kind !== 'all') base.kind = kind
  if (params.postId) {
    base.id = String(params.postId)
    if (view !== 'admin' && view !== 'mine') base.status = 'published'
  }
  if (view === 'feed') {
    base.status = 'published'
  } else if (view === 'mine') {
    base.authorId = actor.id
    if (['pending', 'published', 'removed', 'rejected'].includes(params.status)) base.status = params.status
  } else if (view === 'admin') {
    const authorAccountId = String(params.authorAccountId || '').trim()
    if (authorAccountId) base['author.accountId'] = /^\d+$/.test(authorAccountId) ? Number(authorAccountId) : authorAccountId
    if (['pending', 'published', 'removed', 'rejected'].includes(params.status)) base.status = params.status
  }
  let counts = null
  if (view === 'admin') {
    const baseCount = { ...base }
    delete baseCount.status
    const [all, pending, published, removed, rejected] = await Promise.all([
      posts().countDocuments(baseCount),
      posts().countDocuments({ ...baseCount, status: 'pending' }),
      posts().countDocuments({ ...baseCount, status: 'published' }),
      posts().countDocuments({ ...baseCount, status: 'removed' }),
      posts().countDocuments({ ...baseCount, status: 'rejected' }),
    ])
    counts = { all, pending, published, removed, rejected }
  }
  const total = await posts().countDocuments(base)
  const info = pageInfo(total, params.page, pageSize)
  const sort = params.sort === 'hot' ? { likesCount: -1, commentCount: -1, createdAt: -1 } : { createdAt: -1, _id: -1 }
  const items = await posts().find(base).sort(sort).skip((info.page - 1) * pageSize).limit(pageSize).toArray()
  return { items: items.map(item => publicPost(item, actor)), ...info, counts }
}

export async function toggleCommunityPostLike(actor, postId) {
  await ensureCommunityIndexes()
  const post = await posts().findOne({ id: String(postId || '') })
  if (!post || post.status !== 'published') throw httpError(404, '帖子不存在或已撤下')
  const current = Array.isArray(post.likedBy) ? post.likedBy : []
  const liked = current.includes(actor.id)
  const likedBy = liked ? current.filter(id => id !== actor.id) : [...current, actor.id]
  const likesCount = likedBy.length
  await posts().updateOne({ id: post.id }, { $set: { likedBy, likesCount } })
  return { liked: !liked, likesCount }
}

export async function reviewCommunityPost(actor, input = {}) {
  if (actor?.role !== 'super_admin') throw httpError(403, '需要超级管理员权限')
  const post = await posts().findOne({ id: String(input.id || '') })
  if (!post) throw httpError(404, '帖子不存在')
  const action = input.action === 'approve' ? 'approve' : input.action === 'reject' ? 'reject' : ''
  if (!action) throw httpError(400, '审核操作无效')
  const status = action === 'approve' ? 'published' : 'rejected'
  const updated = await posts().findOneAndUpdate(
    { id: post.id },
    { $set: { status, reviewNote: cleanText(input.note, 500), reviewedAt: new Date(), reviewedBy: actor.id, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )
  await logDataAuditEvent('community_post_reviewed', actor, { postId: post.id, title: post.title, postStatus: status, action })
  return publicPost(updated, actor)
}

export async function removeCommunityPost(actor, input = {}) {
  if (actor?.role !== 'super_admin') throw httpError(403, '需要超级管理员权限')
  const post = await posts().findOne({ id: String(input.id || '') })
  if (!post) throw httpError(404, '帖子不存在')
  const updated = await posts().findOneAndUpdate(
    { id: post.id },
    { $set: { status: 'removed', removedReason: cleanText(input.reason, 300), removedAt: new Date(), removedBy: actor.id, updatedAt: new Date() } },
    { returnDocument: 'after' },
  )
  await logDataAuditEvent('community_post_removed', actor, { postId: post.id, title: post.title, postStatus: 'removed', reason: cleanText(input.reason, 300) })
  return publicPost(updated, actor)
}

export async function restoreCommunityPost(actor, postId) {
  if (actor?.role !== 'super_admin') throw httpError(403, '需要超级管理员权限')
  const post = await posts().findOne({ id: String(postId || '') })
  if (!post) throw httpError(404, '帖子不存在')
  const updated = await posts().findOneAndUpdate(
    { id: post.id },
    { $set: { status: 'published', reviewNote: '', updatedAt: new Date() }, $unset: { removedReason: '', removedAt: '', removedBy: '' } },
    { returnDocument: 'after' },
  )
  await logDataAuditEvent('community_post_restored', actor, { postId: post.id, title: post.title, postStatus: 'published' })
  return publicPost(updated, actor)
}

export async function listCommunityComments(actor, postId, params = {}) {
  await ensureCommunityIndexes()
  const post = await posts().findOne({ id: String(postId || '') })
  if (!post) throw httpError(404, '帖子不存在')
  if (post.status !== 'published' && post.authorId !== actor.id && actor.role !== 'super_admin') throw httpError(404, '帖子不存在或已撤下')
  const pageSize = Math.min(50, Math.max(5, Number(params.pageSize) || 20))
  const match = { postId: post.id, status: 'published' }
  const total = await comments().countDocuments(match)
  const info = pageInfo(total, params.page, pageSize)
  const docs = await comments().find(match).sort({ createdAt: 1, _id: 1 }).skip((info.page - 1) * pageSize).limit(pageSize).toArray()
  return { items: docs.map(doc => publicComment(doc, actor)), ...info }
}

export async function createCommunityComment(actor, input = {}) {
  if (!actor?.id) throw httpError(401, '请先登录')
  await ensureCommunityIndexes()
  const post = await posts().findOne({ id: String(input.postId || '') })
  if (!post || post.status !== 'published') throw httpError(404, '帖子不存在或已撤下')
  const content = cleanText(input.content, 1500)
  if (!content) throw httpError(400, '评论内容不能为空')
  const now = new Date()
  const doc = {
    id: `comment_${crypto.randomUUID()}`,
    postId: post.id,
    content,
    mentions: await resolveMentions(content),
    status: 'published',
    authorId: actor.id,
    author: authorSnapshot(actor),
    likedBy: [],
    likesCount: 0,
    createdAt: now,
    updatedAt: now,
  }
  await comments().insertOne(doc)
  await posts().updateOne({ id: post.id }, { $inc: { commentCount: 1 } })
  await logDataAuditEvent('community_comment_created', actor, { postId: post.id, commentId: doc.id, title: post.title })
  return publicComment(doc, actor)
}

export async function toggleCommunityCommentLike(actor, commentId) {
  await ensureCommunityIndexes()
  const comment = await comments().findOne({ id: String(commentId || ''), status: 'published' })
  if (!comment) throw httpError(404, '评论不存在')
  const current = Array.isArray(comment.likedBy) ? comment.likedBy : []
  const liked = current.includes(actor.id)
  const likedBy = liked ? current.filter(id => id !== actor.id) : [...current, actor.id]
  await comments().updateOne({ id: comment.id }, { $set: { likedBy, likesCount: likedBy.length } })
  return { liked: !liked, likesCount: likedBy.length }
}

export async function deleteCommunityComment(actor, commentId) {
  await ensureCommunityIndexes()
  const comment = await comments().findOne({ id: String(commentId || '') })
  if (!comment) throw httpError(404, '评论不存在')
  if (actor?.role !== 'super_admin' && comment.authorId !== actor?.id) throw httpError(403, '只能删除自己的评论')
  await comments().deleteOne({ id: comment.id })
  await posts().updateOne({ id: comment.postId, commentCount: { $gt: 0 } }, { $inc: { commentCount: -1 } })
  await logDataAuditEvent('community_comment_deleted', actor, { postId: comment.postId, commentId: comment.id })
  return { deleted: true, id: comment.id, postId: comment.postId }
}

export async function getCommunityMedia(actor, fileId) {
  if (!actor?.id || !ObjectId.isValid(String(fileId || ''))) return null
  const bucket = mediaBucket()
  const file = await bucket.find({ _id: new ObjectId(String(fileId)) }).next()
  if (!file) return null
  const post = await posts().findOne({ id: file.metadata?.postId })
  if (!post) return null
  if (post.status !== 'published' && post.authorId !== actor.id && actor.role !== 'super_admin') return null
  return {
    contentType: file.metadata?.contentType || 'application/octet-stream',
    length: file.length,
    stream: bucket.openDownloadStream(file._id),
  }
}

export { getCommunitySettings }
