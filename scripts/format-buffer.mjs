import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { extname, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { fixCopyQuotes } from "./copy-quotes.mjs"
import { protectCopySpacing } from "./copy-spacing.mjs"

// Editor formatters read the unsaved buffer from stdin and return only the
// formatted buffer on stdout. Never run the file-writing project command here.
const root = fileURLToPath(new URL("../", import.meta.url))
const filename = process.argv[2]
if (!filename) {
	console.error("Usage: node scripts/format-buffer.mjs <buffer-path>")
	process.exit(1)
}

let source = readFileSync(0, "utf8")
if (extname(filename) === ".astro") {
	source = protectCopySpacing(fixCopyQuotes(source))
}

const result = spawnSync(
	process.execPath,
	[
		fileURLToPath(
			new URL("../node_modules/@biomejs/biome/bin/biome", import.meta.url),
		),
		"format",
		`--stdin-file-path=${resolve(root, filename)}`,
	],
	{ cwd: root, input: source, encoding: "utf8", maxBuffer: 10 * 1024 * 1024 },
)

if (result.stderr) process.stderr.write(result.stderr)
if (result.error) console.error(result.error.message)
if (result.status !== 0) process.exit(result.status ?? 1)
process.stdout.write(result.stdout)
