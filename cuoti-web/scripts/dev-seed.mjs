#!/usr/bin/env node
/**
 * 开发/学习用种子数据脚本（绝不触碰真实数据库）。
 *
 * 用法（在 cuoti-web/ 下）：
 *   node scripts/dev-seed.mjs --reset
 *   node scripts/dev-seed.mjs --drop
 *
 * 安全约束：
 * - 数据库名默认 cuoti_seed_dev，必须是 cuoti_seed_* / cuoti_dev_* / cuoti_test_*，否则拒绝运行；
 * - 总是使用临时 CUOTI_HOME（默认系统临时目录下的 cuoti-seed-home），不读也不写用户真实配置；
 * - 不修改真实 `cuoti` 库，不读取用户 .env，不打印连接串/密钥；
 * - 只写学生/错题/同类型题/组卷/学习报告，不含账号、AI 配置或真实学生数据。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { MongoClient } from 'mongodb'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')

const SAFE_DB = /^cuoti_(seed|test|dev)(_[a-z0-9]+)*$/

/** 仅允许明显的开发/测试库名，避免误连真实 `cuoti` 生产库。 */
export function isSafeSeedDbName(name) {
  return SAFE_DB.test(String(name || ''))
}

function resolveMongoUri() {
  if (process.env.CUOTI_TEST_MONGODB_URI) return process.env.CUOTI_TEST_MONGODB_URI
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI
  try {
    const file = path.join(os.homedir(), '.cuoti-system', 'mongo.json')
    const local = JSON.parse(fs.readFileSync(file, 'utf8'))
    return local.uri || ''
  } catch {
    return ''
  }
}

/**
 * 纯数据规格：供测试断言与脚本写入使用（不包含任何真实数据/密钥）。
 * 返回的学生/题目描述是种子内容，不符合真实字段的转换在 main() 里通过 lib/mongo-store.js 完成。
 */
export function buildSeedSpec() {
  return {
    students: [
      { name: '测试学生甲', grade: '七上', group: '一班' },
      { name: '测试学生乙', grade: '八下', group: '二班' },
    ],
    wrongCards: [
      {
        key: 'algebra-1', student: '测试学生甲', grade: '七上', topic: '有理数', point: '有理数加法', cause: '粗心',
        difficulty: '易', status: '已分析', tags: ['计算', '符号'], source: '种子数据',
        question: '计算：(-3) + 5 = ?', myAnswer: '-2', correctAnswer: '2',
        analysis: '异号两数相加，取绝对值较大的数的符号，并用较大的绝对值减去较小的绝对值。',
      },
      {
        key: 'equation-1', student: '测试学生甲', grade: '七上', topic: '一元一次方程', point: '移项', cause: '概念不清',
        difficulty: '中', status: '待分析', tags: ['方程'], source: '种子数据',
        question: '解方程：2x - 3 = 5', myAnswer: 'x = 1', correctAnswer: 'x = 4',
        analysis: '移项要变号：2x = 5 + 3，再两边同时除以 2。',
      },
      {
        key: 'square-1', student: '测试学生乙', grade: '八下', topic: '整式的乘法', point: '完全平方公式', cause: '公式记错',
        difficulty: '中', status: '已分析', tags: ['公式'], source: '种子数据',
        question: '计算：(x + 2)²', myAnswer: 'x² + 4', correctAnswer: 'x² + 4x + 4',
        analysis: '(a + b)² = a² + 2ab + b²，中间项 2ab 不能漏。',
      },
      {
        key: 'geometry-1', student: '测试学生乙', grade: '八下', topic: '三角形', point: '三角形内角和', cause: '审题不清',
        difficulty: '易', status: '待分析', tags: ['几何'], source: '种子数据',
        question: '在△ABC 中，∠A = 50°，∠B = 60°，求∠C。', myAnswer: '80°', correctAnswer: '70°',
        analysis: '三角形内角和为 180°，所以 ∠C = 180° - 50° - 60° = 70°。',
      },
    ],
    similar: {
      fromKeys: ['algebra-1', 'equation-1'],
      student: '测试学生甲',
      grade: '七上',
      question: '计算：(-7) + 3 = ?',
      answer: '-4',
      analysis: '异号两数相加，取绝对值较大的数的符号，再用较大的绝对值减去较小的绝对值。',
      similarity: '与错题共用有理数加法法则，适合作为巩固练习。',
      tags: ['同类题'],
    },
    paper: { student: '测试学生甲', title: '测试学生甲 · 有理数专题重组卷', fromKeys: ['algebra-1', 'equation-1'] },
    report: {
      student: '测试学生甲',
      title: '测试学生甲 · 学习报告（示例）',
      cardKeys: ['algebra-1', 'equation-1'],
      result: {
        title: '测试学生甲 · 学习报告（示例）',
        confidence: '中等',
        period: { start: '2026-12-01', end: '2026-12-30' },
        summary: '这是开发种子数据生成的学习报告示例，用来说明报告页面的字段结构。',
        metrics: [
          { label: '错题数量', value: '2 道' },
          { label: '待分析', value: '1 道' },
          { label: '重点专题', value: '有理数、方程' },
        ],
        findings: [
          { title: '计算中的符号问题', detail: '异号相加时容易把符号写反，需要养成先判断符号再计算的步骤习惯。', evidence: ['(-3) + 5 误算为 -2'] },
          { title: '移项变号不熟练', detail: '解方程时移项忘记变号，建议先写出每一步变形依据。', evidence: ['2x - 3 = 5 移项写成 2x = 5 - 3'] },
        ],
        suggestions: ['每天练 2~3 道有理数混合运算，重点检查符号。', '解方程时在草稿上标注“移项变号”。'],
        next_steps: ['复习有理数加法法则', '完成 3 道一元一次方程移项练习'],
        unclear: ['示例报告只用于界面演示，不代表真实学情。'],
      },
    },
  }
}

