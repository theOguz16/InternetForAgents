export const graceMs = 30 * 24 * 3600 * 1000;
export function registryHeaders(owner?: string, publishedAt?: string): Record<string,string> {
  const token = process.env.REGISTRY_TOKEN;
  return token && owner ? {
    "x-ifa-registry": token, "x-ifa-owner": owner,
    ...(publishedAt && { "x-ifa-published": publishedAt }),
  } : {};
}
