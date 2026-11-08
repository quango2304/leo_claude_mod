# The dog's pictures

`idle.png`, `typing.png`, `working.png`, `done.png`: the golden dog's head in four moods, 64×64, transparent background. `scripts/dog-art.ts` turns them into `hooks/dogArt.ts` (run `bun scripts/dog-art.ts` after changing one); the plugin draws that file as SVG and never reads the PNGs or calls any service.

| File | Mood | How it was made |
| --- | --- | --- |
| `typing.png` | listening: bright open eyes | the base dog |
| `idle.png` | dozing: eyes shut, mouth flat | the base, edited with "eyes shut as sleepy lines" |
| `working.png` | working: furrowed brows, tongue out | the base, edited with "narrowed determined eyes, panting" |
| `done.png` | cheering: happy closed eyes | the base, edited with "both eyes gently closed" |

## How they were made

1. A reference image of a golden dog head with `agy` (Gemini image generation): front view, floppy brown ears, brown patch over one eye, cream muzzle, pixel-art style.
2. Pixellab `POST /v2/image-to-pixelart` (`fixer: true`, `init_image_strength: 400`, 1024×1024 → 64×64) turned it into the base dog. The white background was flood-filled to transparent and pale edge pixels dropped.
3. Pixellab `POST /v2/edit-image-pro-flash` (`method: "text"`, `no_background: true`, 64×64) made each mood from the base with a short description, so all four share one design.

The Pixellab calls need a token (`Authorization: Bearer …`) from your Pixellab account; keep it in your environment, not in this repo. A 64×64 edit costs about 5 generations.
