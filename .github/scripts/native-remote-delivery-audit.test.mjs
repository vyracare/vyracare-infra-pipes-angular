import test from "node:test";
import assert from "node:assert/strict";
import {
  REMOTE_TARGETS,
  validateJsonResponse,
  validateManifest,
  validatePointer,
} from "./native-remote-delivery-audit.mjs";

const target = REMOTE_TARGETS[0];
const headers = (values) => new Headers(values);

test("pointer response requires no-cache JSON and public CORS", () => {
  assert.doesNotThrow(() => validateJsonResponse(headers({
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "cache-control": "no-cache",
  }), "pointer"));
});

test("versioned entry response requires immutable one-day cache", () => {
  assert.doesNotThrow(() => validateJsonResponse(headers({
    "content-type": "application/json; charset=utf-8",
    "access-control-allow-origin": "*",
    "cache-control": "public, max-age=86400, immutable",
  }), "entry"));
  assert.throws(() => validateJsonResponse(headers({
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "cache-control": "public, max-age=60",
  }), "entry"), /immutable/);
});

test("pointer must resolve to same-host HTTPS environment-scoped immutable path", () => {
  const pointer = {
    environment: "dev",
    nativeEntry: "https://d2pa8v44197z59.cloudfront.net/releases/dev/8c156422/" + "a".repeat(64) + "/native/remoteEntry.json",
  };
  assert.doesNotThrow(() => validatePointer(pointer, target, "https://d2pa8v44197z59.cloudfront.net/pointers/dev/current.json"));
  assert.throws(() => validatePointer({ ...pointer, nativeEntry: "http://d2pa8v44197z59.cloudfront.net/releases/dev/x/" + "a".repeat(64) + "/native/remoteEntry.json" }, target, "https://d2pa8v44197z59.cloudfront.net/pointers/dev/current.json"), /HTTPS/);
  assert.throws(() => validatePointer({ ...pointer, nativeEntry: "https://other.example/releases/dev/x/" + "a".repeat(64) + "/native/remoteEntry.json" }, target, "https://d2pa8v44197z59.cloudfront.net/pointers/dev/current.json"), /host/);
});

test("manifest must match the remote name and expose App and Routes", () => {
  assert.doesNotThrow(() => validateManifest({
    name: target.name,
    exposes: [{ key: "./App" }, { key: "./Routes" }],
  }, target));
  assert.throws(() => validateManifest({
    name: target.name,
    exposes: [{ key: "./App" }],
  }, target), /Routes/);
  assert.throws(() => validateManifest({
    name: "unexpected-remote",
    exposes: [{ key: "./App" }, { key: "./Routes" }],
  }, target), /name/);
});