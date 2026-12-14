import type { Context } from "hono";
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import type { Env } from "./env";

const jwksByIssuer = new Map<string, JWTVerifyGetKey>();

export function accessIssuer(teamDomain: string): string {
  let host = teamDomain.trim().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (!host.endsWith(".cloudflareaccess.com")) {
    host = `${host}.cloudflareaccess.com`;
  }
  return `https://${host}`;
}

export async function verifyAccessJwt(
  token: string,
  teamDomain: string,
  aud: string,
): Promise<boolean> {
  try {
    const issuer = accessIssuer(teamDomain);
    let jwks = jwksByIssuer.get(issuer);
    if (!jwks) {
      jwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
      jwksByIssuer.set(issuer, jwks);
    }
    await jwtVerify(token, jwks, {
      issuer,
      audience: aud,
      algorithms: ["RS256"],
      clockTolerance: 30,
    });
    return true;
  } catch {
    return false;
  }
}

async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [left, right] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(a)),
    crypto.subtle.digest("SHA-256", encoder.encode(b)),
  ]);
  const leftBytes = new Uint8Array(left);
  const rightBytes = new Uint8Array(right);
  let diff = 0;
  for (let i = 0; i < leftBytes.length; i++) {
    diff |= leftBytes[i]! ^ rightBytes[i]!;
  }
  return diff === 0;
}

export async function ingestAuthorized(
  authorization: string | undefined,
  secret: string | undefined,
): Promise<boolean> {
  if (!secret) return false;
  const match = /^Bearer\s+(\S+)\s*$/i.exec(authorization ?? "");
  const presented = match?.[1] ?? "";
  return timingSafeEqual(presented, secret);
}

export async function requireUiAccess(c: Context<{ Bindings: Env }>): Promise<Response | null> {
  if (c.env.DEV_BYPASS_AUTH === "1") return null;
  const team = c.env.ACCESS_TEAM_DOMAIN?.trim() ?? "";
  const aud = c.env.ACCESS_AUD?.trim() ?? "";
  if (!team || !aud) return c.text("Forbidden", 403);
  const jwt = c.req.header("Cf-Access-Jwt-Assertion");
  if (!jwt || !(await verifyAccessJwt(jwt, team, aud))) return c.text("Forbidden", 403);
  return null;
}
