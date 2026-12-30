import { readdirSync } from 'node:fs'
import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { DEFAULT_PARAMS, resolveParams } from '../src/core/params'
import { peekRenderer } from '../src/core/renderer'
import type { GlassVariant } from '../src/core/variants'
import { findVariant, loadVariant } from '../src/core/variants'
import { createLiquidGlass, defineGlassVariant, LiquidGlass } from '../src/index'
import { variants } from '../src/variants'

afterEach(() => vi.restoreAllMocks())

const all = Object.entries(variants) as Array<[string, GlassVariant]>

describe('built-in variants', () => {
  it('lists every file in src/variants', () => {
    const files = readdirSync('src/variants')
      .map((f) => f.replace('.ts', ''))
      .filter((f) => f !== 'index' && f !== 'noise')
    expect(all.map(([name]) => name).sort()).toEqual(files.sort())
  })

  it.each(all)('%s is well formed', (name, v) => {
    expect(v.name).toBe(name)
    // unknown params would be missing here, values out of range would be clamped
    expect(resolveParams(v.defaults)).toEqual({ ...DEFAULT_PARAMS, ...v.defaults })
    expect(v.surface ?? 'vec3 surface(vec2 p, float aa)').toContain(
      'vec3 surface(vec2 p, float aa)',
    )
  })
})

describe('loadVariant', () => {
  it('has clear and frosted at once, and fetches the others', async () => {
    expect(findVariant('clear')).toBe(variants.clear)
    expect(findVariant('frosted')).toBe(variants.frosted)
    expect(await loadVariant('pyramids')).toBe(variants.pyramids)
    expect(findVariant('pyramids')).toBe(variants.pyramids)
  })

  it('warns about an unknown name and uses clear glass', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await loadVariant('nope' as never)).toBe(variants.clear)
    expect(warn.mock.calls.flat().join()).toContain('"nope"')
  })
})

const theLens = () => [...(peekRenderer() as any).lenses][0]
const mine = defineGlassVariant({ name: 'mine', defaults: { blur: 9, patternSize: 50 } })

describe('<LiquidGlass variant>', () => {
  it('waits for a variant, then uses it with its defaults', async () => {
    const wrapper = mount(LiquidGlass, { props: { variant: 'rain' }, attachTo: document.body })
    await vi.waitFor(() => expect(theLens().variant).toBe(variants.rain))
    expect(theLens().params.patternSize).toBe(variants.rain.defaults!.patternSize)
    await wrapper.setProps({ variant: undefined })
    expect(theLens().variant).toBe(variants.clear)
    expect(theLens().params).toEqual(DEFAULT_PARAMS)
    wrapper.unmount()
  })

  it('takes your own variant; props win over its defaults, and those over the app defaults', async () => {
    const wrapper = mount(LiquidGlass, {
      props: { variant: mine, patternSize: 12 },
      attachTo: document.body,
      global: { plugins: [createLiquidGlass({ defaults: { blur: 1, zoom: 1.5 } })] },
    })
    await nextTick()
    expect(theLens().variant).toEqual(mine)
    expect(theLens().params).toMatchObject({ blur: 9, zoom: 1.5, patternSize: 12 })
    expect(wrapper.attributes('style')).toContain('blur(9px)')
    wrapper.unmount()
  })

  it('takes a variant for the whole app, under the app defaults', async () => {
    const wrapper = mount(LiquidGlass, {
      attachTo: document.body,
      global: { plugins: [createLiquidGlass({ variant: mine, defaults: { blur: 1 } })] },
    })
    await nextTick()
    expect(theLens().params).toMatchObject({ blur: 1, patternSize: 50 })
    wrapper.unmount()
  })

  it('leaves the type of a button alone', () => {
    const wrapper = mount(LiquidGlass, {
      props: { as: 'button', variant: 'frosted' },
      attrs: { type: 'button' },
    })
    expect(wrapper.attributes('type')).toBe('button')
    expect(wrapper.attributes('variant')).toBeUndefined()
    wrapper.unmount()
  })
})