function printHelp() {
  console.log(`开发种子数据（仅写临时/测试库）：
  node scripts/dev-seed.mjs --reset    重建并写入示例数据（删掉同名测试库后重建）
  node scripts/dev-seed.mjs --drop     只删除该测试库
环境变量：
  CUOTI_SEED_DB     测试库名，默认 cuoti_seed_dev，必须匹配 cuoti_(seed|test|dev)_*
  CUOTI_SEED_HOME   临时配置目录，默认系统临时目录/cuoti-seed-home
  MONGODB_URI / CUOTI_TEST_MONGODB_URI   MongoDB 连接串（也可来自 ~/.cuoti-system/mongo.json）
  CUOTI_SEED_MONGO_URI  同上，优先级最高（脚本不打印连接串）`)
}

async function dropDatabase(uri, dbName) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 })
  try {
    await client.connect()
    await client.db(dbName).dropDatabase()
  } finally {
    await client.close().catch(() => {})
  }
}

async function main() {
  const args = new Set(process.argv.slice(2))
  if (args.has('--help') || args.has('-h')) { printHelp(); return 0 }

  const dbName = String(process.env.CUOTI_SEED_DB || 'cuoti_seed_dev').trim()
  if (!isSafeSeedDbName(dbName)) {
    console.error(`拒绝执行：CUOTI_SEED_DB="${dbName}" 不是测试/种子库名（必须匹配 cuoti_seed_* / cuoti_test_* / cuoti_dev_*）。`)
    return 2
  }
  const uri = process.env.CUOTI_SEED_MONGO_URI || resolveMongoUri()
  if (!uri) {
    console.error('找不到 MongoDB 连接串：请设置 MONGODB_URI 或 CUOTI_SEED_MONGO_URI，或配置 ~/.cuoti-system/mongo.json。')
    return 2
  }

  if (args.has('--drop')) {
    await dropDatabase(uri, dbName)
    console.log(`已删除测试库：${dbName}`)
    return 0
  }

  const home = process.env.CUOTI_SEED_HOME || path.join(os.tmpdir(), 'cuoti-seed-home')
  const library = path.join(home, 'library')
  fs.mkdirSync(library, { recursive: true })
  // 只写临时目录里的配置，避免 scripts/lib 触碰用户真实 ~/.cuoti-system 目录。
  fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ root: library }), 'utf8')
  fs.writeFileSync(path.join(home, 'mongo.json'), JSON.stringify({ uri, db: dbName }), 'utf8')

  // mongo-store 在模块加载时读取环境变量，必须先设置再动态 import。
  process.env.CUOTI_HOME = home
  process.env.MONGODB_URI = uri
  process.env.MONGODB_DB = dbName
  process.env.CUOTI_MONGO_AUTOSYNC = '0'

  if (args.has('--reset')) await dropDatabase(uri, dbName)

  const store = await import(pathToFileURL(path.join(ROOT, 'lib', 'mongo-store.js')).href)
  const { enterWorkspace } = await import(pathToFileURL(path.join(ROOT, 'lib', 'workspace.js')).href)
  const { readMongoDashboard } = store
  await store.initMongo()
  if (!store.mongoStatus().ready) {
    console.error(`MongoDB 未就绪：${store.mongoStatus().error || '未知错误'}`)
    return 1
  }
  enterWorkspace('local')

  // 默认模式只允许空库；避免对已有种子数据重复追加。重跑请带 --reset。
  const dashboard = await readMongoDashboard()
  if (dashboard && (dashboard.students?.length || dashboard.totals?.cards)) {
    console.error('目标测试库已有数据。如需重建示例数据请运行：node scripts/dev-seed.mjs --reset')
    return 1
  }

  const spec = buildSeedSpec()
  for (const student of spec.students) {
    await store.mongoAddStudent(student)
  }

  const today = new Date().toLocaleDateString('sv-SE')
  const saved = new Map()
  for (const card of spec.wrongCards) {
    const result = await store.mongoSaveCard({
      student: card.student,
      grade: card.grade,
      date: today,
      topic: card.topic,
      point: card.point,
      cause: card.cause,
      difficulty: card.difficulty,
      status: card.status,
      tags: card.tags,
      source: card.source,
      question: card.question,
      myAnswer: card.myAnswer,
      correctAnswer: card.correctAnswer,
      analysis: card.analysis,
    })
    saved.set(card.key, { id: result.path, card })
  }

  const similar = spec.similar
  const fromIds = similar.fromKeys.map(key => saved.get(key).id)
  await store.mongoSaveSimilarItems([
    {
      question: similar.question,
      answer: similar.answer,
      analysis: similar.analysis,
      similarity: similar.similarity,
      tags: similar.tags,
      relatedWrongIds: fromIds,
    },
  ], '', { student: similar.student, grade: similar.grade })

  const paperKeys = spec.paper.fromKeys
  await store.mongoSavePaper({
    scope: 'student',
    student: spec.paper.student,
    title: spec.paper.title,
    date: today,
    answerMode: 'end',
    items: paperKeys.map(key => {
      const { id, card } = saved.get(key)
      return {
        id,
        file: id,
        kind: 'wrong',
        label: '',
        topic: card.topic,
        point: card.point,
        date: today,
        student: card.student,
        question: card.question,
        answer: card.correctAnswer,
        similarity: '',
      }
    }),
  })

  const report = spec.report
  const reportResult = { ...report.result }
  await store.mongoSaveReport({
    student: report.student,
    title: report.title,
    cardIds: report.cardKeys.map(key => saved.get(key).id),
    count: report.cardKeys.length,
    range: '30',
    start: reportResult.period.start,
    end: reportResult.period.end,
    result: reportResult,
  })

  const finalDashboard = await readMongoDashboard()
  console.log(`种子数据已写入测试库：${dbName}`)
  console.log(`临时配置目录：${home}（仅指向测试库，不影响真实配置）`)
  console.log(`概览：学生 ${finalDashboard.totals.students} 位，错题 ${finalDashboard.totals.cards} 道，同类型题 ${finalDashboard.totals.similar || 0} 道；另有 1 份组卷与 1 份学习报告。`)
  console.log('\n启动演示服务（PowerShell；不要加载含真实密码的 .env，也不要用 start-cuoti.ps1）：')
  console.log(`  $env:CUOTI_HOME='${home}'`)
  console.log(`  $env:CUOTI_MONGO_AUTOSYNC='0'`)
  console.log(`  $env:CUOTI_WEB_PORT='8790'`)
  console.log('  node server.js')
  console.log('然后浏览器打开 http://127.0.0.1:8790/ ；新版界面：http://127.0.0.1:8790/app/')
  console.log(`清理测试数据：CUOTI_SEED_DB='${dbName}' node scripts/dev-seed.mjs --drop（临时目录可手动删除）`)
  return 0
}

const invokedDirectly = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
if (invokedDirectly) {
  // 无论成功还是提前返回（如已有数据/未就绪），都必须显式退出：
  // lib/mongo-store.js 的 MongoClient 会保持事件循环，否则 CLI 会挂住不退出。
  main().then(code => { process.exit(code) }).catch(error => {
    console.error(`种子脚本失败：${error?.message || error}`)
    process.exit(1)
  })
}
