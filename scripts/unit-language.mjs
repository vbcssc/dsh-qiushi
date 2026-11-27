#!/usr/bin/env node
/**
 * unit-language.mjs — the reasoning-language row, mounted for real in one preset scope.
 *
 * check-patch.mjs proves the generated document names the row at the right offset. This
 * proves the module it names actually lands first: a real Cordis context, a real prompt
 * assembly, with the neighbours the composition supplies.
 *
 * The failure this guards is not "the text is missing" — it is "the text is there but
 * reads after the methodology", which is exactly what happened when the rule was the
 * persona's first sentence: the persona sits at 0, so the rule arrived after every
 * section this preset contributes.
 *
 * Checked:
 *   1. the section renders exactly once, under its declared name;
 *   2. it renders after the harness identity and the PTC lead slot, and before both the
 *      methodology (-400) and the persona (0);
 *   3. its body is the module's own constant, byte for byte;
 *   4. a scope that never mounts the row does not get the section;
 *   5. disposing the row removes the section;
 *   6. it carries no template hole, because it is registered with interpolate:false.
 */

import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

import { Context } from '@deepseek-ai/cordis'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'

import * as Language from '../src/language.js'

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

/** The neighbours the shipped composition contributes, registered in the PARENT scope. */
function neighbours(ctx) {
  ctx.systemPrompt.section({ name: 'test:identity', order: -1000, interpolate: false, text: () => 'IDENTITY' })
  ctx.systemPrompt.section({ name: 'test:lead', order: -500, interpolate: false, text: () => 'LEAD' })
  ctx.systemPrompt.section({ name: 'test:methodology', order: -400, interpolate: false, text: () => 'METHODOLOGY' })
  ctx.systemPrompt.section({ name: 'test:persona', order: 0, interpolate: false, text: () => 'PERSONA' })
}

/**
 * Build a context with a preset scope that does or does not mount the row.
 * @param options - whether to mount the row in the preset scope
 * @returns the context and the scope key to assemble for
 */
async function harness({ mounted = true } = {}) {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt, {})
  neighbours(ctx)
  let preset
  await ctx.plugin((inner) => {
    preset = createScope(inner, { name: 'qiushi-base-preset' })
  })
  if (mounted) await preset.ctx.plugin(Language)
  return { ctx, key: scopeOf(preset.ctx) }
}

await test('the section renders exactly once under its declared name', async () => {
  const { ctx, key } = await harness()
  const sections = (await ctx.systemPrompt.assemble({ scope: key })).sections
  const mine = sections.filter(section => section.name === Language.SECTION_NAME)
  assert.equal(mine.length, 1, 'rendered ' + mine.length + ' times')
})

await test('the section renders after identity and the lead, before methodology and persona', async () => {
  const { ctx, key } = await harness()
  const order = (await ctx.systemPrompt.assemble({ scope: key })).sections.map(section => section.name)
  const at = order.indexOf(Language.SECTION_NAME)
  assert.ok(at !== -1, 'section missing: ' + order.join(','))
  assert.ok(at > order.indexOf('test:identity'), 'renders before identity: ' + order.join(','))
  assert.ok(at > order.indexOf('test:lead'), 'renders before the lead: ' + order.join(','))
  assert.ok(at < order.indexOf('test:methodology'), 'renders after the methodology: ' + order.join(','))
  assert.ok(at < order.indexOf('test:persona'), 'renders after the persona: ' + order.join(','))
})

await test('the rendered body is the module constant', async () => {
  const { ctx, key } = await harness()
  const mine = (await ctx.systemPrompt.assemble({ scope: key })).sections
    .find(section => section.name === Language.SECTION_NAME)
  assert.equal(mine.text, Language.SECTION_TEXT)
})

await test('a scope that does not mount the row does not get the section', async () => {
  const { ctx, key } = await harness({ mounted: false })
  const names = (await ctx.systemPrompt.assemble({ scope: key })).sections.map(section => section.name)
  assert.ok(!names.includes(Language.SECTION_NAME), 'leaked into: ' + names.join(','))
})

await test('disposing the row removes the section (registry contributions prove disposal)', async () => {
  const ctx = new Context()
  await ctx.plugin(SystemPrompt, {})
  const fiber = await ctx.plugin(Language)
  const before = (await ctx.systemPrompt.assemble({})).sections
    .some(section => section.name === Language.SECTION_NAME)
  assert.ok(before, 'section must render while the row is mounted')
  await fiber.dispose()
  const after = (await ctx.systemPrompt.assemble({})).sections
    .some(section => section.name === Language.SECTION_NAME)
  assert.ok(!after, 'the section outlived its plugin')
})

await test('the rule carries no template hole', () => {
  assert.ok(!Language.SECTION_TEXT.includes('${'), 'interpolate:false, so a hole would print literally')
  assert.ok(!Language.SECTION_TEXT.includes('{{'), 'a brace pair would fail assembly or print literally')
})

await test('the rule names the reasoning field it constrains', () => {
  assert.ok(Language.SECTION_TEXT.includes('reasoning_content'))
  assert.ok(Language.SECTION_TEXT.includes('中文'))
})

process.stdout.write('\n' + passed + ' passed, ' + failures.length + ' failed\n')
if (failures.length > 0) process.exitCode = 1
