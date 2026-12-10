#!/usr/bin/env node
// One source, every client.
//
// Each plugin under plugins/<name>/ is written once, as an Agent Plugins
// 1.0.0 package (https://agent-plugins.org): plugin.json, mcp.json, skills/.
// This script checks those files and generates everything client-specific
// from them:
//
//   plugins/<name>/.claude-plugin/plugin.json   Claude Code manifest
//   plugins/<name>/.codex-plugin/plugin.json    Codex manifest
//   plugins/<name>/.mcp.json                    Claude Code / Codex MCP config
//   .claude-plugin/marketplace.json             Claude Code catalog
//   .agents/plugins/marketplace.json            Codex catalog
//
// and packs the ChatGPT submission ZIP (scripts/openai.mjs).
//
// Usage:
//   node scripts/plugins.mjs sync          rewrite the generated files
//   node scripts/plugins.mjs check         fail if a source is invalid or a generated file is stale (CI);
//                                          lists what a ChatGPT submission still needs
//   node scripts/plugins.mjs pack <name>   write dist/<name>-<version>-chatgpt.zip, or list what's missing
//
// No dependencies: Node 22+ only.

import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { checkOpenAi, OPENAI, submissionFiles, zip } from "./openai.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PLUGINS_DIR = "plugins";

const SPEC_VERSION = "1.0.0";
const PLUGIN_SCHEMA = `https://agent-plugins.org/schemas/${SPEC_VERSION}/plugin.schema.json`;
const MCP_SCHEMA = `https://agent-plugins.org/schemas/${SPEC_VERSION}/mcp.schema.json`;

/** Our namespace under plugin.json "extensions" (Agent Plugins §5). */
const EXTENSION_KEY = "com.vbotickets.plugins";
const DEFAULT_CATEGORY = "Productivity";

/** The catalog this repo publishes. Install: `claude plugin install <plugin>@vbo`. */
const MARKETPLACE = {
	name: "vbo",
	displayName: "VBO Tickets",
	description: "Official VBO Tickets plugins: help center and tools for the VBO Tickets platform",
	owner: { name: "VBO Tickets" },
};

const PLUGIN_FIELDS = new Set([
	"$schema",
	"name",
	"version",
	"description",
	"author",
	"homepage",
	"repository",
	"license",
	"keywords",
	"extensions",
]);
const NAME_RE = /^[a-z0-9](?:[a-z0-9.-]{0,62}[a-z0-9])?$/;
const SKILL_NAME_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

const errors = [];
const fail = (where, message) => errors.push(`${where}: ${message}`);

async function readJson(path) {
	const where = relative(ROOT, path);
	try {
		return JSON.parse(await readFile(path, "utf8"));
	} catch (error) {
		fail(where, error.code === "ENOENT" ? "missing" : `not valid JSON (${error.message})`);
		return undefined;
	}
}

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

// ---------------------------------------------------------------- sources

function checkPlugin(dir, manifest) {
	const where = relative(ROOT, join(dir, "plugin.json"));
	if (!isObject(manifest)) return fail(where, "must be a JSON object");

	if (manifest.$schema !== PLUGIN_SCHEMA) fail(where, `$schema must be ${PLUGIN_SCHEMA}`);
	for (const key of Object.keys(manifest)) {
		if (!PLUGIN_FIELDS.has(key)) fail(where, `unknown field "${key}" (put client data under "extensions")`);
	}

	const { name } = manifest;
	if (typeof name !== "string" || !NAME_RE.test(name) || name.includes("--") || name.includes("..")) {
		fail(where, "name must be 1-64 chars of a-z 0-9 - . with no -- or .., starting and ending alphanumeric");
	} else if (name !== dir.split("/").at(-1)) {
		fail(where, `name "${name}" must match its folder name`);
	}

	// The spec only requires $schema and name; a published plugin needs more.
	if (typeof manifest.version !== "string" || !SEMVER_RE.test(manifest.version)) {
		fail(where, "version must be semver, e.g. 0.1.0");
	}
	for (const field of ["description", "homepage", "repository", "license"]) {
		if (typeof manifest[field] !== "string" || !manifest[field].trim()) fail(where, `${field} is required`);
	}
	if (!isObject(manifest.author) || typeof manifest.author.name !== "string") {
		fail(where, "author.name is required");
	}
	if (manifest.keywords !== undefined && !(Array.isArray(manifest.keywords) && manifest.keywords.every((k) => typeof k === "string"))) {
		fail(where, "keywords must be an array of strings");
	}
	if (manifest.extensions !== undefined && !isObject(manifest.extensions)) {
		fail(where, "extensions must be an object keyed by reverse-domain namespace");
	}
}

