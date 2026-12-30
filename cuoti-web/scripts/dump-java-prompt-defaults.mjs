#!/usr/bin/env node
/**
 * 将 Node 侧 lib/analysis-prompts.js 的默认场景/标准/大纲导出为 Java 资源，
 * 避免 Java PromptDefaults 与 Node 的默认提示词出现偏差。
 * 用法（在 cuoti-web/）：npm run java:sync-prompts
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  DEFAULT_PROMPT_SCENARIO_IDS,
  DEFAULT_SCENARIOS,
  DEFAULT_STANDARDS,
  IMAGE_ROLES,
  SCENARIO_DEFAULT_STANDARDS,
} from '../lib/analysis-prompts.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const target = path.join(root, 'backend-java', 'src', 'main', 'resources', 'analysis-prompts-defaults.json')
const payload = {
  scenarioIds: DEFAULT_PROMPT_SCENARIO_IDS,
  standards: DEFAULT_STANDARDS,
  scenarioDefaults: SCENARIO_DEFAULT_STANDARDS,
  scenarios: DEFAULT_SCENARIOS,
  imageRoles: IMAGE_ROLES,
}
fs.writeFileSync(target, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
console.log(`已同步 Java 默认提示词资源：${path.relative(root, target)}`)
