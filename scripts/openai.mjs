// ChatGPT (OpenAI) plugin submission: rules and ZIP packaging.
//
// OpenAI takes an Agent Plugins package as a ZIP, with its own settings
// under extensions["com.openai"] in plugin.json (listing, review test cases,
// publication) and in mcp.json (each server's auth). See
// https://developers.openai.com/plugins/deploy/submission.
//
// Problems are split in two:
//   errors   a value that is present but wrong: `check` fails on these (CI)
//   missing  something a submission needs that isn't there yet: only `pack`
//            fails on these, so the repo stays green while it is filled in

import { existsSync, statSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { crc32, deflateRawSync } from "node:zlib";

export const OPENAI = "com.openai";

const LIMITS = {
	displayName: 30,
	shortDescription: 30,
	longDescription: 4000,
	developerName: 80,
	url: 1024,
	prompt: 128,
	prompts: 3,
	keywords: 25,
	iconBytes: 5 * 1024 * 1024,
	iconMin: 48,
	iconMax: 4096,
};
const URL_FIELDS = ["websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"];
const ICON_FIELDS = ["logo", "composerIcon", "logoDark", "composerIconDark"];
const POSITIVE_CASES = 5;
const NEGATIVE_CASES = 3;
const CLIENT_MODES = new Set(["provided", "dcr", "cimd"]);
const AUTH_TYPES = new Set(["oauth", "mixed"]);

const isObject = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v) => typeof v === "string" && v.trim() !== "";

function httpsUrl(value) {
	try {
		const url = new URL(value);
		return url.protocol === "https:" && !url.username && !url.password && !url.hash;
	} catch {
		return false;
	}
}