function checkMcp(dir, mcp) {
	const where = relative(ROOT, join(dir, "mcp.json"));
	if (!isObject(mcp)) return fail(where, "must be a JSON object");
	if (mcp.$schema !== MCP_SCHEMA) fail(where, `$schema must be ${MCP_SCHEMA} (same spec version as plugin.json)`);
	if (!isObject(mcp.mcpServers) || Object.keys(mcp.mcpServers).length === 0) {
		return fail(where, "mcpServers must list at least one server");
	}
	for (const [id, server] of Object.entries(mcp.mcpServers)) {
		const at = `${where} mcpServers.${id}`;
		if (!NAME_RE.test(id)) fail(at, "server id must be lowercase a-z 0-9 - .");
		if (!isObject(server)) {
			fail(at, "must be an object");
			continue;
		}
		if (server.type === "stdio") {
			fail(at, "stdio servers are not supported here yet: ship remote (streamable-http) servers");
			continue;
		}
		if (server.type !== "streamable-http" && server.type !== "sse") {
			fail(at, 'type must be "streamable-http" (or legacy "sse")');
			continue;
		}
		let url;
		try {
			url = new URL(server.url);
		} catch {
			fail(at, "url must be an absolute URL");
			continue;
		}
		if (url.protocol !== "https:") fail(at, "url must be https");
		if (server.headers !== undefined) {
			if (!isObject(server.headers)) fail(at, "headers must be an object");
			else if (Object.keys(server.headers).some((h) => h.toLowerCase() === "authorization")) {
				// A shipped Authorization header would be public, and stops clients starting OAuth.
				fail(at, "never ship an Authorization header: VBO servers sign in with OAuth");
			}
		}
	}
}

