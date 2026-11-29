const ADAPTERS = [
  {
    id: "netflix-restricted",
    domains: ["netflix.com"],
    restricted: true,
    termsUrl: "https://help.netflix.com/legal/termsofuse",
  },
  {
    id: "crunchyroll",
    domains: ["crunchyroll.com"],
    officialHosts: ["crunchyroll.com", "www.crunchyroll.com"],
    selectors: ["main", "article", "[role='main']", "#main-content", ".legal-content"],
    termsUrl: "https://www.crunchyroll.com/tos/",
  },
];

export function getSiteAdapter(value) {
  let hostname = "";
  try {
    hostname = new URL(value).hostname.toLowerCase();
  } catch {
    return { id: "generic", officialHosts: [], selectors: [] };
  }

  return (
    ADAPTERS.find((adapter) =>
      adapter.domains.some(
        (domain) => hostname === domain || hostname.endsWith(`.${domain}`)
      )
    ) || { id: "generic", officialHosts: [hostname], selectors: [] }
  );
}

function isPrivateAddress(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host.includes(":")) return true;

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".lan") ||
    host.endsWith(".corp") ||
    host.endsWith(".intranet") ||
    host.endsWith(".home.arpa") ||
    host.endsWith(".test") ||
    host.endsWith(".invalid")
  ) {
    return true;
  }

  const ipv4 = host.split(".");
  if (ipv4.length === 4 && ipv4.every((part) => /^\d+$/.test(part))) {
    const [a, b, c] = ipv4.map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 0 && c === 0) ||
      (a === 192 && b === 0 && c === 2) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113) ||
      a >= 224
    );
  }

  return false;
}

export function isSafeHttpUrl(value) {
  try {
    const url = new URL(value);
    return (
      (url.protocol === "https:" || url.protocol === "http:") &&
      !url.username &&
      !url.password &&
      !isPrivateAddress(url.hostname)
    );
  } catch {
    return false;
  }
}

export function isAllowedCandidateUrl(value, baseUrl, adapter) {
  if (!isSafeHttpUrl(value) || !isSafeHttpUrl(baseUrl)) return false;

  const candidate = new URL(value);
  const base = new URL(baseUrl);
  const allowedHosts = adapter?.officialHosts || [base.hostname];
  return (
    candidate.protocol === "https:" &&
    allowedHosts.includes(candidate.hostname)
  );
}

const TERMS_LABEL =
  /\b(terms(?:\s+and\s+conditions|\s+of\s+(?:service|use))?|user\s+agreement|subscriber\s+agreement|legal\s+terms)\b/i;
const EXCLUDED_LABEL = /\b(privacy|cookie|copyright|dmca|accessibility|login|sign.?in)\b/i;
const TERMS_PATH =
  /(?:^|\/)(?:tos|terms(?:-and-conditions|-of-(?:service|use))?|user-agreement|subscriber-agreement)(?:\/|$)/i;
const SENSITIVE_QUERY_PARAMETER =
  /^(?:access[_-]?token|auth(?:orization)?|code|credential|key|password|session(?:id)?|signature|token|jwt|x-amz-(?:credential|signature|security-token))$/i;

export function rankLegalLinks(links, baseUrl, adapter) {
  const candidates = [];
  const seen = new Set();

  for (const link of Array.isArray(links) ? links : []) {
    const label = String(link?.text || link?.ariaLabel || "").trim();
    let url;
    try {
      url = new URL(link?.href, baseUrl);
    } catch {
      continue;
    }

    url.hash = "";
    const href = url.href;
    const pathMatches = TERMS_PATH.test(url.pathname);
    const labelMatches = TERMS_LABEL.test(label);
    const hasSensitiveQuery = [...url.searchParams.keys()].some((key) =>
      SENSITIVE_QUERY_PARAMETER.test(key)
    );

    if (
      (!pathMatches && !labelMatches) ||
      EXCLUDED_LABEL.test(`${label} ${url.pathname}`) ||
      hasSensitiveQuery ||
      !isAllowedCandidateUrl(href, baseUrl, adapter) ||
      seen.has(href)
    ) {
      continue;
    }

    seen.add(href);
    candidates.push({
      url: href,
      label: label || url.pathname,
      isPdf: /\.pdf(?:$|[?#])/i.test(url.pathname),
      score: (labelMatches ? 4 : 0) + (pathMatches ? 3 : 0),
    });
  }

  return candidates
    .sort((a, b) => b.score - a.score || a.url.localeCompare(b.url))
    .slice(0, 5);
}
