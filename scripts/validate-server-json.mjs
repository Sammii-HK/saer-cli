#!/usr/bin/env node
// A local check of server.json for the official MCP Registry, against the rules the registry's published schema and
// quickstart state. It is NOT the official validator: run `mcp-publisher validate` (https://github.com/modelcontextprotocol/registry)
// before publishing. What it checks: required fields, the name's shape, the 100-character description limit, that the
// name equals `mcpName` in the npm package, that the version and identifier match the package, and that no field outside
// the schema's property lists is used.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const server = JSON.parse(fs.readFileSync(path.join(root, "server.json"), "utf8"));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "packages/saer-cli/package.json"), "utf8"));
const errors = [];
const need = (ok, message) => { if (!ok) errors.push(message); };

const TOP = ["$schema", "_meta", "description", "icons", "name", "packages", "remotes", "repository", "title", "version", "websiteUrl"];
const PKG = ["environmentVariables", "fileSha256", "identifier", "packageArguments", "registryBaseUrl", "registryType", "runtimeArguments", "runtimeHint", "transport", "version"];
for (const k of Object.keys(server)) need(TOP.includes(k), `server.json: unknown field ${k}`);
for (const k of ["name", "description", "version"]) need(typeof server[k] === "string" && server[k], `server.json: ${k} is required`);
need(/^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/.test(server.name || ""), "server.json: name must look like io.github.<owner>/<name>");
need(/^io\.github\.[A-Za-z0-9-]+\//.test(server.name || ""), "server.json: with GitHub sign-in the name must start with io.github.<your GitHub login>/");
need((server.description || "").length >= 1 && server.description.length <= 100, `server.json: description is ${(server.description || "").length} characters, the limit is 100`);
need(server.name === pkg.mcpName, `server.json name (${server.name}) must equal mcpName in package.json (${pkg.mcpName})`);
need(server.version === pkg.version, `server.json version (${server.version}) must equal the package version (${pkg.version})`);
need(server.repository?.url && server.repository?.source === "github", "server.json: repository needs url and source");
need(Array.isArray(server.packages) && server.packages.length > 0, "server.json: no packages");
for (const p of server.packages || []) {
  for (const k of Object.keys(p)) need(PKG.includes(k), `server.json package: unknown field ${k}`);
  need(p.registryType === "npm" && p.identifier === pkg.name, `server.json package must be npm ${pkg.name}`);
  need(p.version === pkg.version, "server.json package version must equal the package version");
  need(p.transport?.type === "stdio", "server.json package transport must be stdio");
}
if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`server.json ok (${server.name}, description ${server.description.length} characters). Not the official validator: run mcp-publisher validate before publishing.`);
