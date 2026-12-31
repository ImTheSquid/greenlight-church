import { readFileSync, writeFileSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { parse } from "@astrojs/compiler-rs"
import { smartquotes } from "smartypants"

export const defaultFiles = [
	"src/pages/about.astro",
	"src/pages/archive.astro",
	"src/pages/perform.astro",
]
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
const blockTags = new Set([
	"h1",
	"h2",
	"h3",
	"h4",
	"h5",
	"h6",
	"p",
	"li",
	"dt",
	"dd",
	"figcaption",
	"blockquote",
	"div",
	"section",
	"article",
	"main",
	"header",
	"footer",
	"nav",
	"aside",
	"th",
	"td",
])
const entities = {
	quot: '"',
	apos: "'",
	nbsp: " ",
	lsquo: "‘",
	rsquo: "’",
	ldquo: "“",
	rdquo: "”",
}

// Read only literal markup text. Expressions can contain markup of their own,
// but their string literals, attributes, scripts, and frontmatter are not copy.
function copyGroups(ast, source) {
	const groups = []
	const newGroup = () => {
		const group = []
		groups.push(group)
		return group
	}
	function expressionMarkup(node) {
		if (!node || typeof node !== "object") return
		if (node.type === "JSXElement" || node.type === "JSXFragment") {
			visit(node, newGroup())
			return
		}
		for (const value of Object.values(node)) {
			if (Array.isArray(value)) value.forEach(expressionMarkup)
			else if (value && typeof value === "object") expressionMarkup(value)
		}
	}
	function visit(node, group) {
		if (node.type === "JSXElement") {
			const tag = node.openingElement.name.name
			if (skippedTags.has(tag)) {
				group.push({ text: "x" })
				return
			}
			if (blockTags.has(tag)) group = newGroup()
			if (tag === "br") group.push({ text: "\n" })
			for (const child of node.children) visit(child, group)
		} else if (node.type === "JSXText") {
			group.push({
				text: source.slice(node.start, node.end),
				start: node.start,
			})
		} else if (node.type === "JSXFragment") {
			for (const child of node.children) visit(child, group)
		} else if (node.type === "JSXExpressionContainer") {
			const value = node.expression
			group.push({
				text:
					value.type === "Literal" &&
					typeof value.value === "string" &&
					!value.value.trim()
						? value.value
						: "x",
			})
			expressionMarkup(value)
		}
	}
	const root = newGroup()
	for (const node of ast.body) visit(node, root)
	return groups
}

export function findCopyQuoteEdits(source) {
	const { ast, diagnostics } = parse(source)
	if (diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
		throw new Error("Cannot check copy quotes in invalid Astro markup")
	}
	const edits = []
	for (const group of copyGroups(ast, source)) {
		let text = ""
		const quotes = []
		for (const token of group) {
			// Normalize entities only in the temporary reading context. Edits still
			// point to the original source, including quotes written as entities.
			let previous = 0
			for (const match of token.text.matchAll(
				/&(?:#(?:x[\da-f]+|\d+)|[a-z][\da-z]*);|['"]/gi,
			)) {
				text += token.text.slice(previous, match.index)
				const raw = match[0]
				let character = raw
				if (raw.startsWith("&")) {
					const name = raw.slice(1, -1).toLowerCase()
					const number = name.startsWith("#x")
						? Number.parseInt(name.slice(2), 16)
						: Number(name.slice(1))
					character =
						entities[name] ??
						([34, 39, 160, 8216, 8217, 8220, 8221].includes(number)
							? String.fromCodePoint(number)
							: "x")
				}
				if (
					(character === "'" || character === '"') &&
					token.start !== undefined
				) {
					quotes.push({
						index: text.length,
						start: token.start + match.index,
						end: token.start + match.index + raw.length,
					})
				}
				text += character
				previous = match.index + raw.length
			}
			text += token.text.slice(previous)
		}
		const converted = smartquotes(text).replace(
			/&#(8216|8217|8220|8221);/g,
			(_, code) => String.fromCodePoint(Number(code)),
		)
		if (converted.length !== text.length)
			throw new Error("Unexpected quote conversion length")
		for (const quote of quotes) {
			const replacement = converted[quote.index]
			if (!"‘’“”".includes(replacement))
				throw new Error("Could not convert a copy quote")
			edits.push({ start: quote.start, end: quote.end, replacement })
		}
	}
	return edits.sort((a, b) => a.start - b.start)
}

export function fixCopyQuotes(source) {
	for (const edit of findCopyQuoteEdits(source).reverse()) {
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
		const edits = findCopyQuoteEdits(source)
		count += edits.length
		if (write && edits.length) writeFileSync(file, fixCopyQuotes(source))
		if (!write) {
			for (const edit of edits) {
				const lines = source.slice(0, edit.start).split("\n")
				console.error(
					`${file}:${lines.length}:${lines.at(-1).length + 1} copy/curly-quotes: use ${edit.replacement} in copy`,
				)
			}
		}
	}
	if (write)
		console.log(`Converted ${count} copy quote${count === 1 ? "" : "s"}.`)
	else if (count) {
		console.error("Run pnpm format to fix copy quotes in the scoped pages.")
		process.exitCode = 1
	}
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
	main()
