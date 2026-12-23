# Stacks Saer reads today, and where it stops

Source: https://saer.app/docs/stacks
Updated: 2026-12-16

**Short answer.** Saer reads the tokens and components that live in your repository. It reads inside an installed package only when you name that package in `saer.config.json`, and it reads Panda tokens only through the CSS variables Panda generates.

## What it reads

- Tailwind v3 configs, Tailwind v4 `@theme` blocks and CSS custom properties, including dark mode and other theme contexts. Sass and SCSS stylesheets.
- Raw values written in React inline styles and in CSS-in-JS (styled-components and emotion style text).
- Vue, Svelte and Astro files (`<style>` blocks and `style` attributes), Angular templates loaded with `templateUrl` (`style` attributes, `[style.prop]="literal"` bindings and `[ngStyle]`), Less, Sass and PostCSS stylesheets, and plain HTML pages. The full list, and what is not read, is on [what Saer does not cover](https://saer.app/docs/limits).
- React components: the inventory, props and variants, and use sites through imports, aliases, barrel files and workspace packages. Component templates in Astro, Svelte, Vue and similar count as use sites.
- Storybook: variant changes against stories ([Storybook alignment](https://saer.app/docs/storybook)).

## Panda CSS

Saer does not read `panda.config.ts`. It does read the CSS custom properties Panda generates (for example `--colors-brand-500` in `styled-system/styles.css`), and treats them as your tokens. In a test project with a Panda config and generated CSS, it found the colour tokens and flagged a raw hex value inside a `css()` call that equalled a token.

- Run `panda codegen` before the scan, in CI too. A checkout without the generated CSS has no tokens for Saer to read.
- A spacing token written in Panda syntax, such as `p: "4"`, now counts as a use of `--spacing-4`, so it is not reported as unused. This applies in a project with a `panda.config.*` and the CSS Panda generated.
- Colour tokens are not re-checked this way: `bg: "brand.600"` is not counted as a use, and Saer does not report Panda colour tokens as dead. A generated stylesheet that is out of date would otherwise turn colours you do use into false dead claims. Treat unused-token findings in a Panda project as advisory until you have checked them.

## Components that come from an installed package

By default, a component imported from an installed package, such as a private npm package from AWS CodeArtifact, is external: Saer does not read inside it, does not know which components that package offers and does not flag hand-built UI where the package already has one. Name the package and that changes.

In saer.config.json, or on the command line:

```
{ "designSystem": { "packages": ["@acme/ui"] } }
$ saer init --design-system-package @acme/ui
$ saer scan . --design-system-package @acme/ui
```

- What it reads: the installed package in `node_modules` (pnpm symlinks followed), from its TypeScript declarations, falling back to shipped `.tsx` source. You get its components, props, variants written as literals and whether it takes `children`, and how often your app uses each. Agents see the origin, version and import line. Nothing runs and nothing is fetched.
- What it flags: hand-built UI where the package already has the component, with the import line to use, and a raw colour equal to a CSS variable the package ships. Both are advisories to review, because Saer sees the package's declarations, not its styling.
- `--design-system-package` is repeatable on `saer scan` (that scan only, writes nothing) and on `saer init` (writes `saer.config.json`, merging with what is there).
- Saer suggests it for you. When an app imports 5 or more distinct components from one installed scoped package that ships React types, in at least 2 files, or 3 when the registry for that scope in `.npmrc` or `.yarnrc.yml`, the package's `publishConfig` or a non-public `repository` marks it as a company package, the scan names the package and prints these lines once. It changes no counts or findings.
- A project that takes its system from an installed package counts that package once you name it: naming it in `saer.config.json` or with `--design-system-package` is 2 points, enough for the scan to stop saying "No design system found", and the report says if the named package is not installed. A package you have not named is not counted, because Saer scores what is in your repository. The package's components, use sites and hand-built-UI advisories are read either way.
- Registry: Saer reads the registry host from `.npmrc` or `.yarnrc.yml`, never a token. It does not log in to a registry or download anything, so install the package the way your team already does first.
- Yarn Plug'n'Play: a named package is found through the `.pnp.cjs` map and read from its zip archive or package folder. Only that package is extracted, to a temporary folder that is deleted when the scan has read it, nothing in it is run, and an archive with an unsafe path inside it is refused. A package the map lists at more than one version is reported as ambiguous and not read. The Plug'n'Play reading was tested on projects built by hand in the Yarn 3 and 4 layout, not on a large set of real installs.
- A package with neither `.d.ts` files nor shipped `.tsx` is read from its compiled JavaScript for the names of the React components it exports. Their props, variants and children are UNKNOWN, and the report says the names came from compiled JavaScript. A re-export from a package outside the configured list stays UNKNOWN. Variants a package builds with Chakra recipes or tailwind-variants are UNKNOWN, not guessed. Of a package's tokens only CSS variables in its shipped stylesheets are read, not preset JavaScript.
- Limits per package: 1,200 files, 16 MB and 1,500 components. Past a limit Saer reads what it can and says so in the terminal summary, `report.md`, `reference.md`, `system.json` and the agent tools.
- Tested on eight public packages installed with npm, pnpm and Yarn classic (Chakra, Ark, Mantine, Primer, HeroUI, Radix Themes, Carbon, Polaris) and on a private-style package built and installed from a tarball. Not yet tested against a live private registry.
- Packages inside the same monorepo (workspace packages) are read.
- A component copied into your repository is read like any other. `saer.components.json` can record where a copied component came from.
- Scanning the repository that holds the package source gives that repository's own inventory, but it is not yet linked to the apps that consume it.

## Several apps and themes

At a repository root with several applications, `saer scan` scans every application and writes one report in each application's own `.saer` folder; give a path to scan only one. `saer ci` checks each application a change touches, against its own scan. For many repositories, use `saer scan-folder` ([command reference](https://saer.app/docs/cli)). Themes defined in CSS variables, Tailwind contexts or data attributes are read as contexts of the same token, not as separate tokens.

## Platform

Everything in Saer runs on Apple Silicon Macs with Node 18 or newer. On Linux (x64 and arm64, glibc 2.28 or newer), everything free runs: `saer scan`, `saer fix`, `saer check`, and `saer init` and `saer ci` with no account. The full scan, the agent tools and the Team check need the Mac, and that includes a CI runner. Alpine, Intel Macs and Windows are not supported.

## Tell us where it falls short

If a token, component or theme in your project is not found, run `saer wrong` on the finding or [send feedback](https://saer.app/feedback) with your stack and what you expected. See [troubleshooting](https://saer.app/docs/troubleshooting).
