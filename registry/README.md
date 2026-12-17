# Saer component registry

Seven editable React and Tailwind CSS 4 components in the shadcn registry format: button, badge, card, input, select, switch and tabs. They are generic: they apply a set of colour, type, spacing and radius tokens (see the `cssVars` in `registry.json`) and have nothing in them that depends on the Saer engine, an account or any credential.

Whether to submit this registry to shadcn's registry directory, and under what namespace, is not decided yet.

## Install

In a shadcn-configured React and Tailwind 4 project, use the full URL of an item as served from a registry host. The default host for these items has not been set up for this repository yet, so the quickest route today is to install from a local copy of an item file:

```sh
npx shadcn@latest add ./saer-button.json
```

The item JSON files are built from `registry.json` and `components/` with `npx shadcn@latest build` (see the shadcn documentation for the current command and options). Components install under the configured UI folder's `saer` subdirectory, so an existing shadcn `button` file is kept apart. The items apply global colour, type, spacing and radius tokens, so review the theme changes before installing into an existing design system. Select declares `lucide-react`. Custom fonts need to be loaded separately.

## What was tested

Before this repository was made, the seven items were installed into a throwaway shadcn project with the shadcn CLI 4.24.1 (React 19.1, Tailwind CSS 4.1, TypeScript 5.8), which type-checked and compiled, and an existing UI button was preserved. The item files validated against the shadcn schemas. That run used the monorepo's build step, which is not part of this repository, and has not been repeated from here. The components are in beta; this does not establish cross-browser or assistive-technology certification.

## Files

- `registry.json`: the flat shadcn source manifest. Its files resolve relative to this folder.
- `components/`: the seven component sources.

MIT licence, like the rest of this repository.
