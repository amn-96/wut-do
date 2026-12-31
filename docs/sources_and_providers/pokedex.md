# The offline Pokédex

Stats, types, abilities, forms, evolution methods and movesets, as they were in the game you pick.

## Where to open it

- The book button on home, or the Pokédex row in a Pokémon game's menu, which picks that game.
- The Pokédex tab in the side panel of any guide to a Pokémon game. The guide's title picks the game, and you can change it there.
- A Pokémon's name or sprite in a Bulbapedia guide, which opens the tab on it. The boss cards' large art isn't linked on Bulbapedia, so tap the name.

A title that doesn't name one mainline game (spin-offs, hacks) keeps the last game you picked (`dexGameFor` in `query.ts`).

## Where the data comes from

[PokéAPI](https://github.com/PokeAPI/pokeapi)'s CSV files (`data/v2/csv`), read at one pinned commit (`POKEAPI_COMMIT` in `packages/core/src/pokedex/build.ts`). Changing the data means changing that commit.

Both apps ship it, so it works offline with nothing to download: the Android APK and the hub's web app each carry `pokedex.bin`, the data and sprites as gzipped JSON. The hub itself neither builds nor serves it.

## Rebuilding the data

The pack is not built by any app build or CI run. It is kept, with its builder `build-pokedex.mts`, on the Forgejo-only branch `pokedex-data`, so the sprites are never in `main` or on GitHub. `npm run pokedex` (`scripts/fetch-pokedex.sh`, which the web package's scripts and CI run) copies it to `packages/web/src/pokedex.bin`. A GitHub clone has no such branch and takes it from the newest released APK instead; delete the file to take a newer one.

The pack is named after `packages/core/src/pokedex/build.ts`, so changing that file fails the copy until it is rebuilt. To rebuild and publish, from the root of a `main` checkout:

```sh
git fetch origin pokedex-data
git worktree add --detach ../wutdo-pokedex FETCH_HEAD
node ../wutdo-pokedex/build-pokedex.mts           # fetches about a thousand files from PokéAPI's repositories
node ../wutdo-pokedex/build-pokedex.mts publish   # replaces the branch
git worktree remove ../wutdo-pokedex
```

## How a game's view is worked out

- **Stats, types and abilities:** PokéAPI records what they were before later changes, and the game's generation picks the value.
- **What exists:** species and forms appear from the game that introduced them. Let's Go, Brilliant Diamond / Shining Pearl, Legends: Arceus and Legends: Z-A are limited to their own species (for Z-A, the Lumiose and Hyperspace Pokédexes, the latter from Mega Dimension). Megas, regional forms and other forms that later games dropped are listed per game (`query.ts`). Cosmetic forms, Gigantamax and Totem forms are left out, as are forms that differ only by ability in games without abilities, unless they have their own evolution (White-Striped Basculin).
- **Moves:** level-up, TM/HM (with that game's number), egg and tutor moves, per game pairing. Type, power, accuracy and PP are the game's; before Gen 4 a damaging move is physical or special by its type. An evolved Pokémon shows the egg moves of the stage that hatches. Megas and similar forms share the ordinary form's moves.
- **Evolution methods:** PokéAPI tags a method with the game that introduced or changed it. A game gets the latest standard method up to its release, plus its own. Methods from the side series and remakes apply only to their own game.

## What gets shown

What exists in the game, not only what can legitimately be obtained. When Bulbapedia confirms something can't be, it stays listed with a note (the Ice Stone in Brilliant Diamond / Shining Pearl). A method the game can't perform at all says to trade to a game that can.

## Corrections

Where PokéAPI is wrong or incomplete, [`patches.yaml`](../../packages/core/src/pokedex/patches.yaml) fixes it, per game. An entry adds, removes or replaces an evolution method, removes an ability, or puts a note on a form, such as one the game never gave out.

Each correction is checked against [Bulbapedia](https://bulbapedia.bulbagarden.net/) and records the reason, the source page and the date checked. `npm run dex-patches` turns the file into the code the app reads. Tests fail when that code is out of date, or when a patch no longer changes anything.

Issues reporting mistakes are welcome at <https://github.com/amn-96/wut-do/issues>: errors can realistically only be found case by case.

## Known limits

- **Older games' levels and items** are only as accurate as PokéAPI's version tagging. Errors are patched as they are found; the data has not been audited.
- **Species lists:** apart from the four games above, a game lists every species released up to then, including ones it doesn't contain. The same applies to their forms.
- **Methods from another game** are shown, labelled with that game, when nothing else explains an evolution.
- **Regional forms** of Alola, Galar and Hisui are shown in Sword / Shield, Scarlet / Violet and Legends: Z-A even where the game lacks the particular one, along with their evolution methods.
- **Moves in Legends: Arceus, Legends: Z-A and Let's Go** use the main games' power, accuracy and PP; PokéAPI doesn't record theirs.
- **Omitted move methods:** one-off ways of learning (form changes, Light Ball egg, Zygarde Cube) are left out.
- **Omitted games:** Colosseum, XD, Champions, the Japanese-only Red, Green and Blue, and spin-offs such as GO.
- **Legends: Z-A** evolution and form data is incomplete upstream.

## Sprites

Each Pokémon has one front sprite from the games that introduced it: Red / Blue, Crystal, Emerald, Platinum, Black / White and X / Y. Sun / Moon onwards has no complete still set, so #722 and later use PokeAPI's default sprite. Mega and regional forms show their species' sprite. They come from [PokeAPI/sprites](https://github.com/PokeAPI/sprites) at a pinned commit (`SPRITES_COMMIT`), packed with the data, including into the APK.

## Internals (`core/src/pokedex`)
Data is PokeAPI's CSVs (BSD-3) at a pinned commit (`POKEAPI_COMMIT`). `buildPokedex` is pure and turns the CSVs into a `DexPack`; the builder on the `pokedex-data` branch adds each species' sprite as a data URL and writes the pack the web app imports as an asset (so the APK holds it and the `/app` service worker precaches it). It is read into memory when the Pokédex is first opened and never stored. Movesets are lists of move ids in one pool (`learnsets`), shared by every form and game with the same list.
`query.ts` resolves a pack for one game:
- **Past values:** a `*_past` row holds up to and including its generation. Gen 1 shows the single Special stat.
- **Existence:** a species or form exists from the version group its form was introduced in (Let's Go, BDSP and Legends: Arceus are also limited by species; `FORM_GAMES` lists the forms later games dropped).
- **Evolutions:** PokeAPI tags a method with the version group that introduced or changed it. A game gets the latest default method at or before it plus its own rows (ORAS Milotic: trade and beauty); with no default yet, the latest rows. Legends, Let's Go and BDSP rows apply only to their own game, unless nothing else explains the evolution, which is then labelled with that game.
- The data says 160 friendship for every generation; 220 before Gen 8 is applied here.
- **Corrections:** where PokeAPI is wrong, `patches.yaml` adds, removes or replaces an evolution method, or removes an ability, per game, with the reason and Bulbapedia source. `npm run dex-patches` regenerates `patches.ts` (the app has no YAML parser), and `query.ts` applies it, so a stored pack needs no rebuild. The tests fail on a patch the data no longer needs, and on a `POKEAPI_COMMIT` bump until the CSV excerpt is cut again.
`core/test/pokedex-csv/` is an excerpt of the CSVs for the tests.

## Attribution

Pokédex data is from [PokéAPI](https://github.com/PokeAPI/pokeapi), Copyright (c) © 2013–2023 Paul Hallett and PokéAPI contributors, under the [BSD 3-Clause licence](../../packages/web/src/pokeapi-license.txt). The app shows the same licence under Settings > About. Sprite images are © Nintendo, Creatures Inc. and GAME FREAK Inc.

Pokémon and Pokémon character names are trademarks of Nintendo. WutDo is not affiliated with or endorsed by Nintendo, Game Freak, The Pokémon Company or PokéAPI.
