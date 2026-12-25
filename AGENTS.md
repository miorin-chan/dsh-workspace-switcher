# Agent Guidelines

Bundle-specific rules for `@miorin/dsh-workspace-switcher`, supplementing the enclosing workspace `AGENTS.md`,
`AGENTS.local.md`, `plugins/AGENTS.md`, and `.agents/skills/`.

## Documentation and locales

- Read [docs/DESIGN.md](docs/DESIGN.md) before changing product behavior, and index implementation notes
  and verification records in [docs/README.md](docs/README.md).
- Screenshots are defined in `scripts/shots.mts`; refresh them with `npx @miorin/dsh-plugin-shots --write`.

## Structure and boundaries

- Keep the plugin row id stable.
- Read the header of `src/client/index.ts` before changing it.
- Keep `src/client/model.ts` a pure row, recency, and filter model; the client test drives it
  through the built `client.js`.
- Import DSH packages as types only.
  The one runtime exception is `@deepseek-ai/dsh-client-ui-primitives`, from the DSH Web shell’s shared module table,
  for public menu controls and icons.

## Build, check, and format

- On checkout, first run `pnpm --dir ../../packages/dsh-global-overlay install --frozen-lockfile`
  and `pnpm --dir ../../packages/dsh-session-list install --frozen-lockfile` to build the linked packages,
  then `pnpm install --frozen-lockfile` here.
  Run `npm test`, `npm run check`, and `npm pack --dry-run --json` to verify.
- After a DSH upgrade, also verify the picker in the running UI.
