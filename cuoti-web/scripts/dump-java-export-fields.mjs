#!/usr/bin/env node
/**
 * 将 Node 侧 lib/data-transfer.js 的导出字段清单（EXPORT_FIELD_GROUPS）导出为 Java 资源，
 * 避免 Java DataExportService 与 Node 的 selectedFields / README 字段标签出现偏差。
 * 用法（在 cuoti-web/）：npm run java:sync-export-fields
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { EXPORT_FIELD_GROUPS } from '../lib/data-transfer.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = path.join(root, 'backend-java', 'src', 'main', 'resources', 'export-field-groups.json')
fs.writeFileSync(target, `${JSON.stringify(EXPORT_FIELD_GROUPS, null, 2)}\n`, 'utf8')
const count = EXPORT_FIELD_GROUPS.flatMap(group => group.fields).length
console.log(`已同步 Java 导出字段清单（${EXPORT_FIELD_GROUPS.length} 组 / ${count} 个字段）：${path.relative(root, target)}`)
