# Green Light

Green Light is a multi-genre radio show based in San Francisco, CA.
It streams every two weeks on Friday nights.

[**greenlight.church**](https://greenlight.church)

## Formatting and linting

Biome is installed locally and configured to format complete Astro files,
including templates, frontmatter, and styles. The commands below currently target
`src/pages/about.astro`, `src/pages/archive.astro`, and `src/pages/perform.astro`:

- `pnpm format` converts copy quotes, protects inline spaces, then formats.
- `pnpm format:check` checks formatting and copy quotes without writing.
- `pnpm lint` runs Biome's recommended lint rules and the copy-quote check.
- `pnpm lint:fix` applies safe lint fixes and converts copy quotes.
- `pnpm test:copy-quotes` tests the copy-quote rule.
- `pnpm test:format` tests quotes and compiled spacing across formatter runs.

The copy-quote check uses Astro's syntax tree to edit literal text, including
text inside headings, paragraphs, lists, and inline elements. It understands
contractions and quotes that span inline tags. Attributes, frontmatter,
JavaScript expressions, scripts, styles, and code examples are left alone;
dynamic strings and fetched content are not rewritten.

Astro 7 uses JSX whitespace rules, so a line break beside an inline tag can
remove a visible space. The formatting command protects significant text-edge
spaces with explicit `{" "}` expressions before Biome wraps the markup. Keep
those expressions: they prevent links and surrounding words from running together.

Biome's CSS descending-specificity rule is disabled because it compares unrelated
component selectors in the archive stylesheet. Other recommended rules remain
enabled for the three scoped pages.
