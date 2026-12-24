# V2 runtime art / A07-V + A03

Original B industrial-toy vector assets supplied in `toy-kart-v01/svg/`. This is the 2D renderer asset set, not a claim of M1 battle or final M3 art. The private A07-V delivery additionally contains PNG fallbacks, review sheets and source generation script. The in-repo manifest records the 47 SVG files and SHA256 hashes (no separate duplicate PNG binaries).

- 256x256 full vehicle frame, common pivot (128,128), nose -Y. Core heading starts +X: renderer rotates `heading + PI/2`. Keep transparent bounds untrimmed.
- Wheel 64x80 center (32,40), mounts (54,80),(202,80),(54,166),(202,166), body and steering/driver/power/bumper layer together. See manifest and `src/render/visuals.ts`.
- A02 passes its `Catalog` as optional third argument to `createArenaRenderer(canvas, actorConfigs, catalog)`. Map each equipped ID through the part's `visualKey`, independent of stats or team color. Variants: chassis balanced/agile/sturdy, tires road/slick/grip, bumper rounded/compact/wide, power standard/speed/endurance. Bare names or slot-prefixed keys (e.g. chassis_agile, wheel_road, bumper_wide, power_speed) supported. A02 aliases: chassis-light→agile; tires-balanced/swift/grippy→road/slick/grip; bumper-balanced/cushion/spring→rounded/wide/compact; power-balanced/sprint/endurance→standard/speed/endurance. Use driverVisualKey driver-hammy/driver-rusty (or plain hammy/rusty) or matching IDs. Actor color orange maps to amber art; identity is not coupled to color.
- A06 can obtain a portrait/UI/garage SVG URL from `assetUrl(key)` in `src/render/assets.ts`; e.g. `portraitAssetKey(visual)`, ui/boost, ui/shield, garage/parts_rack. Keep accessible HUD text in HTML.
- Asset loading is cached; fallback is marked on canvas and in the arena if any decode fails. Use real rule snapshots, never infer a collision or successful boost from command acceptance. M0 transport preview stays stationary and silent.

See `toy-kart-v01/ORIGIN_AND_RIGHTS.md` for asset provenance.
