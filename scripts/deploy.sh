#!/usr/bin/env bash
# Idempotent deploy of grok-morning-digest on the free Cloudflare Workers plan.
# Reads CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, and ACCESS_EMAIL from the
# environment. Never prints the API token. Does not set INGEST_TOKEN.
set -euo pipefail

cd "$(dirname "$0")/.."

unset DEBUG
export CI=1
export WRANGLER_LOG=warn

if ! command -v curl >/dev/null 2>&1 || ! command -v jq >/dev/null 2>&1 || ! command -v npx >/dev/null 2>&1; then
  echo "scripts/deploy.sh needs curl, jq, and npx on PATH." >&2
  exit 1
fi

require_env() {
  local name="$1"
  if [[ -z "${!name:-}" ]]; then
    echo "Missing required environment variable: ${name}" >&2
    exit 1
  fi
}

require_env CLOUDFLARE_API_TOKEN
require_env CLOUDFLARE_ACCOUNT_ID
require_env ACCESS_EMAIL

if [[ ! "${ACCESS_EMAIL}" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]]; then
  echo "ACCESS_EMAIL must look like an email address." >&2
  exit 1
fi

API_CODE=""
API_BODY=""

api() {
  local method="$1"
  local path="$2"
  local data="${3:-}"
  local tmp code
  tmp="$(mktemp)"
  if [[ -n "${data}" ]]; then
    code="$(
      curl -sS -o "${tmp}" -w "%{http_code}" -X "${method}" \
        -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
        -H "Content-Type: application/json" \
        --data "${data}" \
        "https://api.cloudflare.com/client/v4${path}"
    )"
  else
    code="$(
      curl -sS -o "${tmp}" -w "%{http_code}" -X "${method}" \
        -H "Authorization: Bearer ${CLOUDFLARE_API_TOKEN}" \
        -H "Content-Type: application/json" \
        "https://api.cloudflare.com/client/v4${path}"
    )"
  fi
  API_CODE="${code}"
  API_BODY="$(cat "${tmp}")"
  rm -f "${tmp}"
}

api_ok() {
  [[ "${API_CODE}" =~ ^2 ]] && [[ "$(jq -r '.success // false' <<<"${API_BODY}")" == "true" ]]
}

fail_api() {
  local what="$1"
  echo "${what} failed (HTTP ${API_CODE})." >&2
  jq -r '.errors[]? | "\(.code // "") \(.message // "")"' <<<"${API_BODY}" >&2 || true
  exit 1
}

echo "Checking Zero Trust organization..."
api GET "/accounts/${CLOUDFLARE_ACCOUNT_ID}/access/organizations"
if [[ "${API_CODE}" == "401" || "${API_CODE}" == "403" ]]; then
  echo "The API token cannot read the Zero Trust organization (HTTP ${API_CODE})." >&2
  echo "Grant it Access Organizations Read, Access Apps and Policies Write, Workers Scripts Write, and D1 Write." >&2
  echo "Nothing was deployed." >&2
  exit 1
fi

auth_domain=""
if api_ok; then
  auth_domain="$(jq -r '.result.auth_domain // empty' <<<"${API_BODY}")"
fi

if [[ -z "${auth_domain}" ]]; then
  cat >&2 <<'EOF'
No Cloudflare Zero Trust organization on this account.
Enable the free Zero Trust plan and create a team before deploying:
  https://one.dash.cloudflare.com/
Pick a team name. The free plan includes One-time PIN login.
Then re-run scripts/deploy.sh.
Nothing was deployed, so the reader is not left on the public internet without Access in front of it.
EOF
  exit 1
fi

if [[ ! "${auth_domain}" =~ ^[a-z0-9][a-z0-9.-]*\.cloudflareaccess\.com$ ]]; then
  echo "Unexpected Zero Trust team domain. Refusing to continue." >&2
  exit 1
fi

echo "Checking workers.dev subdomain..."
api GET "/accounts/${CLOUDFLARE_ACCOUNT_ID}/workers/subdomain"
if [[ "${API_CODE}" == "401" || "${API_CODE}" == "403" ]]; then
  echo "The API token cannot read the workers.dev subdomain (HTTP ${API_CODE})." >&2
  echo "Nothing was deployed." >&2
  exit 1
fi

subdomain=""
if api_ok; then
  subdomain="$(jq -r '.result.subdomain // empty' <<<"${API_BODY}")"
fi
if [[ -z "${subdomain}" ]]; then
  cat >&2 <<'EOF'
This account has no workers.dev subdomain yet.
Open the Workers dashboard and accept the free workers.dev subdomain, then re-run scripts/deploy.sh.
  https://dash.cloudflare.com/?to=/:account/workers/overview
Nothing was deployed.
EOF
  exit 1
fi

