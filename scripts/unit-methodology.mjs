#!/usr/bin/env node
/**
 * unit-methodology.mjs — the methodology row, mounted for real in one preset scope.
 *
 * check-patch.mjs proves the generated document says the right thing. This proves the
 * module that document names actually does it: a real Cordis context, a real prompt
 * assembly, and the shipped text read from disk.
 *
 * Checked:
 *   1. the section renders exactly once, under its declared name;
 *   2. it renders BEFORE the persona and AFTER a section at the PTC lead's slot, which is
 *      the placement the module's own JSDoc argues for and the one thing a renumbering
 *      would break silently — this composition mounts no PTC lead, but the slot ordering
 *      it protects is the same one;
 *   3. its body is the file on disk, byte for byte — no paraphrase, no trim drift;
 *   4. a second scope that never mounts the row does not get the section, so the row is
 *      scope-local and cannot leak into another preset;
 *   5. the frame carries no template hole, because it is registered with
 *      interpolate:false and a stray ${ would otherwise print literally.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'

import * as Methodology from '../src/methodology.js'

const fromTools = createRequire(createRequire(import.meta.url).resolve('@deepseek-ai/dsh-tools'))
const { createScope, scopeOf } = await import(pathToFileURL(fromTools.resolve('@deepseek-ai/dsh-scope')).href)

let passed = 0
const failures = []

async function test(label, body) {
  try {
    await body()
    passed += 1
    process.stdout.write('PASS ' + label + '\n')
  } catch (error) {
    const line = 'FAIL ' + label + ' - ' + error.message
    failures.push(line)
    process.stdout.write(line + '\n')
  }
}

/** A persona section at the slot the shipped persona occupies, so ordering is observable. */
function persona(ctx) {
  return ctx.get('systemPrompt').section({
    name: 'test:persona',
    order: 0,
    interpolate: false,
    text: () => 'PERSONA',
  })
}

/** A section at the slot the PTC lead occupies. */
function lead(ctx) {
  return ctx.get('systemPrompt').section({
    name: 'test:lead',
    order: -500,
    interpolate: false,
    text: () => 'LEAD',
  })
}

/**
 * Build a context with a preset scope that does or does not mount the row.
 * @param mounted - whether the methodology row is mounted in the preset scope
 * @returns the context and the scope key to assemble for
 */
async function harness({ mounted = true } = {}) {
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  // The two neighbours live in the PARENT scope, like the harness's own identity row and
  // the PTC lead: the section under test must order against sections it does not own.
  persona(ctx)
  lead(ctx)
  let preset
  await ctx.plugin((inner) => {
    preset = createScope(inner, { name: 'qiushi-base-preset' })
  })
  if (mounted) await preset.ctx.plugin(Methodology)
  return { ctx, key: scopeOf(preset.ctx) }
}

const SHIPPED = readFileSync(new URL('../text/methodology.md', import.meta.url), 'utf8').trim()

await test('the section renders exactly once under its declared name', async () => {
  const { ctx, key } = await harness()
  const sections = (await ctx.get('systemPrompt').assemble({ scope: key })).sections
  const mine = sections.filter(section => section.name === Methodology.SECTION_NAME)
  assert.equal(mine.length, 1, 'rendered ' + mine.length + ' times')
})

await test('the section renders after the lead slot and before the persona', async () => {
  const { ctx, key } = await harness()
  const sections = (await ctx.get('systemPrompt').assemble({ scope: key })).sections
  const order = sections.map(section => section.name)
  const at = order.indexOf(Methodology.SECTION_NAME)
  assert.ok(at !== -1, 'section missing: ' + order.join(','))
  assert.ok(at > order.indexOf('test:lead'), 'renders before the lead: ' + order.join(','))
  assert.ok(at < order.indexOf('test:persona'), 'renders after the persona: ' + order.join(','))
})

await test('the rendered body is the file on disk', async () => {
  const { ctx, key } = await harness()
  const mine = (await ctx.get('systemPrompt').assemble({ scope: key })).sections
    .find(section => section.name === Methodology.SECTION_NAME)
  assert.equal(mine.text, SHIPPED)
})

await test('a scope that does not mount the row does not get the section', async () => {
  const { ctx, key } = await harness({ mounted: false })
  const names = (await ctx.get('systemPrompt').assemble({ scope: key })).sections.map(section => section.name)
  assert.ok(!names.includes(Methodology.SECTION_NAME), 'leaked into: ' + names.join(','))
})

await test('disposing the row removes the section (registry contributions prove disposal)', async () => {
  const ctx = new Context()
  await mountAgentLoopTestDependencies(ctx)
  const fiber = await ctx.plugin(Methodology)
  const before = (await ctx.get('systemPrompt').assemble({})).sections
    .some(section => section.name === Methodology.SECTION_NAME)
  assert.ok(before, 'section must render while the row is mounted')
  await fiber.dispose()
  const after = (await ctx.get('systemPrompt').assemble({})).sections
    .some(section => section.name === Methodology.SECTION_NAME)
  assert.ok(!after, 'the section outlived its plugin')
})

await test('the frame carries no template hole', () => {
  assert.ok(!SHIPPED.includes('${'), 'interpolate:false, so a hole would print literally')
})

process.stdout.write('\n' + passed + ' passed, ' + failures.length + ' failed\n')
if (failures.length > 0) process.exitCode = 1