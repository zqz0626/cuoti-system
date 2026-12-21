import crypto from 'node:crypto'
import net from 'node:net'
import tls from 'node:tls'

export class NotifyError extends Error {
  constructor(message, statusCode = 502) {
    super(message)
    this.statusCode = statusCode
  }
}

function env(name) {
  return String(process.env[name] || '').trim()
}

function parseFrom(value) {
  const raw = String(value || '').replace(/[\r\n]/g, '').trim()
  const match = raw.match(/^(.*?)\s*<([^>]+)>\s*$/)
  const address = (match ? match[2] : raw).trim()
  const name = (match ? match[1] : '').replace(/^["']|["']$/g, '').trim()
  return { address, name }
}

function emailSettings() {
  const host = env('CUOTI_SMTP_HOST')
  const user = env('CUOTI_SMTP_USER')
  const pass = env('CUOTI_SMTP_PASS')
  const from = parseFrom(env('CUOTI_SMTP_FROM') || user)
  const port = Number(env('CUOTI_SMTP_PORT') || (env('CUOTI_SMTP_SECURE') === '0' ? 587 : 465))
  const secure = env('CUOTI_SMTP_SECURE') ? env('CUOTI_SMTP_SECURE') !== '0' : port === 465
  const starttls = env('CUOTI_SMTP_STARTTLS') !== '0'
  return { host, user, pass, from, port, secure, starttls }
}

export function emailConfigured() {
  const settings = emailSettings()
  return Boolean(settings.host && settings.port && settings.from.address && settings.from.address.includes('@'))
}

function smsProvider() {
  const explicit = env('CUOTI_SMS_PROVIDER').toLowerCase()
  if (explicit) return explicit
  if (env('CUOTI_TWILIO_ACCOUNT_SID') && env('CUOTI_TWILIO_AUTH_TOKEN')) return 'twilio'
  if (env('CUOTI_ALIYUN_SMS_ACCESS_KEY_ID') && env('CUOTI_ALIYUN_SMS_ACCESS_KEY_SECRET')) return 'aliyun'
  if (env('CUOTI_SMS_WEBHOOK_URL')) return 'webhook'
  return ''
}

export function smsConfigured() {
  const provider = smsProvider()
  if (provider === 'aliyun') {
    return Boolean(env('CUOTI_ALIYUN_SMS_ACCESS_KEY_ID') && env('CUOTI_ALIYUN_SMS_ACCESS_KEY_SECRET') && env('CUOTI_ALIYUN_SMS_SIGN_NAME') && env('CUOTI_ALIYUN_SMS_TEMPLATE_CODE'))
  }
  if (provider === 'twilio') return Boolean(env('CUOTI_TWILIO_ACCOUNT_SID') && env('CUOTI_TWILIO_AUTH_TOKEN') && (env('CUOTI_TWILIO_FROM') || env('CUOTI_TWILIO_MESSAGING_SERVICE_SID')))
  if (provider === 'webhook') return Boolean(env('CUOTI_SMS_WEBHOOK_URL'))
  return false
}

export function notificationStatus() {
  return { emailConfigured: emailConfigured(), smsConfigured: smsConfigured(), smsProvider: smsProvider() || 'none' }
}

class SmtpConnection {
  constructor(socket) {
    this.socket = socket
    this.buffer = ''
    this.lines = []
    this.queue = []
    this.pending = []
    this.failure = null
    this.onData = chunk => {
      this.buffer += chunk.toString('utf8')
      let index
      while ((index = this.buffer.indexOf('\n')) !== -1) {
        const line = this.buffer.slice(0, index).replace(/\r$/, '')
        this.buffer = this.buffer.slice(index + 1)
        this.lines.push(line)
        if (/^\d{3} /.test(line)) {
          const reply = { code: Number(line.slice(0, 3)), text: this.lines.join('\n') }
          this.lines = []
          const waiter = this.pending.shift()
          if (waiter) waiter.resolve(reply)
          else this.queue.push(reply)
        }
      }
    }
    this.onError = error => {
      this.failure = error
      while (this.pending.length) this.pending.shift().reject(error)
    }
    this.onClose = () => {
      if (!this.failure) this.failure = new NotifyError('SMTP 连接已关闭')
      while (this.pending.length) this.pending.shift().reject(this.failure)
    }
    socket.on('data', this.onData)
    socket.on('error', this.onError)
    socket.on('close', this.onClose)
  }

  read() {
    if (this.queue.length) return Promise.resolve(this.queue.shift())
    if (this.failure) return Promise.reject(this.failure)
    return new Promise((resolve, reject) => this.pending.push({ resolve, reject }))
  }

  write(line) {
    return new Promise((resolve, reject) => {
      this.socket.write(`${line}\r\n`, error => error ? reject(error) : resolve())
    })
  }

  detach() {
    this.socket.removeListener('data', this.onData)
    this.socket.removeListener('error', this.onError)
    this.socket.removeListener('close', this.onClose)
  }

  close() {
    this.detach()
    this.socket.destroy()
  }
}

function smtpReply(reply, allowed, step) {
  if (!allowed.includes(reply.code)) {
    throw new NotifyError(`邮件服务器在 ${step} 步骤返回 ${reply.code}`)
  }
}

async function sendSmtpMail({ to, subject, text }) {
  const settings = emailSettings()
  if (!emailConfigured()) throw new NotifyError('邮件发送服务未配置：请设置 CUOTI_SMTP_HOST、CUOTI_SMTP_FROM 等', 503)
  const timeoutMs = Math.max(5000, Number(env('CUOTI_SMTP_TIMEOUT_MS') || 20000))
  const rejectUnauthorized = env('CUOTI_SMTP_TLS_INSECURE') !== '1'
  const host = settings.host
  let socket
  try {
    socket = settings.secure
      ? tls.connect({ host, port: settings.port, servername: host, rejectUnauthorized })
      : net.connect({ host, port: settings.port })
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error('SMTP 操作超时')))
  } catch (error) {
    throw new NotifyError(`邮件发送失败：${error.message || error}`)
  }
  let conn = new SmtpConnection(socket)
  try {
    smtpReply(await conn.read(), [220], '连接')
    await conn.write('EHLO localhost')
    let ehlo = await conn.read()
    smtpReply(ehlo, [250], 'EHLO')
    if (!settings.secure && settings.starttls && /STARTTLS/i.test(ehlo.text)) {
      await conn.write('STARTTLS')
      smtpReply(await conn.read(), [220], 'STARTTLS')
      conn.detach()
      const tlsSocket = tls.connect({ socket: conn.socket, servername: host, rejectUnauthorized })
      await new Promise((resolve, reject) => {
        tlsSocket.once('secureConnect', resolve)
        tlsSocket.once('error', reject)
      })
      conn = new SmtpConnection(tlsSocket)
      await conn.write('EHLO localhost')
      ehlo = await conn.read()
      smtpReply(ehlo, [250], 'STARTTLS 后的 EHLO')
    }
    if (settings.user) {
      const authLine = ehlo.text.split('\n').find(line => /^\d{3}[- ]AUTH\b/i.test(line)) || ''
      if (/LOGIN/i.test(authLine)) {
        await conn.write('AUTH LOGIN')
        smtpReply(await conn.read(), [334], 'AUTH LOGIN')
        await conn.write(Buffer.from(settings.user, 'utf8').toString('base64'))
        smtpReply(await conn.read(), [334], 'AUTH LOGIN 用户名')
        await conn.write(Buffer.from(settings.pass, 'utf8').toString('base64'))
        smtpReply(await conn.read(), [235], 'AUTH LOGIN 密码')
      } else if (/PLAIN/i.test(authLine)) {
        await conn.write(`AUTH PLAIN ${Buffer.from(`\0${settings.user}\0${settings.pass}`, 'utf8').toString('base64')}`)
        smtpReply(await conn.read(), [235], 'AUTH PLAIN')
      } else {
        throw new NotifyError('邮件服务器未提供可用的 SMTP 认证方式')
      }
    }
    await conn.write(`MAIL FROM:<${settings.from.address}>`)
    smtpReply(await conn.read(), [250], 'MAIL FROM')
    await conn.write(`RCPT TO:<${to}>`)
    smtpReply(await conn.read(), [250, 251, 252], 'RCPT TO')
    await conn.write('DATA')
    smtpReply(await conn.read(), [354], 'DATA')
    const fromHeader = settings.from.name
      ? `=?UTF-8?B?${Buffer.from(settings.from.name, 'utf8').toString('base64')}?= <${settings.from.address}>`
      : `<${settings.from.address}>`
    const body = Buffer.from(text, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n').trimEnd()
    const message = [
      `From: ${fromHeader}`,
      `To: <${to}>`,
      `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`,
      `Date: ${new Date().toUTCString()}`,
      'MIME-Version: 1.0',
      'Content-Type: text/plain; charset=UTF-8',
      'Content-Transfer-Encoding: base64',
      '',
      body,
    ].join('\r\n')
    await conn.write(`${message.replace(/\r?\n\./g, '\r\n..')}\r\n.`)
    smtpReply(await conn.read(), [250], '发送正文')
    try {
      await conn.write('QUIT')
      await conn.read()
    } catch {}
    return true
  } catch (error) {
    if (error instanceof NotifyError) throw error
    throw new NotifyError(`邮件发送失败：${String(error.message || error).slice(0, 200)}`)
  } finally {
    conn.close()
    try { socket.destroy() } catch {}
  }
}

function percentEncode(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, ch => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
}

async function sendAliyunSms(to, code) {
  const accessKeyId = env('CUOTI_ALIYUN_SMS_ACCESS_KEY_ID')
  const accessKeySecret = env('CUOTI_ALIYUN_SMS_ACCESS_KEY_SECRET')
  const signName = env('CUOTI_ALIYUN_SMS_SIGN_NAME')
  const templateCode = env('CUOTI_ALIYUN_SMS_TEMPLATE_CODE')
  if (!smsConfigured()) throw new NotifyError('短信发送服务未配置：请设置阿里云短信或 Twilio 参数', 503)
  const params = {
    AccessKeyId: accessKeyId,
    Action: 'SendSms',
    Format: 'JSON',
    PhoneNumbers: to.replace(/^\+86/, ''),
    RegionId: env('CUOTI_ALIYUN_SMS_REGION') || 'cn-hangzhou',
    SignName: signName,
    SignatureMethod: 'HMAC-SHA1',
    SignatureNonce: crypto.randomUUID(),
    SignatureVersion: '1.0',
    TemplateCode: templateCode,
    TemplateParam: JSON.stringify({ code }),
    Timestamp: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    Version: '2017-05-25',
  }
  const canonical = Object.keys(params).sort().map(key => `${percentEncode(key)}=${percentEncode(params[key])}`).join('&')
  const stringToSign = `GET&${percentEncode('/')}&${percentEncode(canonical)}`
  const signature = crypto.createHmac('sha1', `${accessKeySecret}&`).update(stringToSign).digest('base64')
  const endpoint = env('CUOTI_ALIYUN_SMS_ENDPOINT') || 'https://dysmsapi.aliyuncs.com/'
  let response
  try {
    response = await fetch(`${endpoint}${endpoint.includes('?') ? '&' : '?'}${canonical}&Signature=${percentEncode(signature)}`, { method: 'GET' })
  } catch (error) {
    throw new NotifyError(`短信发送失败：${String(error.message || error).slice(0, 200)}（请检查服务器出网或短信服务配置）`)
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok || (body.Code && body.Code !== 'OK')) {
    throw new NotifyError(`短信发送失败：${String(body.Message || body.Code || `HTTP ${response.status}`).slice(0, 200)}`)
  }
  return true
}

async function sendTwilioSms(to, bodyText) {
  if (!smsConfigured()) throw new NotifyError('短信发送服务未配置：请设置 Twilio 参数', 503)
  const sid = env('CUOTI_TWILIO_ACCOUNT_SID')
  const token = env('CUOTI_TWILIO_AUTH_TOKEN')
  const payload = new URLSearchParams({ To: to, Body: bodyText })
  const from = env('CUOTI_TWILIO_FROM')
  if (from) payload.set('From', from)
  const messagingServiceSid = env('CUOTI_TWILIO_MESSAGING_SERVICE_SID')
  if (messagingServiceSid) payload.set('MessagingServiceSid', messagingServiceSid)
  let response
  try {
    response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: payload,
    })
  } catch (error) {
    throw new NotifyError(`短信发送失败：${String(error.message || error).slice(0, 200)}（请检查服务器出网或短信服务配置）`)
  }
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new NotifyError(`短信发送失败：${String(body.message || `HTTP ${response.status}`).slice(0, 200)}`)
  return true
}

