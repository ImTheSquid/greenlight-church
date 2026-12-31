import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import {
	mkdtempSync,
	mkdirSync,
	rmSync,
	unlinkSync,
	writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { astroFiles } from "./format-targets.mjs"

test("discovers tracked and new Astro files, skipping ignored and deleted files", () => {
	const root = mkdtempSync(join(tmpdir(), "greenlight-format-targets-"))
	try {
		execFileSync("git", ["init", "--quiet", root])
		mkdirSync(join(root, "src"))
		mkdirSync(join(root, "generated"))
		writeFileSync(join(root, ".gitignore"), "generated/\n")
		writeFileSync(join(root, "src", "tracked.astro"), "<p>Tracked</p>")
		writeFileSync(join(root, "src", "deleted.astro"), "<p>Deleted</p>")
		execFileSync("git", ["add", "src"], { cwd: root })
		unlinkSync(join(root, "src", "deleted.astro"))
		writeFileSync(join(root, "src", "new.astro"), "<p>New</p>")
		writeFileSync(join(root, "src", "module.ts"), "export {}")
		writeFileSync(join(root, "generated", "ignored.astro"), "<p>Ignored</p>")
		assert.deepEqual(astroFiles(root), ["src/new.astro", "src/tracked.astro"])
	} finally {
		rmSync(root, { recursive: true })
	}
})
