<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# Plant catalog is generated from the Vision Pro app

`src/lib/catalog.json` and `public/plants/*.webp` are BUILD OUTPUTS, not
hand-edited files. The app repo's `PlantItem.sampleCatalog`
(`~/Verde-Vision/Test/Test/Models/PlantItem.swift`) is the source of truth
for which plants exist, their sizes, prices, and field-guide copy.

When a plant is added to the app, regenerate both:

    npm run sync:catalog

That runs `scripts/gen-catalog.mjs` (parses the Swift catalog into
catalog.json) and `scripts/sync-thumbs.py` (copies the app's thumbnail
renders into public/plants as 512px WebP). Commit the results. The Prices
grid and the Plant Library both read catalog.json, so skipping this leaves
a new plant invisible in the dashboard.

Note: the parser deliberately skips `PlantItem(` chunks whose `name:` is an
expression rather than a string literal — those are the hardscape surface
factories (turf, paver styles), which bill per sq ft and are not catalog rows.

# Every catalog item needs a 2D symbol and a 3D body here

The catalog brings a name, sizes and a thumbnail. The two drawings are made in
this repo, and without them an item is a generic mark on the plan and a
stand-in in 3D. The full recipe is "Adding Something to the Catalog" in the app
repo's `AGENTS.md`. In short:

- **Plants**: by hand. A code and kind in `src/lib/viewer/catalog.ts`, a symbol
  in `src/lib/viewer/symbols.ts`, and a 3D body of its own: the shape in
  `viewer/bodies/`, drawn in WebGL (`viewer/gl/`, and listed in `GL_MODELS`) and
  on the plain canvas (`LivingBlueprint.tsx`).
- **Furniture**: generated from the app's model, then looked at:

      npm run gen:furniture -- --app ~/Verde-Vision

  It writes `src/lib/viewer/furniture/` (never edit that JSON by hand). Lines
  inside a plan symbol, and parts to leave out of a 3D body, are set at the top
  of `scripts/gen-furniture.py`.

Then send the symbols to the app, which prints the same ones:

    npm run gen:plan-symbols

`/dashboard/projects/fixture/site-plan?furniture=1` shows every piece of
furniture, and `/dashboard/projects/fixture/webgl?scene=one&m=<Model>` any one
item, with no login (`npm run dev` only).

An item must be in the App Store build before it goes live here. An older app
shows a small green box in its place.