async function sendWebhookSms(to, code, purpose, message) {
  const url = env('CUOTI_SMS_WEBHOOK_URL')
  if (!smsConfigured()) throw new NotifyError('短信发送服务未配置：请设置 CUOTI_SMS_WEBHOOK_URL', 503)
  const headers = { 'content-type': 'application/json' }
  const token = env('CUOTI_SMS_WEBHOOK_TOKEN')
  if (token) headers.authorization = `Bearer ${token}`
  let response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ to, phone: to, code, purpose, message }),
    })
  } catch (error) {
    throw new NotifyError(`短信发送失败：${String(error.message || error).slice(0, 200)}（请检查短信网关配置）`)
  }
  if (!response.ok) {
    const body = await response.text().catch(() => '')
    throw new NotifyError(`短信发送失败：HTTP ${response.status}${body ? ` ${body.slice(0, 120)}` : ''}`)
  }
  return true
}

const PURPOSE_LABELS = {
  register_email: '注册邮箱',
  bind_email: '绑定邮箱',
  bind_phone: '绑定手机号',
  login_code: '登录',
  reset_password: '重置密码',
}

export async function sendVerificationMessage({ channel, target, code, purpose, expiresInMinutes = 10 }) {
  const label = PURPOSE_LABELS[purpose] || '账号验证'
  const text = `【错题系统】${label}验证码：${code}，${expiresInMinutes} 分钟内有效。请勿转发给他人；如非本人操作请忽略。`
  if (channel === 'email') {
    return sendSmtpMail({ to: target, subject: `【错题系统】${label}验证码`, text })
  }
  if (channel === 'phone') {
    const provider = smsProvider()
    if (provider === 'aliyun') return sendAliyunSms(target, code)
    if (provider === 'twilio') return sendTwilioSms(target, text)
    if (provider === 'webhook') return sendWebhookSms(target, code, purpose, text)
    throw new NotifyError('短信发送服务未配置：请设置短信服务商', 503)
  }
  throw new NotifyError('不支持的验证方式', 400)
}