function parseFrontmatter(text) {
	const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
	if (!match) return undefined;
	const fields = {};
	for (const line of match[1].split(/\r?\n/)) {
		const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
		if (kv) fields[kv[1]] = kv[2].replace(/^(['"])(.*)\1$/, "$2").trim();
	}
	return fields;
}

async function checkSkills(dir) {
	const skillsDir = join(dir, "skills");
	if (!existsSync(skillsDir)) return false;
	const entries = (await readdir(skillsDir, { withFileTypes: true })).filter((e) => e.isDirectory());
	for (const entry of entries) {
		const file = join(skillsDir, entry.name, "SKILL.md");
		const where = relative(ROOT, file);
		if (!existsSync(file)) {
			fail(where, "missing (every folder in skills/ is one skill)");
			continue;
		}
		const front = parseFrontmatter(await readFile(file, "utf8"));
		if (!front) {
			fail(where, "needs YAML frontmatter with name and description");
			continue;
		}
		if (front.name !== entry.name || !SKILL_NAME_RE.test(front.name)) {
			fail(where, `name must be "${entry.name}" (lowercase a-z 0-9 -, matching its folder)`);
		}
		if (!front.description) fail(where, "description is required");
		else if (front.description.length > 1024) fail(where, "description must be at most 1024 characters");
	}
	return entries.length > 0;
}

// ---------------------------------------------------------------- generated

/** Agent Plugins server → the Claude Code / Codex `.mcp.json` shape. */
function clientServer(server) {
	const out = { type: server.type === "streamable-http" ? "http" : "sse", url: server.url };
	if (server.headers) out.headers = server.headers;
	return out;
}

function identity(manifest) {
	const out = {
		name: manifest.name,
		version: manifest.version,
		description: manifest.description,
		author: manifest.author,
		homepage: manifest.homepage,
		repository: manifest.repository,
		license: manifest.license,
	};
	if (manifest.keywords) out.keywords = manifest.keywords;
	return out;
}

function clientManifest(plugin) {
	const out = identity(plugin.manifest);
	if (plugin.hasSkills) out.skills = "./skills/";
	if (plugin.mcp) out.mcpServers = "./.mcp.json";
	return out;
}

/** Codex reads its listing from a root `interface`: the same one ChatGPT uses. */
function codexManifest(plugin) {
	const out = clientManifest(plugin);
	const ui = plugin.manifest.extensions?.[OPENAI]?.interface;
	if (ui) out.interface = ui;
	return out;
}

const categoryOf = (manifest) => manifest.extensions?.[EXTENSION_KEY]?.category ?? DEFAULT_CATEGORY;

function claudeMarketplace(plugins) {
	return {
		name: MARKETPLACE.name,
		owner: MARKETPLACE.owner,
		metadata: { description: MARKETPLACE.description },
		plugins: plugins.map(({ path, manifest }) => ({
			...identity(manifest),
			source: `./${path}`,
			category: categoryOf(manifest),
		})),
	};
}

function codexMarketplace(plugins) {
	return {
		name: MARKETPLACE.name,
		interface: { displayName: MARKETPLACE.displayName },
		plugins: plugins.map(({ path, manifest }) => ({
			name: manifest.name,
			description: manifest.description,
			source: { source: "local", path: `./${path}` },
			policy: { installation: "AVAILABLE", authentication: "ON_INSTALL" },
			category: categoryOf(manifest),
			homepage: manifest.homepage,
			repository: manifest.repository,
			license: manifest.license,
			...(manifest.keywords ? { keywords: manifest.keywords } : {}),
		})),
	};
}

function generatedFiles(plugins) {
	const files = new Map();
	for (const plugin of plugins) {
		const base = join(ROOT, plugin.path);
		files.set(join(base, ".claude-plugin", "plugin.json"), clientManifest(plugin));
		files.set(join(base, ".codex-plugin", "plugin.json"), codexManifest(plugin));
		if (plugin.mcp) {
			const servers = Object.fromEntries(
				Object.entries(plugin.mcp.mcpServers).map(([id, server]) => [id, clientServer(server)]),
			);
			files.set(join(base, ".mcp.json"), { mcpServers: servers });
		}
	}
	files.set(join(ROOT, ".claude-plugin", "marketplace.json"), claudeMarketplace(plugins));
	files.set(join(ROOT, ".agents", "plugins", "marketplace.json"), codexMarketplace(plugins));
	return files;
}

// ---------------------------------------------------------------- main

async function loadPlugins() {
	const dir = join(ROOT, PLUGINS_DIR);
	const names = (await readdir(dir, { withFileTypes: true }))
		.filter((e) => e.isDirectory())
		.map((e) => e.name)
		.sort();
	const plugins = [];
	for (const name of names) {
		const pluginDir = join(dir, name);
		const manifest = await readJson(join(pluginDir, "plugin.json"));
		if (manifest === undefined) continue;
		checkPlugin(pluginDir, manifest);

		let mcp;
		if (existsSync(join(pluginDir, "mcp.json"))) {
			mcp = await readJson(join(pluginDir, "mcp.json"));
			if (mcp !== undefined) checkMcp(pluginDir, mcp);
		}
		const hasSkills = await checkSkills(pluginDir);
		if (!mcp && !hasSkills) fail(relative(ROOT, pluginDir), "a plugin needs skills/ or mcp.json");

		plugins.push({ path: `${PLUGINS_DIR}/${name}`, manifest, mcp, hasSkills });
	}
	if (plugins.length === 0 && errors.length === 0) fail(PLUGINS_DIR, "no plugins found");
	return plugins;
}

const [mode, packName] = process.argv.slice(2);
if (!["sync", "check", "pack"].includes(mode) || (mode === "pack" && !packName)) {
	console.error("usage: node scripts/plugins.mjs <sync|check|pack <name>>");
	process.exit(2);
}

const plugins = await loadPlugins();

// ChatGPT submission rules: wrong values fail everywhere, gaps only fail `pack`.
const openaiMissing = new Map();
for (const plugin of plugins) {
	if (mode === "pack" && plugin.manifest.name !== packName) continue;
	const result = await checkOpenAi(join(ROOT, plugin.path), plugin.manifest, plugin.mcp, ROOT);
	errors.push(...result.errors);
	openaiMissing.set(plugin.manifest.name, result.missing);
}

if (errors.length > 0) {
	console.error(errors.map((e) => `✗ ${e}`).join("\n"));
	process.exit(1);
}

if (mode === "pack") {
	const plugin = plugins.find((p) => p.manifest.name === packName);
	if (!plugin) {
		console.error(`✗ no plugin named "${packName}" in ${PLUGINS_DIR}/`);
		process.exit(1);
	}
	const missing = openaiMissing.get(packName);
	if (missing.length > 0) {
		console.error(`✗ ${packName} isn't ready for ChatGPT yet:\n${missing.map((m) => `  - ${m}`).join("\n")}`);
		process.exit(1);
	}
	const dir = join(ROOT, plugin.path);
	const names = await submissionFiles(dir);
	const entries = await Promise.all(names.map(async (name) => ({ name, data: await readFile(join(dir, name)) })));
	const out = join(ROOT, "dist", `${packName}-${plugin.manifest.version}-chatgpt.zip`);
	await mkdir(dirname(out), { recursive: true });
	await writeFile(out, zip(entries));
	console.log(`✓ wrote ${relative(ROOT, out)} (${names.length} files):\n${names.map((n) => `  ${n}`).join("\n")}`);
	process.exit(0);
}

const stale = [];
for (const [path, value] of generatedFiles(plugins)) {
	const text = `${JSON.stringify(value, null, 2)}\n`;
	const current = existsSync(path) ? await readFile(path, "utf8") : undefined;
	if (current === text) continue;
	if (mode === "sync") {
		await mkdir(dirname(path), { recursive: true });
		await writeFile(path, text);
		console.log(`wrote ${relative(ROOT, path)}`);
	} else {
		stale.push(relative(ROOT, path));
	}
}

if (stale.length > 0) {
	console.error(`✗ out of date (run: node scripts/plugins.mjs sync):\n${stale.map((p) => `  ${p}`).join("\n")}`);
	process.exit(1);
}
console.log(`✓ ${plugins.length} plugin(s): ${plugins.map((p) => `${p.manifest.name}@${p.manifest.version}`).join(", ")}`);
for (const [name, missing] of openaiMissing) {
	if (missing.length > 0) {
		console.log(`· ${name}: ChatGPT submission still needs (node scripts/plugins.mjs pack ${name}):\n${missing.map((m) => `    - ${m}`).join("\n")}`);
	}
}
