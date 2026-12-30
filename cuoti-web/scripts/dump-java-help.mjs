#!/usr/bin/env node
/**
 * 将 Node 侧 lib/docs/HELP.md、HELP-ADMIN.md 复制为 Java 资源，
 * 供 HelpController 提供的 GET /api/help 使用。
 * 用法（在 cuoti-web/）：npm run java:sync-help
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const targetDir = path.join(root, 'backend-java', 'src', 'main', 'resources', 'help')
fs.mkdirSync(targetDir, { recursive: true })
for (const name of ['HELP.md', 'HELP-ADMIN.md']) {
  fs.copyFileSync(path.join(root, 'lib', 'docs', name), path.join(targetDir, name))
}
console.log('已同步 Java 帮助文档资源：backend-java/src/main/resources/help/')
