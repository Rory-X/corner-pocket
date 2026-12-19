# Corner Pocket · Runtime credits

The cue, furniture, hall, table, pocket collars, balls, guides, hats, eyewear,
watch and simplified fallback characters are built in src/render/. Labels,
ball markings, club print, contact masks and cloth weave are constructed at
runtime. No concept art or assets from other games are used.

## Character art · MakeHuman Community

player.glb, mark.glb, host.glb, regular.glb and visitor.glb use modified
MakeHuman graphical data released under
CC0 1.0 Universal. Thanks to the MakeHuman Community; base mesh credits:
Data Collection AB, Joel Palmius and Jonas Hauquier. No MPFB program code
is bundled. The pinned inputs and hashes are in tools/characters/sources.json.

* MPFB2 graphics: hm08 mesh, macrodetail, age, face, neck and expression-unit targets, game_engine rig and
  weights. Revision 232321450cb8f1090efb30dd70465c6749dc94d6 (license section C).
  https://github.com/makehumancommunity/mpfb2/blob/232321450cb8f1090efb30dd70465c6749dc94d6/LICENSE.md
* MakeHuman System Assets CC0 pack: young_caucasian_male2 and
  middleage_caucasian_male skin maps, male_casualsuit06 and male_casualsuit01,
  shoes01 and shoes04, short04 and short01 hair, low-poly eyes (brown),
  high-poly eyes (brown, grey), teeth_base, garment normal and occlusion maps,
  eyebrow002 and eyelashes01, including their fitting data and maps.
  Additional background graphics: middleage_african_male, young_african_female,
  middleage_caucasian_female, male_casualsuit03, female_casualsuit01, shoes03,
  short03, bob02 and ponytail01. Secondary mesh density reduced offline with
  Three.js’s bundled meshoptimizer simplifier (not distributed with the game).
  https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip
* https://static.makehumancommunity.org/mpfb/faq/license.html
* https://creativecommons.org/publicdomain/zero/1.0/

Modifications: custom shape blends, beard grooming, new facial controls, skin
relief and roughness, contact shading, garment fitting, removal of hidden surfaces,
recoloring, resized/compressed maps, normalized and packed skinning, joint
calibration and GLB export. The game adds accessories, club insignia, bridge
gloves, cue-camera hand meshes and procedural movement at runtime.

## Jukebox · Incompetech

All three recordings are by Kevin MacLeod (incompetech.com) and are licensed
under Creative Commons Attribution 4.0 International (CC BY 4.0):
https://creativecommons.org/licenses/by/4.0/

* “George Street Shuffle” — Kevin MacLeod, ISRC USUAN1300035, shuffle.mp3
  https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1300035
* “C-Funk” — Kevin MacLeod, ISRC USUAN1100001, c-funk.mp3
  https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100001
* “Hep Cats” — Kevin MacLeod, ISRC USUAN1500022, hep-cats.mp3
  https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1500022

The versions in src/music/ have trimmed trailing silence, adjusted loudness
and been transcoded to 32 kHz stereo MP3 at 96 kb/s. The music is mixed at
runtime with the game sounds. Source attribution and license links are also
in the in-game help under 音乐、录音与署名.

## Pool sounds · Freesound

The 12 WAVs in src/sounds/ are excerpts from the following recordings. Edits:
trimmed individual contacts, converted the HQ previews to mono 44.1 kHz PCM16,
filtered low frequencies, removed DC, faded edges and normalized the peaks.
Playback varies gain, pitch and stereo position. The felt loop is a separate recorded excerpt (below).

* pocket.wav — adapted from “Pool Ball in pocket.wav” by jtroan, Freesound.
  https://freesound.org/people/jtroan/sounds/241373/
  Creative Commons Attribution 3.0 Unported (CC BY 3.0).
  https://creativecommons.org/licenses/by/3.0/
  The edited pocket sound is distributed under that same license.

The following four sources are CC0 1.0 Universal:
https://creativecommons.org/publicdomain/zero/1.0/

* click-soft[2], click-mid[2], click-hard[2] — “Pool balls.wav” by bsumusictech.
  https://freesound.org/people/bsumusictech/sounds/62331/
* cue-low, cue-mid, cue-high — “S02-22 Billiards cue stick hits ball.wav” by craigsmith.
  https://freesound.org/people/craigsmith/sounds/675330/
* rail — “pool-ball-bounce-off-rail.wav” by mccarthy@bedmas.com.
  https://freesound.org/people/mccarthy@bedmas.com/sounds/42364/
* rack — “Pool_Table_Break.WAV” by AmberdeMeillon.
  https://freesound.org/people/AmberdeMeillon/sounds/443052/

