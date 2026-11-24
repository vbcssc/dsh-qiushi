/**
 * dsh-qiushi — this package IS its `dsh.bundle.patch` document plus the one prompt
 * row it mounts from `src/methodology.js`.
 *
 * The preset is generated into `cordis.patch.yml`; nothing here exports runtime API.
 * What it changes relative to `dsh-zcode`:
 *
 * - One extra prompt section, `qiushi:methodology`, carrying the 求是 methodology as
 *   distilled rules rather than as ten invocable skills. It renders before the
 *   persona.
 * - Nothing else. The named subagent rows, the situational injection, the shell hint
 *   and the three guards all arrive unchanged, and no Team row is added or removed.
 *
 * ## Why this derives from `dsh-zcode` and not from `dsh-qiushi-team`
 *
 * The Team bundles in this family establish delegation by GATING the five
 * `subagent*` rows and dropping `zcode-subagent-return-guidance`, because Team
 * re-registers `send_message` / `list_agents` / `interrupt_agent` itself and a
 * duplicate registration throws at load. Deriving from a Team bundle would mean
 * undoing five gates and re-adding one dropped row — three separate inversions, and
 * every one of them a place where a later upstream change could leave a preset that
 * looks de-Teamed but still carries a Team-shaped constraint. Deriving from the base
 * bundle adds the same methodology section to a composition that never had the Team
 * shape at all, so "no Team tools, no Team discipline" is the default rather than
 * something this generator has to remove.
 *
 * The prompt text is shared with the two Team bundles, because it never names a
 * calling convention and never names a delegation mechanism.
 * @module dsh-qiushi
 */

export {}
