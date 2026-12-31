# Contributing

Use [Conventional Commits](https://www.conventionalcommits.org/) for every commit and pull request title: `type(scope): subject`. The scope is optional; use `!` before the colon for a breaking change. Write a nonempty subject.

Supported types are `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, and `revert`.

Commit examples:
- `feat: add batch filtering`
- `fix(api): reject invalid requests`

Pull request title examples:
- `docs: clarify contribution guidelines`
- `feat(api)!: change batch response`

## Checks on a pull request

Every pull request is checked for its title, the message of each commit and the code. Run the code checks locally with:

```sh
uvx ruff@0.17.8 check .
npx --yes @biomejs/biome@2.6.12 lint .
npm test
```

Biome warnings and infos do not fail the check, only errors do.

Optional: with [lefthook](https://lefthook.dev) installed, `lefthook install` checks the message and the changed files on each commit, and all the code on each push.
