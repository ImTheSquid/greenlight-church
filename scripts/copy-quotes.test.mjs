import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { findCopyQuoteEdits, fixCopyQuotes } from "./copy-quotes.mjs"

test("converts opening and closing quotes, contractions, possessives, and decades", () => {
	assert.equal(
		fixCopyQuotes(
			`<h1>"Play anything"</h1><p>It's a 'real' gig. Jack's playing '90s music.</p>`,
		),
		`<h1>“Play anything”</h1><p>It’s a ‘real’ gig. Jack’s playing ’90s music.</p>`,
	)
})

test("keeps quote context across inline markup", () => {
	assert.equal(
		fixCopyQuotes(
			`<p>"<strong>Green Light</strong>" is <em>Jack</em>'s 'thing'.</p>`,
		),
		`<p>“<strong>Green Light</strong>” is <em>Jack</em>’s ‘thing’.</p>`,
	)
})

test("leaves frontmatter, attributes, expressions, scripts, styles, and code alone", () => {
	const source = `---
const label = "Don't change this"
---
<p title="Jack's 'quote'">Don't {label || "Don't"} change the code.</p>
<p><code>"Don't"</code> <kbd>'key'</kbd> <samp>'output'</samp></p>
<pre>"Don't"</pre><textarea>"Don't"</textarea>
<script>const label = "Don't"</script>
<style>p { content: "Don't" }</style>`
	assert.equal(
		fixCopyQuotes(source),
		source.replace(`>Don't {label`, `>Don’t {label`),
	)
})

test("checks copy in markup nested inside Astro expressions", () => {
	assert.equal(
		fixCopyQuotes(
			`<div>{items.map(item => <p>It's "great". {item.title || "Don't"}</p>)}</div>`,
		),
		`<div>{items.map(item => <p>It’s “great”. {item.title || "Don't"}</p>)}</div>`,
	)
})

test("converts encoded straight quotes too", () => {
	assert.equal(
		fixCopyQuotes(`<p>&quot;Hello&quot; &#39;world&#x27; &apos;90s</p>`),
		`<p>“Hello” ‘world’ ’90s</p>`,
	)
})

test("handles Unicode offsets and preserves other punctuation", () => {
	const source = `<p>🌿 Café: "It's ready" -- really... &amp; fun.</p>`
	const expected = `<p>🌿 Café: “It’s ready” -- really... &amp; fun.</p>`
	assert.equal(fixCopyQuotes(source), expected)
	assert.equal(fixCopyQuotes(expected), expected)
	assert.deepEqual(findCopyQuoteEdits(expected), [])
})

test("check mode fails without writing, and write mode fixes only copy", () => {
	const directory = mkdtempSync(join(tmpdir(), "greenlight-quotes-"))
	try {
		const file = join(directory, "fixture.astro")
		const source = `<p title="Don't">Don't stop.</p>\n`
		const script = fileURLToPath(new URL("./copy-quotes.mjs", import.meta.url))
		writeFileSync(file, source)
		const check = spawnSync(process.execPath, [script, file], {
			encoding: "utf8",
		})
		assert.equal(check.status, 1)
		assert.match(check.stderr, /fixture\.astro:1:21 copy\/curly-quotes/)
		assert.equal(readFileSync(file, "utf8"), source)
		const write = spawnSync(process.execPath, [script, "--write", file], {
			encoding: "utf8",
		})
		assert.equal(write.status, 0, write.stderr)
		assert.equal(
			readFileSync(file, "utf8"),
			`<p title="Don't">Don’t stop.</p>\n`,
		)
		assert.equal(spawnSync(process.execPath, [script, file]).status, 0)
	} finally {
		rmSync(directory, { recursive: true })
	}
})
