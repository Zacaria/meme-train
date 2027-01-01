# Contributing

Please follow the [Code of Conduct](CODE_OF_CONDUCT.md) and report vulnerabilities as described in the [security policy](SECURITY.md).

Use [Conventional Commits](https://www.conventionalcommits.org/) for every commit and pull request title: `type(scope): subject`. The scope is optional; use `!` before the colon for a breaking change. Write a nonempty subject.

Supported types are `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, and `revert`.

Commit examples:

- `feat: add batch filtering`
- `fix(api): reject invalid requests`

Pull request title examples:

- `docs: clarify contribution guidelines`
- `feat(api)!: change batch response`

## Checks on a pull request

Every pull request is checked for its title, the message of each commit, the code and the GitHub workflows. Run the code checks locally with:

```sh
uvx ruff@0.17.8 check .
npx --yes @biomejs/biome@2.6.12 lint .
uvx --from actionlint-py==1.7.12.25 actionlint
npm test
```

Biome warnings and infos do not fail the check, only errors do.

Optional: with [lefthook](https://lefthook.dev) installed, `lefthook install` checks the message and the changed files on each commit, and all the code on each push.

## Releases

1. Update the version, then add it to the changelog:

   ```sh
   git fetch --tags
   npm version <version> --no-git-tag-version
   npx --yes --package conventional-changelog@8.1.3 --package conventional-changelog-conventionalcommits@10.4.3 \
     conventional-changelog -p conventionalcommits
   ```

2. In `CHANGELOG.md`, move the `# Changelog` heading back to the first line: the command writes the new version above it.
3. Merge the pull request, then run `gh release create v<version> --generate-notes`.

A release does not deploy the Worker.
