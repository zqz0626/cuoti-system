import fs from 'node:fs'
import { MongoClient } from 'mongodb'
import { e2eHome, e2eMongoConfig } from './global-setup.mjs'

/** 清理临时 Mongo 库与临时设置目录。 */
export default async function globalTeardown() {
  const { uri, dbName } = e2eMongoConfig()
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 })
  try {
    await client.connect()
    await client.db(dbName).dropDatabase()
  } catch { /* 服务未启动时也可能走到这里 */ } finally {
    try { await client.close() } catch { /* 忽略 */ }
  }
  try { fs.rmSync(e2eHome, { recursive: true, force: true }) } catch { /* 忽略 */ }
}
