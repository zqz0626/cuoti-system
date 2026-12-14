import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const GRADES = ['七上', '七下', '八上', '八下', '九上', '九下']

function configPath() {
  const home = process.env.CUOTI_HOME || path.join(os.homedir(), '.cuoti-system')
  return path.join(home, 'config.json')
}

function readConfig() {
  const file = configPath()
  if (!fs.existsSync(file)) throw new Error('还没有建库，先运行 /错题 建库')
  return { file, config: JSON.parse(fs.readFileSync(file, 'utf8')) }
}

function cleanText(value, label, max = 40) {
  const text = String(value || '').trim()
  if (!text) throw new Error(`请填写${label}`)
  if (text.length > max) throw new Error(`${label}太长`)
  if (/[\\/:*?"<>|]/.test(text) || text === '.' || text === '..') throw new Error(`${label}包含不能用于目录的字符`)
  return text
}

export function addStudent(input) {
  const { file, config } = readConfig()
  const root = String(config.root || '')
  if (!root || !fs.existsSync(root)) throw new Error('错题库目录不存在')
  const name = cleanText(input.name, '学生姓名')
  const grade = String(input.grade || '').trim()
  if (!GRADES.includes(grade)) throw new Error('请选择有效年级')
  if ((config.students || []).some(student => student.name === name)) throw new Error(`学生「${name}」已经存在`)
  const studentDir = path.join(root, name)
  if (fs.existsSync(studentDir)) throw new Error(`目录「${name}」已经存在`)

  fs.mkdirSync(studentDir, { recursive: true })
  const student = {
    name,
    grade,
    class_name: String(input.className || '').trim(),
    group: String(input.group || '').trim(),
    created_at: new Date().toISOString(),
  }
  config.students = [...(config.students || []), student]
  config.updated_at = new Date().toISOString()
  const temp = `${file}.tmp`
  fs.writeFileSync(temp, JSON.stringify(config, null, 2), 'utf8')
  fs.renameSync(temp, file)
  return student
}
