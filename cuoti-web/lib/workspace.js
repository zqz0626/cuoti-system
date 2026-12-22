import { AsyncLocalStorage } from 'node:async_hooks'

const storage = new AsyncLocalStorage()

export function enterWorkspace(ownerId) {
  storage.enterWith({ ownerId: ownerId ? String(ownerId) : null })
}

export function currentOwnerId() {
  return storage.getStore()?.ownerId || null
}
