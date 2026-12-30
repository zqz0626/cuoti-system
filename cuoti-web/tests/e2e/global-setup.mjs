import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { MongoClient } from 'mongodb'

const here = path.dirname(fileURLToPath(import.meta.url))

export const e2eHome = path.join(here, '.tmp-e2e-home')

export function e2eMongoConfig() {
  const uri = process.env.CUOTI_TEST_MONGODB_URI || process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017'
  const dbName = process.env.CUOTI_E2E_DB || 'cuoti_e2e'
  return { uri, dbName }
}

/** 每次 E2E 使用独立的临时 CUOTI_HOME 和临时 Mongo 库，绝不触碰真实数据。 */
export default async function globalSetup() {
  const { uri, dbName } = e2eMongoConfig()
  fs.rmSync(e2eHome, { recursive: true, force: true })
  fs.mkdirSync(path.join(e2eHome, 'library'), { recursive: true })
  fs.writeFileSync(path.join(e2eHome, 'config.json'), JSON.stringify({ root: path.join(e2eHome, 'library') }), 'utf8')

  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 4000 })
  try {
    await client.connect()
  } catch (error) {
    throw new Error(`E2E 需要可用的 MongoDB（${uri}）：${error.message}`)
  }
  try {
    await client.db(dbName).dropDatabase()
  } finally {
    await client.close()
  }
}
