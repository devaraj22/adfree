const BLOCKED_HOSTNAMES = new Set(['localhost', 'localhost.localdomain']);

function isPrivateOrReservedIpv4(host: string): boolean {
  const parts = host.split('.');
  if (parts.length !== 4) return false;
  const nums = parts.map((p) => (/^\d{1,3}$/.test(p) ? Number(p) : NaN));
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;

  const [a, b] = nums as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
  if (a === 169 && b === 254) return true; // Link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
  if (a === 192 && b === 168) return true; // RFC1918
  if (a >= 224) return true; // Multicast & reserved
  return false;
}

function isPrivateOrReservedIpv6(rawHost: string): boolean {
  const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
  if (!host.includes(':')) return false;
  if (host === '::' || host === '::1') return true;
  if (host.startsWith('fc') || host.startsWith('fd')) return true; // ULA fc00::/7
  if (host.startsWith('fe8') || host.startsWith('fe9') || host.startsWith('fea') || host.startsWith('feb')) {
    return true; // Link-local fe80::/10
  }
  if (host.startsWith('::ffff:')) {
    const tail = host.slice(7);
    if (isPrivateOrReservedIpv4(tail)) return true;
    // URL parser normalizes IPv4-mapped IPv6 addresses to two hex groups (e.g. 7f00:1)
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1]!, 16);
      const lo = parseInt(hexMatch[2]!, 16);
      const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateOrReservedIpv4(ipv4);
    }
  }
  return false;
}

/**
 * Validates that a remote filter-list URL uses HTTPS and targets a public host
 * (blocking embedded credentials, loopback, RFC1918 private, link-local, and local TLDs).
 */
export function validateRemoteSubscriptionUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid subscription URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS subscription URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Subscription URLs must not contain embedded credentials.');
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  if (
    !host ||
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    isPrivateOrReservedIpv4(host) ||
    isPrivateOrReservedIpv6(host)
  ) {
    throw new Error('Private, loopback, or local network subscription URLs are not permitted.');
  }

  return parsed;
}

export function isAllowedRemoteSubscriptionUrl(rawUrl: string): boolean {
  try {
    validateRemoteSubscriptionUrl(rawUrl);
    return true;
  } catch {
    return false;
  }
}
