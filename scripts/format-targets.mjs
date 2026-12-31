import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { resolve } from "node:path"
import { fileURLToPath } from "node:url"

const projectRoot = fileURLToPath(new URL("../", import.meta.url))

export function astroFiles(root = projectRoot) {
	const files = execFileSync(
		"git",
		[
			"ls-files",
			"-z",
			"--cached",
			"--others",
			"--exclude-standard",
			"--",
			"*.astro",
		],
		{ cwd: root, encoding: "utf8" },
	)
	return [
		...new Set(
			files
				.split("\0")
				.filter((file) => file && existsSync(resolve(root, file))),
		),
	].sort()
}
