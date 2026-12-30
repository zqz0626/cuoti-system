#!/usr/bin/env node
/**
 * Playwright webServer 启动脚本：用 Java（Spring Boot jar）运行 E2E 后端。
 * 需要先构建 jar（在 backend-java 下执行 `mvn -DskipTests package`）。
 * 环境变量（CUOTI_HOME、MONGODB_URI/MONGODB_DB、端口等）由 playwright.config.ts 注入。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..', '..')
const jar = path.join(root, 'backend-java', 'target', 'cuoti-web-server-0.1.0-SNAPSHOT.jar')
if (!fs.existsSync(jar)) {
  console.error(`缺少 Java 可执行 jar：${jar}\n请先在 backend-java 目录执行：mvn -DskipTests package`)
  process.exit(1)
}

function resolveJava() {
  const home = process.env.JAVA_HOME
  const exe = process.platform === 'win32' ? 'java.exe' : 'java'
  if (home) {
    const candidate = path.join(home, 'bin', exe)
    if (fs.existsSync(candidate)) return candidate
  }
  const fallback = process.platform === 'win32' ? 'G:\\dev-tools\\jdk\\bin\\java.exe' : ''
  if (fallback && fs.existsSync(fallback)) return fallback
  return exe
}

const tmpDir = path.join(here, '.tmp-e2e-java-tmp')
fs.rmSync(tmpDir, { recursive: true, force: true })
fs.mkdirSync(tmpDir, { recursive: true })
const publicDir = path.join(root, 'public')

const child = spawn(resolveJava(), [
  '-Duser.timezone=Asia/Shanghai',
  `-Djava.io.tmpdir=${tmpDir}`,
  '-jar', jar,
], {
  cwd: path.join(root, 'backend-java'),
  stdio: 'inherit',
  env: {
    ...process.env,
    CUOTI_PUBLIC_DIR: publicDir,
    TZ: 'Asia/Shanghai',
  },
})
child.on('error', error => {
  console.error('启动 Java E2E 服务失败：', error.message)
  process.exit(1)
})
child.on('exit', code => process.exit(code ?? 0))
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => { try { child.kill(signal) } catch { /* 忽略 */ } })
}
void os