## Environment and rolling · Freesound

The eight files in src/foley/ are mono edits from the listed HQ previews. The
short WAVs use 24 kHz PCM16. Changes: selected intervals, filtered, removed DC,
faded edges or crossfaded loops, normalized and converted. Runtime gain, pitch
and stereo placement vary. Source recordings are not bundled in full.

* felt.wav — “ae.Billiard Ball Rolling.aif” by Bunyi, Freesound.
  https://freesound.org/people/Bunyi/sounds/45804/
  Creative Commons Attribution 4.0 International (CC BY 4.0).
  https://creativecommons.org/licenses/by/4.0/
  Only the rolling between hits (0.243–0.626 s) is used; 77 ms equal-power
  crossfade. Filtered, remixed to mono, resampled and speed-adjusted in play.

The following additional recordings are CC0 1.0 Universal:
https://creativecommons.org/publicdomain/zero/1.0/

* murmur.mp3 — “Bar crowd ambience” by wjb_88, Freesound.
  https://freesound.org/people/wjb_88/sounds/828867/
  Edited to a 27.94 s loop, band-limited, crossfaded and MP3-encoded at 48 kb/s.
* step1–4.wav — “Footsteps_Wood_Indoor_ Soft” by Svyato, Freesound.
  https://freesound.org/people/Svyato/sounds/404799/
  Four 360 ms excerpts of indoor footsteps on wood.
* glass1–2.wav — “Glass Clink” by Nightflame, Freesound.
  https://freesound.org/people/Nightflame/sounds/397597/
  Two 500 ms excerpts of a glass being set down.

## Mark · English dialogue with Chinese subtitles

The 16 original lines in src/voice/ are synthetic. Made offline with Piper 1.4.2
and the Norman voice published by Bryce Beattie (author's model release: CC0).
The voice is not taken from another game. No model, synthesizer code or service is
part of the application; playback uses the same Web Audio graph as the game.
Trimmed, filtered, compressed and loudness-normalized; mono 24 kHz 64 kb/s MP3.

* https://brycebeattie.com/files/tts/
* https://sfo3.digitaloceanspaces.com/bkmdls/norman.onnx
  SHA256 b9739443232a80a59c7d18810dd856899bf16a7964725f5ab81ea49b1351cb71
* https://sfo3.digitaloceanspaces.com/bkmdls/norman.onnx.json
  SHA256 cbb2cac181ae3a1fd09f7a8835b57c545f79df06a3db6212bd643202085afe5c

## Three surface textures (diffuse, JPG, 1K)

Source: Poly Haven. Assets under CC0 1.0 Universal.
https://polyhaven.com/license
https://creativecommons.org/publicdomain/zero/1.0/

* Brick Wall 02 — Dimitrios Savva, https://polyhaven.com/a/brick_wall_02
  brick_wall_02_diff_1k.jpg · 1,032,279 B
  SHA256 e80aad85ff49b70af5e554d28adf1009adca409fe5d89c2647595254f972df9c
* Wood Floor Worn — Dimitrios Savva, https://polyhaven.com/a/wood_floor_worn
  wood_floor_worn_diff_1k.jpg · 629,271 B
  SHA256 db386853009b92b9edd7255b35c9f7b0d4b7de16837a7a9da8422148754bc758
* Walnut Veneer 02 — Jenelle van Heerden, https://polyhaven.com/a/walnut_veneer_02
  walnut_veneer_02_diff_1k.jpg · 592,833 B
  SHA256 0e066c9876dc2517f2571f3d177e892b5631020d27b16cfd385a80a69493fdea

## Code and typography

* Three.js 0.187.0 including GLTFLoader, RoundedBoxGeometry and BufferGeometryUtils
  addons. https://threejs.org/ — MIT; see three.txt.
* OpenBilliards, upstream revision d91013e479272f65533b508a4c851b549659a3b1.
  https://github.com/facebookexperimental/openbilliards/tree/d91013e479272f65533b508a4c851b549659a3b1/web/dist/pool-wasm
  Only the pinned physics module and bindings (vendor/openbilliards/) are used.
  Unmodified upstream WASM; JS bundled by Vite. Copyright Meta Platforms, Inc.
  and affiliates; MIT, Apache-2.0 derivatives including pooltool, Rust notices.
  See OPENBILLIARDS-* for the upstream licenses, notices and third party inventory.
* Yellowtail Latin 400 via Fontsource 5.3.1 — Apache-2.0; see yellowtail.txt.
* Barlow Condensed Latin 600 via Fontsource 5.3.1 — SIL OFL 1.1; see barlow-condensed.txt.

The offline HTML includes this directory in the template element with id 'licences'.
