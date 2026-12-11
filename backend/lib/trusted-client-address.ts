import { isIP } from "node:net";

export function trustedClientAddress(headers: Headers, headerName: string | undefined,
  production: boolean): string | null {
  if (!headerName && !production) return "local-development";
  const address = headerName ? headers.get(headerName)?.trim() : null;
  return address && isIP(address) ? address : null;
}
