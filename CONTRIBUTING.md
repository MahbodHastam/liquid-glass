# Contributing

```sh
pnpm install
pnpm build   # once, before the playground
pnpm dev     # playground. /?variants shows every variant
```

Before a pull request, run `pnpm lint:fix`, `pnpm typecheck`, `pnpm test` and `pnpm build && pnpm size`. CI also runs
`pnpm test:e2e` in Chromium, Firefox and WebKit.

## Add a glass variant

A variant is one file. You describe the shape of the surface. Refraction, colour fringes, light, rotation, the
rounded rim and the jelly stretch are worked out from that.

### 1. Write it

`src/variants/corduroy.ts`:

```ts
import { defineGlassVariant } from '../core/variants'

/** Soft upright ribs. */
export default defineGlassVariant({
  name: 'corduroy',
  defaults: { patternSize: 20, patternDepth: 0.4 },
  surface: /* glsl */ `
vec3 surface(vec2 p, float aa) {
  return vec3(sin(6.2832 * p.x), 0.0, 0.0);
}
`,
})
```

`surface` is called once per pixel.

|              | What it is                                                                                                               |
| ------------ | ------------------------------------------------------------------------------------------------------------------------ |
| `p`          | Position in cells. 1 is `patternSize` px. The origin is the middle of the lens, y points down                            |
| `aa`         | Size of a pixel in the same unit. Soften hard edges with it: `smoothstep(0.0, aa * 2.0, edge)`                           |
| returns `xy` | Tilt of the glass, about -1 to 1: the way the surface faces. `vec2(1, 0)` faces right. A bump faces away from its middle |
| returns `z`  | Shade, from -1 (dark) to 1 (light). For grooves. Often 0                                                                 |

`defaults` takes any [prop](https://liquid-glass.bodbod.ir/docs/api/liquid-glass#props) with a number or a colour,
except `radius`. A variant without `surface` only sets those, like `frosted`.

For something irregular, put `NOISE` from `./noise` in front. It adds `random` and `noise`; see `rain.ts`.

Keep the `/* glsl */` comment: the build minifies what follows it.

### 2. List it

Add it to `src/variants/index.ts`. The name is the key. That is all it takes to get the types, the gallery, the
playground menu and the tests.

### 3. Look at it

Run `pnpm build --watch` next to `pnpm dev` and open `/?variants&only=corduroy`. Check that:

- the pill, the circle, the card and the panel all look good
- it works on the `colour`, `light` and `dark` backdrops
- edges are smooth

### 4. Describe it

Add a row to `docs-site/content/docs/2.guide/5.variants.md`.

### Rules

- **No animation.** An idle page draws no frames, and variants keep it that way.
- **No textures and no reads of the backdrop.** Loops over the 9 nearest cells are fine, more is slow on phones.
- **Your own code.** If you adapted it, say from where, and check that its licence allows MIT.
- All built-in variants together have to stay under 4 KiB. `pnpm size` checks it.

A variant doesn't have to be in this package. You can publish the same object on its own, and people pass it to
the `variant` prop.
