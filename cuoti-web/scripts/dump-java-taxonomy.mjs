#!/usr/bin/env node
/**
 * 将 Node 侧 lib/taxonomy.json 原样复制为 Java 资源，
 * 供 TaxonomyService 提供 /api/taxonomy（年级、专题、知识点等）。
 * 用法（在 cuoti-web/）：npm run java:sync-taxonomy
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'lib', 'taxonomy.json')
const target = path.join(root, 'backend-java', 'src', 'main', 'resources', 'taxonomy.json')
fs.copyFileSync(source, target)
console.log(`已同步 Java 分类数据资源：${path.relative(root, target)}`)