worker_name="$(sed -n 's/^name = "\([^"]*\)"$/\1/p' wrangler.toml)"
worker_name="${worker_name%%$'\n'*}"
if [[ -z "${worker_name}" || ! "${worker_name}" =~ ^[a-z0-9][a-z0-9-]*$ ]]; then
  echo "Could not read a workers.dev-safe name from wrangler.toml." >&2
  exit 1
fi
if [[ ! "${subdomain}" =~ ^[a-z0-9-]+$ ]]; then
  echo "Unexpected workers.dev subdomain. Refusing to continue." >&2
  exit 1
fi

host="${worker_name}.${subdomain}.workers.dev"
url="https://${host}"

echo "Ensuring D1 database morning-digest..."
db_id=""
page=1
while [[ "${page}" -le 20 && -z "${db_id}" ]]; do
  api GET "/accounts/${CLOUDFLARE_ACCOUNT_ID}/d1/database?page=${page}&per_page=100"
  if ! api_ok; then
    fail_api "Listing D1 databases"
  fi
  db_id="$(jq -r --arg name "morning-digest" '[.result[]? | select(.name == $name) | (.uuid // .database_id // empty)] | first // empty' <<<"${API_BODY}")"
  count="$(jq -r '.result | length' <<<"${API_BODY}")"
  if [[ -z "${count}" ]]; then
    count=0
  fi
  if [[ -n "${db_id}" || "${count}" -lt 100 ]]; then
    break
  fi
  page=$((page + 1))
done

if [[ -z "${db_id}" ]]; then
  api POST "/accounts/${CLOUDFLARE_ACCOUNT_ID}/d1/database" '{"name":"morning-digest"}'
  if ! api_ok; then
    fail_api "Creating D1 database morning-digest"
  fi
  db_id="$(jq -r '.result.uuid // .result.database_id // empty' <<<"${API_BODY}")"
fi

if [[ ! "${db_id}" =~ ^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$ ]]; then
  echo "Refusing to write an unexpected D1 database id into wrangler.toml." >&2
  exit 1
fi

sed -i "s/^database_id = \".*\"/database_id = \"${db_id}\"/" wrangler.toml

echo "Applying remote D1 migrations..."
npx --no-install wrangler d1 migrations apply morning-digest --remote --force

echo "Deploying the worker. UI routes stay closed until Access vars are set."
npx --no-install wrangler deploy

find_app_id() {
  local want="$1"
  local page_no=1
  local found=""
  local count=0
  while [[ "${page_no}" -le 20 && -z "${found}" ]]; do
    api GET "/accounts/${CLOUDFLARE_ACCOUNT_ID}/access/apps?page=${page_no}&per_page=100"
    if ! api_ok; then
      fail_api "Listing Access applications"
    fi
    found="$(jq -r --arg name "${want}" '[.result[]? | select(.name == $name) | .id] | first // empty' <<<"${API_BODY}")"
    count="$(jq -r '.result | length' <<<"${API_BODY}")"
    if [[ -z "${count}" ]]; then
      count=0
    fi
    if [[ -n "${found}" || "${count}" -lt 100 ]]; then
      break
    fi
    page_no=$((page_no + 1))
  done
  printf '%s' "${found}"
}

upsert_app() {
  local name="$1"
  local payload="$2"
  local existing
  existing="$(find_app_id "${name}")"
  if [[ -n "${existing}" ]]; then
    api PUT "/accounts/${CLOUDFLARE_ACCOUNT_ID}/access/apps/${existing}" "${payload}"
  else
    api POST "/accounts/${CLOUDFLARE_ACCOUNT_ID}/access/apps" "${payload}"
  fi
  if ! api_ok; then
    fail_api "Saving Access application ${name}"
  fi
}

allow_payload="$(
  jq -n \
    --arg name "morning-digest" \
    --arg domain "${host}" \
    --arg email "${ACCESS_EMAIL}" \
    '{
      name: $name,
      type: "self_hosted",
      domain: $domain,
      session_duration: "168h",
      http_only_cookie_attribute: true,
      same_site_cookie_attribute: "lax",
      app_launcher_visible: false,
      destinations: [{ type: "public", uri: $domain }],
      policies: [{
        name: "Allow owner",
        decision: "allow",
        precedence: 1,
        include: [{ email: { email: $email } }]
      }]
    }'
)"

# self_hosted_domains was removed after 2025-11-21. destinations is the supported field.
echo "Creating or updating the Access application for ${host}..."
upsert_app "morning-digest" "${allow_payload}"
aud="$(jq -r '.result.aud // empty' <<<"${API_BODY}")"
if [[ -z "${aud}" || ! "${aud}" =~ ^[A-Za-z0-9_-]+$ ]]; then
  echo "Access did not return an audience tag. UI vars were not set." >&2
  exit 1
fi

bypass_payload="$(
  jq -n \
    --arg host "${host}" \
    '{
      name: "morning-digest-api-bypass",
      type: "self_hosted",
      domain: ($host + "/api/digests"),
      session_duration: "24h",
      destinations: [
        { type: "public", uri: ($host + "/api/digests") },
        { type: "public", uri: ($host + "/api/health") }
      ],
      policies: [{
        name: "Bypass ingest and health",
        decision: "bypass",
        precedence: 1,
        include: [{ everyone: {} }]
      }]
    }'
)"

echo "Creating or updating the bypass for /api/digests and /api/health..."
upsert_app "morning-digest-api-bypass" "${bypass_payload}"

write_var() {
  local key="$1"
  local value="$2"
  if grep -q "^${key} = " wrangler.toml; then
    sed -i "s|^${key} = \".*\"|${key} = \"${value}\"|" wrangler.toml
  else
    printf '%s = "%s"\n' "${key}" "${value}" >> wrangler.toml
  fi
}

write_var ACCESS_TEAM_DOMAIN "${auth_domain}"
write_var ACCESS_AUD "${aud}"

echo "Redeploying with ACCESS_TEAM_DOMAIN and ACCESS_AUD..."
npx --no-install wrangler deploy

echo "Worker URL: ${url}"
echo "Access team: ${auth_domain}"
echo "Sign in as ${ACCESS_EMAIL}. One-time PIN is the free login method."
echo "This script does not set INGEST_TOKEN. Set it yourself with:"
echo "  npx wrangler secret put INGEST_TOKEN"
