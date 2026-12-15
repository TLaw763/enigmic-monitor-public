/**
 * Whether `next` is the same website as `current` for the purpose of trusting
 * it with that site's secrets: the same hostname (ignoring a leading "www."),
 * over https unless `current` itself was plain http. Unparseable URLs never match.
 */
export function isSameSite(current: string, next: string): boolean {
  let a: URL;
  let b: URL;
  try {
    a = new URL(current);
    b = new URL(next);
  } catch {
    return false;
  }
  if (b.protocol !== "https:" && b.protocol !== a.protocol) return false;
  if (b.protocol !== "https:" && b.protocol !== "http:") return false;
  return bareHost(a) === bareHost(b);
}

function bareHost(url: URL): string {
  return url.hostname.toLowerCase().replace(/^www\./, "");
}