/** Width and height of a PNG (from its IHDR chunk), or null for other formats. */
function pngSize(buffer) {
	const signature = "89504e470d0a1a0a";
	if (buffer.length < 24 || buffer.subarray(0, 8).toString("hex") !== signature) return null;
	return { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
}

/**
 * Check a plugin's OpenAI settings. Returns { errors, missing } as lists of
 * messages; both empty means it is ready to pack.
 */
export async function checkOpenAi(pluginDir, manifest, mcp, root) {
	const errors = [];
	const missing = [];
	const where = relative(root, join(pluginDir, "plugin.json"));
	const at = (path) => `${where} extensions["${OPENAI}"].${path}`;

	const openai = manifest.extensions?.[OPENAI];
	if (openai === undefined) {
		missing.push(`${where}: no extensions["${OPENAI}"] (listing, review, publication)`);
		return { errors, missing };
	}
	if (!isObject(openai)) {
		errors.push(`${where}: extensions["${OPENAI}"] must be an object`);
		return { errors, missing };
	}
	for (const key of ["apps", "hooks"]) {
		if (key in openai) errors.push(`${at(key)}: not accepted in public submissions`);
	}
	if ((manifest.keywords?.length ?? 0) > LIMITS.keywords) {
		errors.push(`${where}: at most ${LIMITS.keywords} keywords for public distribution`);
	}

	// Listing
	const ui = openai.interface;
	if (!isObject(ui)) {
		missing.push(`${at("interface")}: required (the directory listing)`);
	} else {
		for (const field of ["displayName", "shortDescription", "longDescription", "developerName"]) {
			if (!isText(ui[field])) missing.push(`${at(`interface.${field}`)}: required`);
			else if (ui[field].length > LIMITS[field]) {
				errors.push(`${at(`interface.${field}`)}: ${ui[field].length} characters, at most ${LIMITS[field]}`);
			}
		}
		if (!isText(ui.category)) missing.push(`${at("interface.category")}: required (a category title from the dashboard)`);
		if (ui.capabilities !== undefined && !(Array.isArray(ui.capabilities) && ui.capabilities.every(isText))) {
			errors.push(`${at("interface.capabilities")}: must be an array of strings`);
		}
		for (const field of URL_FIELDS) {
			if (ui[field] === undefined) missing.push(`${at(`interface.${field}`)}: required for public MCP review`);
			else if (!httpsUrl(ui[field]) || ui[field].length > LIMITS.url) {
				errors.push(`${at(`interface.${field}`)}: must be an https URL (no credentials or #fragment), at most ${LIMITS.url} characters`);
			}
		}
		for (const field of ICON_FIELDS) {
			const path = ui[field];
			if (path === undefined) {
				if (field === "logo" || field === "composerIcon") missing.push(`${at(`interface.${field}`)}: required`);
				continue;
			}
			if (typeof path !== "string" || !path.startsWith("./assets/")) {
				errors.push(`${at(`interface.${field}`)}: must be a path under ./assets/`);
				continue;
			}
			const file = join(pluginDir, path);
			if (!existsSync(file)) {
				errors.push(`${at(`interface.${field}`)}: ${path} does not exist`);
				continue;
			}
			if (!/\.(png|jpe?g|webp|svg)$/i.test(path)) errors.push(`${at(`interface.${field}`)}: must be PNG, JPEG, WebP or SVG`);
			if (statSync(file).size > LIMITS.iconBytes) errors.push(`${at(`interface.${field}`)}: larger than 5 MiB`);
			const size = pngSize(await readFile(file));
			if (size) {
				if (size.width !== size.height) errors.push(`${at(`interface.${field}`)}: must be square (is ${size.width}×${size.height})`);
				if (size.width < LIMITS.iconMin || size.width > LIMITS.iconMax) {
					errors.push(`${at(`interface.${field}`)}: must be ${LIMITS.iconMin}–${LIMITS.iconMax} px (is ${size.width})`);
				}
			}
		}
		if (ui.defaultPrompt !== undefined) {
			const prompts = ui.defaultPrompt;
			if (!Array.isArray(prompts) || prompts.length > LIMITS.prompts || !prompts.every(isText)) {
				errors.push(`${at("interface.defaultPrompt")}: up to ${LIMITS.prompts} prompts`);
			} else {
				for (const prompt of prompts) {
					if (prompt.length > LIMITS.prompt) errors.push(`${at("interface.defaultPrompt")}: "${prompt.slice(0, 30)}…" is over ${LIMITS.prompt} characters`);
					if (prompt.includes("@")) errors.push(`${at("interface.defaultPrompt")}: "${prompt.slice(0, 30)}…" must not @mention an app`);
				}
			}
		}
	}

	// Review
	const review = openai.review;
	if (!isObject(review)) {
		missing.push(`${at("review")}: required (test cases and demo recording)`);
	} else {
		for (const key of ["test_credentials", "reviewer_instructions"]) {
			if (key in review) errors.push(`${at(`review.${key}`)}: not allowed in the ZIP; enter it in the dashboard's Review details`);
		}
		const cases = review.test_cases;
		const positive = Array.isArray(cases?.positive) ? cases.positive : [];
		const negative = Array.isArray(cases?.negative) ? cases.negative : [];
		if (positive.length !== POSITIVE_CASES) missing.push(`${at("review.test_cases.positive")}: exactly ${POSITIVE_CASES} needed (has ${positive.length})`);
		if (negative.length !== NEGATIVE_CASES) missing.push(`${at("review.test_cases.negative")}: exactly ${NEGATIVE_CASES} needed (has ${negative.length})`);
		positive.forEach((item, i) => {
			for (const field of ["description", "prompt", "tools_triggered", "expected_behavior"]) {
				if (!isText(item?.[field])) errors.push(`${at(`review.test_cases.positive[${i}].${field}`)}: required`);
			}
		});
		negative.forEach((item, i) => {
			for (const field of ["description", "prompt"]) {
				if (!isText(item?.[field])) errors.push(`${at(`review.test_cases.negative[${i}].${field}`)}: required`);
			}
		});
		const tools = new Set(positive.flatMap((item) => String(item?.tools_triggered ?? "").split(",").map((t) => t.trim()).filter(Boolean)));
		if (tools.size === 0 && positive.length > 0) errors.push(`${at("review.test_cases.positive")}: name the tools each case triggers`);
		if (review.demo_recording_url === undefined) missing.push(`${at("review.demo_recording_url")}: required for MCP review (a video reviewers can open)`);
		else if (!httpsUrl(review.demo_recording_url)) errors.push(`${at("review.demo_recording_url")}: must be an https URL`);
	}

	// Publication
	const publication = openai.publication;
	if (publication !== undefined) {
		if (!isObject(publication)) errors.push(`${at("publication")}: must be an object`);
		else if (publication.countries !== undefined && !(Array.isArray(publication.countries) && publication.countries.every((c) => /^[A-Z]{2}$/.test(c)))) {
			errors.push(`${at("publication.countries")}: uppercase two-letter country codes, e.g. ["US"]`);
		}
	}

	// MCP server and its auth
	const mcpWhere = relative(root, join(pluginDir, "mcp.json"));
	const servers = Object.entries(mcp?.mcpServers ?? {});
	if (servers.length > 1) {
		errors.push(`${mcpWhere}: ChatGPT connects one MCP server per plugin (has ${servers.length})`);
	}
	for (const [id, server] of servers) {
		const sat = (path) => `${mcpWhere} mcpServers.${id}.${path}`;
		if (server.type !== "streamable-http") errors.push(`${sat("type")}: ChatGPT submissions need "streamable-http"`);
		if (server.headers && Object.keys(server.headers).length > 0) errors.push(`${sat("headers")}: must be empty for public submission`);
		const auth = server.extensions?.[OPENAI]?.auth;
		if (auth === undefined) {
			missing.push(`${sat(`extensions["${OPENAI}"].auth`)}: required for a server that signs users in`);
			continue;
		}
		if (!AUTH_TYPES.has(auth.type)) errors.push(`${sat("…auth.type")}: "oauth" or "mixed" for a protected server`);
		for (const field of ["authorizationUrl", "tokenUrl"]) {
			if (!httpsUrl(auth[field])) errors.push(`${sat(`…auth.${field}`)}: required, an https URL`);
		}
		const mode = auth.client?.mode;
		if (!CLIENT_MODES.has(mode)) errors.push(`${sat("…auth.client.mode")}: "provided", "dcr" or "cimd"`);
		if (mode === "dcr" && !httpsUrl(auth.registrationUrl)) errors.push(`${sat("…auth.registrationUrl")}: required for dcr, an https URL`);
		if ((mode === "dcr" || mode === "cimd") && Object.keys(auth.client).length !== 1) {
			errors.push(`${sat("…auth.client")}: only "mode" for ${mode}`);
		}
		if (mode === "provided" && !isText(auth.client?.clientId)) errors.push(`${sat("…auth.client.clientId")}: required for provided`);
		if (auth.resource !== undefined && auth.resource !== server.url) {
			errors.push(`${sat("…auth.resource")}: should be the server url (${server.url})`);
		}
	}

	return { errors, missing };
}

// ---------------------------------------------------------------- ZIP

async function listFiles(dir, base = dir) {
	const out = [];
	for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
		if (entry.name.startsWith(".")) continue; // .DS_Store and friends
		const path = join(dir, entry.name);
		if (entry.isDirectory()) out.push(...(await listFiles(path, base)));
		else if (entry.isFile()) out.push(relative(base, path).split("\\").join("/"));
	}
	return out;
}

