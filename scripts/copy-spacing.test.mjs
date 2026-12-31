import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync } from "node:fs"
import test from "node:test"
import { parse, transform } from "@astrojs/compiler-rs"
import { defaultFiles } from "./copy-quotes.mjs"
import { protectCopySpacing } from "./copy-spacing.mjs"

// Inspect the HTML template emitted by the same compiler/whitespace mode as
// the site. Literal space expressions render exactly like literal spaces.
function compiledMarkup(source) {
	const { code } = transform(source, {
		filename: "spacing.astro",
		compact: "jsx",
	})
	const template = code.match(/return \$\$render`([\s\S]*?)`;/)?.[1]
	assert.ok(template, "Expected a compiled HTML template")
	return template.replace(
		/\$\{(["'])([\t ]*)\1\}/g,
		(_, _quote, spaces) => spaces,
	)
}

function formatted(source) {
	const result = spawnSync(
		process.execPath,
		[
			"node_modules/@biomejs/biome/bin/biome",
			"format",
			"--stdin-file-path=spacing.astro",
		],
		{ input: source, encoding: "utf8" },
	)
	assert.equal(result.status, 0, result.stderr)
	return result.stdout
}

function paragraphs(file) {
	const source = readFileSync(file, "utf8")
	const result = []
	function visit(node) {
		if (!node || typeof node !== "object") return
		if (node.type === "JSXElement" && node.openingElement.name.name === "p") {
			result.push(source.slice(node.start, node.end))
			return
		}
		for (const value of Object.values(node)) {
			if (Array.isArray(value)) value.forEach(visit)
			else if (value && typeof value === "object") visit(value)
		}
	}
	visit(parse(source).ast)
	return result
}

function text(source) {
	return compiledMarkup(source)
		.replace(/\$\{\$\$maybeRenderHead\(\$\$result\)\}/g, "")
		.replace(/<[^>]*>/g, "")
		.replace(/\s+/g, " ")
		.trim()
}

test("formatting preserves spaces around inline links and styled text", () => {
	const source =
		'<p>A long introduction explaining that the show is similar to <span><a href="https://example.com/very-long-url">Tiny Desk</a></span> and another show. We love <strong>music</strong>.</p>'
	const protectedSource = protectCopySpacing(source)
	assert.equal(
		compiledMarkup(formatted(protectedSource)),
		compiledMarkup(source),
	)
	assert.equal(protectCopySpacing(protectedSource), protectedSource)
})

test("does not add spaces around punctuation or between intentionally joined words", () => {
	const source = '<p>A<strong>B</strong>,<a href="/">C</a>.</p>'
	assert.equal(protectCopySpacing(source), source)
	assert.equal(compiledMarkup(formatted(source)), compiledMarkup(source))
})

test("does not turn multiline text boundaries into rendered spaces", () => {
	const source = `<p>
	<span>First line</span>
	<span>
		Second line.
	</span>
	A <a href="/">linked phrase</a> here.
</p>`
	const result = formatted(protectCopySpacing(source))
	assert.equal(compiledMarkup(result), compiledMarkup(source))
	assert.equal(protectCopySpacing(result), result)
	assert.equal(formatted(result), result)
})

test("leaves indentation, code blocks, attributes, and scripts alone", () => {
	const source = `---
const copy = " spaced "
---
<p>
Some text.
</p>
<pre> spaced </pre><code> spaced </code>
<script>const copy = " spaced "</script>
<style>p { content: " spaced " }</style>
<a title=" spaced " href="/">link</a>`
	assert.equal(protectCopySpacing(source), source)
})

test("all project Astro paragraphs keep their compiled spacing after another format", () => {
	for (const file of defaultFiles) {
		for (const paragraph of paragraphs(file)) {
			assert.equal(
				compiledMarkup(formatted(protectCopySpacing(paragraph))),
				compiledMarkup(paragraph),
				file,
			)
		}
	}
})

test("about copy has spaces around links and none before punctuation", () => {
	const copy = paragraphs("src/pages/about.astro").map(text)
	assert.match(
		copy[0],
		/series like Tiny Desk and internet radio series like Program Audio\./,
	)
	assert.match(copy[1], /YouTube, then archived losslessly/)
	assert.match(copy[2], /first gig\. Learn more/)
	assert.match(copy.at(-1), /9pm PT, next on/)
	assert.match(copy.at(-1), /questions, email us\./)
})

test("perform copy preserves linked phrases and contact spacing", () => {
	const copy = paragraphs("src/pages/perform.astro").map(text)
	assert.ok(
		copy.some((paragraph) => paragraph.includes("this website’s archive page")),
	)
	assert.match(
		copy.at(-1),
		/Email info@greenlight\.church or DM us on Instagram to find a time\./,
	)
})
