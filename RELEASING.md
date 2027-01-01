# Releasing

Three packages are published, always together and with the same version: the library, `packages/openapi` and `packages/oxlint-plugin`.

A version on npm can't be changed, and its number can't be used again. So look twice before you push a tag.

## Each release

1. `bun run release version 0.2.0` writes the version into every package.
2. Say what is new in `CHANGELOG.md`, and what people have to change first.
3. `bun run check` and `bun run release check`. The workflow `browsers.yml` has to be green too: it runs the library in Chromium, Firefox, WebKit and Safari. `bun run check:browsers` does the same here, without Safari unless this is a Mac.
4. Commit, get it onto `main`, and tag that commit: `git tag v0.2.0 && git push origin v0.2.0`.
5. The workflow `release.yml` runs every gate again, and waits for someone to approve it. Then it publishes to npm and JSR. If it breaks off halfway, run it again: it leaves out what is there already.
6. See that the pages on npm and JSR show the new version, and write the release notes on GitHub.

## The first one

1. Push `main` first: the READMEs on npm link to the docs there.
2. Publish by hand, since the setting that connects a package to a workflow is on the package's own page: `npm login` with an account that may publish for `osofos`, then `bun run release publish`. If it breaks off halfway, run it again.
3. On npm, in the settings of each package, add this repository as a trusted publisher: the workflow `release.yml`, the environment `release`, and the action `npm publish`, which isn't ticked by default. It then needs no token. npm forgets a connection that isn't used within two days.
4. On JSR, make the scope `osofos` and the package `safefetch` in it, and link it to this repository. Then the workflow can publish there.
5. On GitHub, make the environment `release` with yourself as a required reviewer. Until then, a tag publishes without asking.