/** The files OpenAI reads, at the ZIP root: the portable package only. */
export async function submissionFiles(pluginDir) {
	const files = ["plugin.json", "mcp.json"].filter((f) => existsSync(join(pluginDir, f)));
	for (const folder of ["skills", "assets"]) {
		const dir = join(pluginDir, folder);
		if (existsSync(dir)) files.push(...(await listFiles(dir)).map((f) => `${folder}/${f}`));
	}
	return files;
}

/**
 * A minimal ZIP (deflate, UTF-8 names) with a fixed timestamp, so the same
 * files always give the same bytes.
 */
export function zip(entries) {
	const DOS_TIME = 0;
	const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01
	const UTF8 = 0x0800;
	const locals = [];
	const centrals = [];
	let offset = 0;
	for (const { name, data } of entries) {
		const nameBuf = Buffer.from(name, "utf8");
		const compressed = deflateRawSync(data, { level: 9 });
		const crc = crc32(data);

		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(20, 4);
		local.writeUInt16LE(UTF8, 6);
		local.writeUInt16LE(8, 8);
		local.writeUInt16LE(DOS_TIME, 10);
		local.writeUInt16LE(DOS_DATE, 12);
		local.writeUInt32LE(crc, 14);
		local.writeUInt32LE(compressed.length, 18);
		local.writeUInt32LE(data.length, 22);
		local.writeUInt16LE(nameBuf.length, 26);
		local.writeUInt16LE(0, 28);
		locals.push(local, nameBuf, compressed);

		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(20, 4);
		central.writeUInt16LE(20, 6);
		central.writeUInt16LE(UTF8, 8);
		central.writeUInt16LE(8, 10);
		central.writeUInt16LE(DOS_TIME, 12);
		central.writeUInt16LE(DOS_DATE, 14);
		central.writeUInt32LE(crc, 16);
		central.writeUInt32LE(compressed.length, 20);
		central.writeUInt32LE(data.length, 24);
		central.writeUInt16LE(nameBuf.length, 28);
		central.writeUInt32LE(offset, 42);
		centrals.push(central, nameBuf);

		offset += local.length + nameBuf.length + compressed.length;
	}
	const centralDir = Buffer.concat(centrals);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(entries.length, 8);
	end.writeUInt16LE(entries.length, 10);
	end.writeUInt32LE(centralDir.length, 12);
	end.writeUInt32LE(offset, 16);
	return Buffer.concat([...locals, centralDir, end]);
}
