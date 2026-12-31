import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { parse } from "@astrojs/compiler-rs"
import { defaultFiles } from "./copy-quotes.mjs"

const skippedTags = new Set([
	"script",
	"style",
	"pre",
	"code",
	"kbd",
	"samp",
	"textarea",
	"math",
])

// Astro 7 uses JSX whitespace rules. A formatter can move a literal space onto
// a line break and remove it from the rendered page. Make significant leading
// and trailing text spaces explicit before letting Biome wrap the markup.
// Biome then ignores markup whitespace so it cannot turn Astro line breaks
// into new spaces around inline elements or text.
export function findCopySpaceEdits(source) {
	const { ast, diagnostics } = parse(source)
	if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
		throw new Error("Cannot protect spacing in invalid Astro markup")
	}
	const edits = []
	function add(start, text) {
		edits.push({
			start,
			end: start + text.length,
			replacement: `{${JSON.stringify(text.replaceAll("\t", " "))}}`,
		})
	}
	function visit(node) {
		if (!node || typeof node !== "object") return
		if (node.type === "JSXElement") {
			if (!skippedTags.has(node.openingElement.name.name))
				node.children.forEach(visit)
			return
		}
		if (node.type === "JSXText") {
			const text = source.slice(node.start, node.end)
			if (/^[\t ]+$/.test(text)) {
				add(node.start, text)
			} else {
				const leading = text.match(/^[\t ]+(?=[^\t \r\n])/)
				const trailing = text.match(/(?<=[^\t \r\n])[\t ]+$/)
				if (leading) add(node.start, leading[0])
				if (trailing) add(node.start + trailing.index, trailing[0])
			}
			return
		}
		if (node.type === "AstroScript" || node.type === "AstroFrontmatter") return
		for (const value of Object.values(node)) {
			if (Array.isArray(value)) value.forEach(visit)
			else if (value && typeof value === "object") visit(value)
		}
	}
	ast.body.forEach(visit)
	return edits.sort((a, b) => a.start - b.start)
}

export function protectCopySpacing(source) {
	for (const edit of findCopySpaceEdits(source).reverse()) {
		source =
			source.slice(0, edit.start) + edit.replacement + source.slice(edit.end)
	}
	return source
}

function main() {
	const args = process.argv.slice(2)
	const write = args.includes("--write")
	const files = args.filter((arg) => arg !== "--write")
	let count = 0
	for (const file of files.length ? files : defaultFiles) {
		const source = readFileSync(file, "utf8")
		const edits = findCopySpaceEdits(source)
		count += edits.length
		if (write && edits.length) writeFileSync(file, protectCopySpacing(source))
		if (!write && edits.length)
			console.error(
				`${file}: copy/explicit-spaces: run pnpm format to protect ${edits.length} inline spaces`,
			)
	}
	if (write)
		console.log(`Protected ${count} inline space${count === 1 ? "" : "s"}.`)
	else if (count) process.exitCode = 1
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
	main()
