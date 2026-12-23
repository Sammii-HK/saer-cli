# Releasing eslint-plugin-saer

These are the steps for 0.1.0-beta.1, the first release. Do them in order. Each step says what you should see, and to stop if you do not see it. Replace the version for later releases.

## 1. What must be live first

The plugin reads `saer check`, which is new in `saer-cli` 0.2.0-beta.14. Do not publish the plugin before all four of these are true.

```sh
npm view saer-cli@0.2.0-beta.14 version
npm view @lunar-computing/saer-darwin-arm64@0.2.0-beta.14 version
npm view saer-cli dist-tags
npm view eslint-plugin-saer
```

1. The first two print `0.2.0-beta.14`.
2. `latest` is `0.2.0-beta.14` or newer. The README installs `saer-cli` with no tag, and an older one is refused by npm.
3. The last one is a 404 (it was on 22 December 2026). If a package is there, somebody took the name: stop.
4. saer.app serves free engine `0.2.0-free.13` or newer. People whose npm skips optional packages get the engine from there. On 22 December it still served free.12, and `saer check` answers that with "needs a newer engine". To check, on an Apple Silicon Mac:

```sh
cd "$(mktemp -d)" && npm init -y >/dev/null && npm install --omit=optional saer-cli@0.2.0-beta.14
echo 'export const A = () => <img src="/a.png" />;' > a.jsx
HOME="$PWD/home" npx --no-install saer-cli check --all
```

You should see one warning about the image, and no message about an older engine.

`saer-cli` 0.2.0 adds Linux, and README.md says so. That text reaches npm only with a new version of the plugin. The plugin itself needs no change: it repeats what `saer-cli` says.

## 2. Merge

The branch is `feat/eslint-plugin-release`. It adds `packages/eslint-plugin-saer` and one step in `.github/workflows/ci.yml`, and changes nothing else.

1. Merge beta.14 into `main` first, then this branch, through a pull request.
2. The CI job "Tests and audit" must be green.

The repository must be updated before npm, because the npm page links to it.

## 3. Test the package you are about to publish

On an Apple Silicon Mac, with a clean checkout of `main`:

```sh
cd packages/eslint-plugin-saer
npm install --no-package-lock
npm test
npm pack --dry-run
```

`npm test` ends with `fail 0`. `npm pack --dry-run` lists exactly these 11 files: `package.json`, `README.md`, `CHANGELOG.md`, `LICENSE`, `bin/eslint-plugin-saer.js`, and in `lib/` `build.js`, `diff.js`, `index.d.ts`, `index.js`, `results.js` and `scan.js`.

Then try the real file in an empty project, with the engine from npm:

```sh
npm pack
PLUGIN="$PWD/$(ls eslint-plugin-saer-*.tgz)"
cd "$(mktemp -d)" && git init -q && npm init -y >/dev/null
npm install --save-dev "$PLUGIN" saer-cli eslint
mkdir src
echo ':root { --color-brand: #5b4bd6; }' > src/tokens.css
echo 'export const A = () => <img src="/a.png" />;' > src/a.jsx
cat > eslint.config.mjs <<'END'
import saer from "eslint-plugin-saer";
export default [
  { files: ["**/*.jsx"], languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } } },
  saer.configs.recommended,
];
END
npx --no-install eslint-plugin-saer scan && npx --no-install eslint .
```

You should see one `saer/warning` in `src/a.jsx`, and exit code 0.

## 4. Publish

```sh
cd packages/eslint-plugin-saer
rm -f eslint-plugin-saer-*.tgz
npm whoami
npm publish
```

`npm publish` runs the tests again, then publishes with the tag `latest`, which `package.json` sets. The name is claimed at this moment.

## 5. Check it

```sh
npm view eslint-plugin-saer version dist-tags peerDependencies
```

Repeat the small project of step 3 with `eslint-plugin-saer` in place of `"$PLUGIN"`. Then tag the commit `eslint-plugin-v0.1.0-beta.1`, and only then link to the plugin from the main README and saer.app.

## Roll back

A published version can never be changed or used again. Pick the first one that fits.

1. **A bug.** Fix it, raise the version, publish. If an earlier version was good, point people at it meanwhile: `npm dist-tag add eslint-plugin-saer@<good version> latest`.
2. **A bad version nobody should install.** `npm deprecate eslint-plugin-saer@0.1.0-beta.1 "Use <version>. This one <what is wrong>."` It still installs, with that warning.
3. **Something that must not be public.** Within 72 hours: `npm unpublish eslint-plugin-saer@0.1.0-beta.1`. If it is the only version, the package goes too, and the name cannot be published again for 24 hours. Treat anything secret in it as seen.

For a user, going back is removing the plugin from `eslint.config` and uninstalling it. It changes no source file unless they ran `eslint --fix`, and it leaves only `.saer/eslint/`.
