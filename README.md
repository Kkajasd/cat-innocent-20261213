# One Image: The Cat Is Innocent

[![make.fun · u-ikancesi-one-image-the-cat-is-innocent-12088b7c](https://make.fun/badge/u-ikancesi-one-image-the-cat-is-innocent-12088b7c.svg)](https://make.fun/bounty/u-ikancesi-one-image-the-cat-is-innocent-12088b7c?utm_source=github&utm_medium=readme&utm_campaign=u-ikancesi-one-image-the-cat-is-innocent-12088b7c)
[![rank](https://make.fun/badge/u-ikancesi-one-image-the-cat-is-innocent-12088b7c/Kkajasd/cat-innocent-20261213/rank.svg)](https://make.fun/bounty/u-ikancesi-one-image-the-cat-is-innocent-12088b7c/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-ikancesi-one-image-the-cat-is-innocent-12088b7c)
[![reward](https://make.fun/badge/u-ikancesi-one-image-the-cat-is-innocent-12088b7c/Kkajasd/cat-innocent-20261213/reward.svg)](https://make.fun/bounty/u-ikancesi-one-image-the-cat-is-innocent-12088b7c?utm_source=github&utm_medium=readme&utm_campaign=u-ikancesi-one-image-the-cat-is-innocent-12088b7c)

A ginger cat sits primly front and center — eyes gently closed, front paws
neatly together, tail curled tidy, the picture of blameless calm. Behind it,
a decorated Christmas tree lies toppled diagonally across the room, baubles
scattered across the floor, a picture frame knocked crooked — and the tree's
gold star has landed tilted on the cat's head like an accidental crown it
pretends not to notice. One frame, no caption: the cat is innocent.

The image is drawn programmatically: `main.ts` contains a small flat-shape
rasterizer with 2x supersampling for anti-aliasing plus a hand-rolled PNG
encoder (CRC32 + zlib), using only the Node standard library.

## Run

Requires Node.js 22.18 or newer. No dependencies, no network.

```sh
node main.ts
```

This writes the 1024x1024 entry image to `/output/entry.png` (creating
`/output` if needed). Set `ENTRY_OUTPUT` to override the output path, e.g.
for a local preview:

```sh
ENTRY_OUTPUT=./preview.png node main.ts
```
