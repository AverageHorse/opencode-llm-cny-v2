import type { CredentialEntry } from "@opencode/client"
import { readFile, writeFile } from "node:fs/promises"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { isRecord } from "./utils.js"

/** OAuth credential normalized from either OpenCode V2's credential store or legacy auth files. */
export type StoredOAuthCredential = {
  access: string
  refresh: string
  expires: number
  accountId?: string
  enterpriseUrl?: string
}

export function defaultStateDir() {
  const base = process.env.XDG_STATE_HOME?.trim() || join(homedir(), ".local", "state")
  return join(base, "opencode")
}

/**
 * Extracts the active OAuth credential for an integration from V2's credential
 * store. Metadata keys are accepted in both camelCase and snake_case because
 * integrations differ in how they persist account information.
 */
export function oauthCredentialFromEntries(
  credentials: ReadonlyArray<CredentialEntry>,
  integrationID: string,
): StoredOAuthCredential | undefined {
  const entries = credentials
    .filter((item) => item.integrationID === integrationID)
    .sort((left, right) => Number(right.active) - Number(left.active))

  for (const entry of entries) {
    const value = entry.value
    if (value.type !== "oauth" || !value.access || !value.refresh) continue
    const metadata = isRecord(value.metadata) ? value.metadata : undefined
    const accountId = readString(metadata, "accountId") ?? readString(metadata, "account_id")
    const enterpriseUrl = readString(metadata, "enterpriseUrl") ?? readString(metadata, "enterprise_url")
    return {
      access: value.access,
      refresh: value.refresh,
      expires: typeof value.expires === "number" ? value.expires : 0,
      accountId,
      enterpriseUrl,
    }
  }
  return undefined
}

/** Reads the first parseable V2/V1 `auth.json` from the candidate data directories. */
export async function readAuthJson(stateDir: string): Promise<unknown | undefined> {
  const env = parseEnvAuth()
  if (env) return env

  for (const filePath of authCandidatePaths(stateDir)) {
    if (!filePath.endsWith("auth.json")) continue
    try {
      const parsed: unknown = JSON.parse(await readFile(filePath, "utf-8"))
      if (isRecord(parsed)) return parsed
    } catch {
      continue
    }
  }
  return undefined
}

function parseEnvAuth() {
  try {
    const parsed: unknown = JSON.parse(process.env.OPENCODE_AUTH_CONTENT ?? "null")
    return isRecord(parsed) ? parsed : undefined
  } catch {
    return undefined
  }
}

function readString(value: Record<string, unknown> | undefined, key: string) {
  const item = value?.[key]
  return typeof item === "string" && item.trim() !== "" ? item : undefined
}

export function authCandidatePaths(stateDir: string) {
  const candidates = new Set<string>([join(stateDir, "account.json")])
  const stateParent = dirname(stateDir)
  candidates.add(join(stateParent, "opencode", "account.json"))

  for (const base of [
    process.env.XDG_DATA_HOME,
    process.env.LOCALAPPDATA,
    process.env.APPDATA,
    join(homedir(), ".local", "share"),
    join(homedir(), "Library", "Application Support"),
  ]) {
    if (!base) continue
    candidates.add(join(base, "opencode", "account.json"))
    candidates.add(join(base, "opencode", "auth.json"))
  }

  return [...candidates]
}

export async function readOAuthCredential<T>(stateDir: string, parse: (value: unknown) => T | null): Promise<T | null> {
  const fromEnv = parse(JSON.parse(process.env.OPENCODE_AUTH_CONTENT ?? "null"))
  if (fromEnv) return fromEnv

  for (const filePath of authCandidatePaths(stateDir)) {
    try {
      const parsed = parse(JSON.parse(await readFile(filePath, "utf-8")))
      if (parsed) return parsed
    } catch {
      continue
    }
  }

  return null
}

export async function writeOAuthCredential(stateDir: string, update: (value: unknown) => unknown | null): Promise<boolean> {
  for (const filePath of authCandidatePaths(stateDir)) {
    try {
      const raw = await readFile(filePath, "utf-8")
      const next = update(JSON.parse(raw))
      if (!next) continue
      await writeFile(filePath, JSON.stringify(next, null, 2), "utf-8")
      return true
    } catch {
      continue
    }
  }
  return false
}
