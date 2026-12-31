import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import test from "node:test"

function format(source, filename) {
	return spawnSync(process.execPath, ["scripts/format-buffer.mjs", filename], {
		input: source,
		encoding: "utf8",
	})
}

test("editor formatting uses the unsaved Astro buffer and preserves copy spacing", () => {
	const filename = "src/pages/perform.astro"
	const saved = readFileSync(filename, "utf8")
	const result = format(
		'<p>"Hello," she said. See <a href="/">this link</a> now.</p>',
		filename,
	)
	assert.equal(result.status, 0, result.stderr)
	assert.match(result.stdout, /“Hello,”/)
	assert.match(result.stdout, /See\{" "\}\s*<a/)
	assert.match(result.stdout, /<\/a>\s*\{" "\}\s*now\./)
	assert.equal(readFileSync(filename, "utf8"), saved)
	assert.equal(format(result.stdout, filename).stdout, result.stdout)
})

test("editor formatting formats code without changing its string values", () => {
	const result = format("const copy='Hello';", "src/lib/example.ts")
	assert.equal(result.status, 0, result.stderr)
	assert.equal(result.stdout, 'const copy = "Hello"\n')
})

test("editor formatting rejects invalid code without emitting a replacement buffer", () => {
	const result = format("const = ;", "src/lib/example.ts")
	assert.notEqual(result.status, 0)
	assert.equal(result.stdout, "")
	assert.ok(result.stderr)
})
