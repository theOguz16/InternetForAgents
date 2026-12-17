import { type Manifest } from "../../packages/capabilities/manifest.js";
import { type RegistryCard } from "../../packages/capabilities/agent-card.js";
export interface ManifestRegistrationRequest {
  readonly kind: "manifest";
  readonly cardUrl: URL;
  readonly manifestUrl: URL;
}

export type RegistrationRequest = ManifestRegistrationRequest;

export interface ManifestAgentRegistration {
  readonly kind: "manifest";
  readonly cardUrl: string;
  readonly name: string;
  readonly endpoint: string;
  readonly profiles: string[];
  readonly registeredAt: string;
  readonly manifestUrl: string;
  readonly manifest: Manifest;
}

export type AgentRegistration = ManifestAgentRegistration;

export interface BaseAgentEntry {
  id: string;
  cardUrl: string;
  name: string;
  profiles: string[];
  endpoint: string;
  registeredAt: string;
}

export interface ManifestAgentEntry extends BaseAgentEntry {
  manifestUrl: string;
  manifest: Manifest;
  capabilityDigests: Record<string, string>;
}

export type Entry = ManifestAgentEntry;

export class RegistrationRequestError extends Error {
  constructor(readonly status: 400 | 422, readonly code: string) {
    super(code);
  }
}

/**
 * Kayıt türünü diskten okunan mevcut snapshot'larla geriye uyumlu biçimde ayırır:
 * wire/SQLite JSON'una yeni bir discriminator alanı eklenmez.
 */
export function isManifestEntry(entry: Entry): entry is ManifestAgentEntry {
  return entry.manifest !== undefined;
}

export function parseRegistrationRequest(body: unknown, allowedOrigins: Set<string>): RegistrationRequest {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new RegistrationRequestError(400, "invalid_registration");
  }
  const record = body as Record<string, unknown>;
  if (typeof record.cardUrl !== "string" || Object.keys(record).some(key => !["cardUrl", "manifestUrl"].includes(key))) {
    throw new RegistrationRequestError(400, "invalid_registration");
  }
  let cardUrl: URL;
  try {
    cardUrl = new URL(record.cardUrl);
  } catch {
    throw new RegistrationRequestError(422, "card_validation_failed");
  }
  if (
    !allowedOrigins.has(cardUrl.origin)
    || cardUrl.username
    || cardUrl.password
    || cardUrl.pathname !== "/.well-known/agent-card.json"
    || cardUrl.search
    || cardUrl.hash
  ) {
    throw new RegistrationRequestError(422, "card_url_not_allowed");
  }
  if (record.manifestUrl === undefined) {
    return { kind: "manifest", cardUrl, manifestUrl: new URL("/ifa/capabilities.json", cardUrl) };
  }
  // Mevcut HTTP kontratıyla uyum için string olmayan veya geçersiz manifestUrl 422 döner.
  if (typeof record.manifestUrl !== "string") {
    throw new RegistrationRequestError(422, "card_validation_failed");
  }
  let manifestUrl: URL;
  try {
    manifestUrl = new URL(record.manifestUrl);
  } catch {
    throw new RegistrationRequestError(422, "card_validation_failed");
  }
  if (
    manifestUrl.origin !== cardUrl.origin
    || manifestUrl.username
    || manifestUrl.password
    || manifestUrl.pathname !== "/ifa/capabilities.json"
    || manifestUrl.search
    || manifestUrl.hash
  ) {
    throw new RegistrationRequestError(422, "card_validation_failed");
  }
  return { kind: "manifest", cardUrl, manifestUrl };
}

/**
 * Manifestli kayıtta desteklenen yetenekler yalnızca doğrulanmış manifestteki
 * capability kimliklerinden üretilir; karttaki ek skill'ler sızdırılmaz ve yeni
 * namespace'ler sabit listeye takılmadan korunur.
 */
export function createManifestRegistration(
  card: RegistryCard,
  cardUrl: URL,
  manifest: Manifest,
  manifestUrl: URL,
  registeredAt: string,
): ManifestAgentRegistration {
  return {
    kind: "manifest",
    cardUrl: cardUrl.href,
    name: card.name,
    endpoint: card.endpoint,
    profiles: manifest.capabilities.map(cap => cap.id),
    registeredAt,
    manifestUrl: manifestUrl.href,
    manifest,
  };
}

export function matchesProfileFilter(entry: Entry, profile: string): boolean {
  if (isManifestEntry(entry)) {
    return entry.manifest.capabilities.some(cap => cap.id === profile);
  }
  return false;
}
