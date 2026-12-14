import { initMongo, mongoEnabled, mongoStatus, syncFromFiles, closeMongo } from '../lib/mongo-store.js'

process.env.CUOTI_MONGO_AUTOSYNC = '0'
if (!mongoEnabled()) {
  console.error('MONGODB_URI 未设置')
  process.exit(1)
}
const ok = await initMongo()
if (!ok) {
  console.error(mongoStatus().error)
  process.exit(1)
}
try {
  const result = await syncFromFiles()
  console.log(`MongoDB 同步完成：${result.cards} 张题卡，${result.students} 个学生`)
  console.log(`数据库：${mongoStatus().database}`)
} finally {
  await closeMongo()
}
