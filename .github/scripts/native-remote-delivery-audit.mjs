import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export const REMOTE_TARGETS = Object.freeze([
  { environment: "dev", name: "vyracare-app-dashboard-mfe", host: "d2pa8v44197z59" },
  { environment: "dev", name: "vyracare-app-user-mfe", host: "d2710smrq75ddz" },
  { environment: "dev", name: "vyracare-app-profile-mfe", host: "d1lpmzrhig7ps0" },
  { environment: "dev", name: "vyracare-app-proceedings-mfe", host: "ditp5s2gar1bq" },
  { environment: "dev", name: "vyracare-app-finance-mfe", host: "d1kcvdw68tlji9" },
  { environment: "hml", name: "vyracare-app-dashboard-mfe", host: "d15yqd5pbrwdud" },
  { environment: "hml", name: "vyracare-app-user-mfe", host: "d2bd6w4o0b92ro" },
  { environment: "hml", name: "vyracare-app-profile-mfe", host: "d2o78hztoi8xc" },
  { environment: "hml", name: "vyracare-app-proceedings-mfe", host: "d2r7wwi7l31m8c" },
  { environment: "hml", name: "vyracare-app-finance-mfe", host: "d1iy4ytzngbghf" },
  { environment: "production", name: "vyracare-app-dashboard-mfe", host: "d3sds5ygadkhv7" },
  { environment: "production", name: "vyracare-app-user-mfe", host: "d4k830p3xjyw0" },
  { environment: "production", name: "vyracare-app-profile-mfe", host: "d3n9hgo8cj0zs0" },
  { environment: "production", name: "vyracare-app-proceedings-mfe", host: "d3rrv346gf00mj" },
  { environment: "production", name: "vyracare-app-finance-mfe", host: "d1e1d7c97pcu7b" },
]);

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export function validateJsonResponse(headers, kind) {
  const contentType = (headers.get("content-type") || "").toLowerCase();
  const allowedOrigin = headers.get("access-control-allow-origin");
  const cacheControl = (headers.get("cache-control") || "").toLowerCase();
  assert(contentType.includes("application/json"), kind + " content-type is not JSON");
  assert(allowedOrigin === "*", kind + " CORS header is not the expected public wildcard");
  if (kind === "pointer") {
    assert(cacheControl.includes("no-cache"), "pointer must be revalidated rather than cached as a release");
    assert(!cacheControl.includes("immutable"), "pointer must not be immutable");
  } else {
    const maxAge = cacheControl.match(/max-age=(\d+)/);
    assert(cacheControl.includes("immutable"), "versioned entry must be immutable");
    assert(maxAge && Number(maxAge[1]) >= 86400, "versioned entry max-age must be at least one day");
  }
}

export function validatePointer(pointer, target, pointerUrl) {
  assert(pointer && typeof pointer === "object", "pointer is not an object");
  assert(pointer.environment === target.environment, "pointer environment does not match target");
  assert(typeof pointer.nativeEntry === "string", "pointer nativeEntry is missing");
  const entryUrl = new URL(pointer.nativeEntry);
  const pointerOrigin = new URL(pointerUrl);
  assert(entryUrl.protocol === "https:", "nativeEntry must use HTTPS");
  assert(entryUrl.origin === pointerOrigin.origin, "nativeEntry host must match its pointer host");
  const expectedPath = new RegExp("^/releases/" + target.environment + "/[^/]+/[a-f0-9]{64}/native/remoteEntry\\.json$");
  assert(expectedPath.test(entryUrl.pathname), "nativeEntry must use the environment-scoped immutable release path");
  return entryUrl;
}

export function validateManifest(manifest, target) {
  assert(manifest && typeof manifest === "object", "remote manifest is not an object");
  assert(manifest.name === target.name, "remote manifest name does not match target");
  const exposeKeys = Array.isArray(manifest.exposes) ? manifest.exposes.map((item) => item?.key) : [];
  assert(exposeKeys.includes("./App"), "remote manifest is missing ./App");
  assert(exposeKeys.includes("./Routes"), "remote manifest is missing ./Routes");
}

async function getJson(url, kind) {
  const response = await fetch(url, { headers: { Origin: "https://localhost" }, signal: AbortSignal.timeout(20000) });
  assert(response.status === 200, kind + " returned HTTP " + response.status);
  validateJsonResponse(response.headers, kind);
  return response.json();
}

export async function auditTarget(target, fetchJson = getJson) {
  const pointerUrl = "https://" + target.host + ".cloudfront.net/pointers/" + target.environment + "/current.json";
  const pointer = await fetchJson(pointerUrl, "pointer");
  const entryUrl = validatePointer(pointer, target, pointerUrl);
  const manifest = await fetchJson(entryUrl, "entry");
  validateManifest(manifest, target);
  return { environment: target.environment, name: target.name, pointerHost: target.host, entryPath: entryUrl.pathname };
}

export async function runAudit() {
  const results = await Promise.allSettled(REMOTE_TARGETS.map((target) => auditTarget(target)));
  let failures = 0;
  for (let index = 0; index < results.length; index += 1) {
    const result = results[index];
    const target = REMOTE_TARGETS[index];
    if (result.status === "fulfilled") {
      console.log("PASS " + result.value.environment + " " + result.value.name + " pointer/entry 200, cache and CORS valid");
    } else {
      failures += 1;
      console.error("FAIL " + target.environment + " " + target.name + ": " + result.reason.message);
    }
  }
  console.log("Native remote audit: " + (results.length - failures) + "/" + results.length + " remotes passed");
  if (failures > 0) process.exitCode = 1;
  return { passed: results.length - failures, total: results.length };
}

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : "";
if (invokedPath && fileURLToPath(import.meta.url) === invokedPath) {
  await runAudit();
}