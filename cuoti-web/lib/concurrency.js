/**
 * 进程内 FIFO 并发上限器。
 * 用于限制同时运行的 PDF 打印（Chromium 子进程）与模型请求数量，避免一次批量操作打满 CPU/内存或上游配额。
 * 注意：上限按 Node 进程生效；多实例部署时每个实例各有一份上限。
 */
export function createConcurrencyLimiter({ max = 1 } = {}) {
  const limit = Math.max(1, Math.floor(Number(max) || 1))
  let active = 0
  const waiting = []

  function release() {
    active -= 1
    const next = waiting.shift()
    if (next) {
      active += 1
      next()
    }
  }

  /**
   * 排队执行任务；任务返回 Promise 或普通值。
   * @template T
   * @param {() => T | Promise<T>} task
   * @returns {Promise<T>}
   */
  function run(task) {
    if (typeof task !== 'function') return Promise.reject(new TypeError('并发任务必须是函数'))
    return new Promise((resolve, reject) => {
      const start = () => {
        let result
        try {
          result = task()
        } catch (error) {
          release()
          reject(error)
          return
        }
        Promise.resolve(result).then(
          value => { release(); resolve(value) },
          error => { release(); reject(error) },
        )
      }
      if (active < limit) {
        active += 1
        start()
      } else {
        waiting.push(start)
      }
    })
  }

  return {
    run,
    get active() { return active },
    get pending() { return waiting.length },
    max: limit,
  }
}
