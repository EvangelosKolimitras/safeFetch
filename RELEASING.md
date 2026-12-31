# Releasing

Three packages are published, always together and with the same version: the library, `packages/openapi` and `packages/oxlint-plugin`.

A version on npm can't be changed, and its number can't be used again. So look twice before you push a tag.

## Each release

1. `bun run release version 0.2.0` writes the version into every package.
2. Say what is new in `CHANGELOG.md`, and what people have to change first.
3. `bun run check` and `bun run release check`.
4. Commit, get it onto `main`, and tag that commit: `git tag v0.2.0 && git push origin v0.2.0`.
5. The workflow `release.yml` runs every gate again, and waits for someone to approve it. Then it publishes to npm and JSR. If it breaks off halfway, run it again: it leaves out what is there already.
6. See that the pages on npm and JSR show the new version, and write the release notes on GitHub.

## Before the first one

1. **Decide the names.** `safefetch` stands for the library's name everywhere, in the code the generator writes and in the lint rules too. npm is likely to refuse it, because `safe-fetch` exists, and the scope `@safefetch` is registered. A scope of your own always works.
2. Take the line `"private": true` out of the three `package.json` files, and "Not published yet" out of the README. `bun run release check` finds what is left.
3. Publish the first version by hand, since the setting that connects a package to a workflow is on the package's own page: `npm login`, then `bun run release publish`.
4. On npm, in the settings of each package, add this repository as a trusted publisher: the workflow `release.yml`, the environment `release`, and the action `npm publish`, which isn't ticked by default. It then needs no token. npm forgets a connection that isn't used within two days.
5. On JSR, make the package and link it to this repository. Then the workflow can publish there.
6. On GitHub, make the environment `release` with yourself as a required reviewer. Until then, a tag publishes without asking.
