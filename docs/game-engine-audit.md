# Schoolday game engine architecture audit (2026-12-01)
Baseline 78619d8: prior web Pages, native build and signalling CI succeeded. These tests do not demonstrate mobile 3D or battery performance.

## Findings
- Retain SwiftUI / Kotlin Compose / React, SQLite, separately hosted content API. No evidence warrants a wholesale app migration.
- Browser Babylon 7 was lazy-loaded but uncapped; visibility was not explicitly handled. Native clients had preview entries only. Upgrade pinned Babylon 9.38.0 and provide WebGL baseline, opt-in WebGPU, foreground lifecycle and cap. WebGPU compiler assets may require internet; test separately.
- Previous service worker precached only initial HTML references; lazy world and WASM could be missing offline. Generate full local build asset manifest and precache. Tradeoff: larger first download/storage; test quota and fresh offline reload.
- WebSocket room code is a bearer capability, not authenticated identity. Minor restrictions are UI-only in the development service; never expose as production. Separate verified contact authorization and child safety before public networking.
- Multiplayer currently relies on a relay. P2P WebRTC DataChannel, mDNS and LoRa transport are pending. Retain WebSocket lab and avoid adding Colyseus until scale justifies it. Host authority must not control redeemable points.
- World positions are bounded, not physics/collision validated. No persistent world, host migration, gameplay state reconciliation or multiplayer coin rewards.
- Babylon Native official README still describes source-only public preview and nonstable consumption contract; input/audio/texture limitations and iOS no-JIT caveat undermine an unconditional engine selection. Godot has supported native exports and Android library embedding; iOS library integration is not established. Keep Babylon Native as a research option, not a production dependency.
- Separate native Godot project allows a no-server comparator; not yet an integrated iOS/Android feature or verified native binary.

## Test protocol
1. On same physical device, set fixed brightness, airplane mode for offline single player (or same Wi-Fi for separate network tests), no charging, comparable render resolution, and let device cool.
2. Warm up for 2 minutes, run 60 seconds at 20/30/60 FPS, record mean FPS, p95 frame interval, actual render size and backend. Repeat 3 times. For battery, run continuously for 15–30 minutes and use OS readings/profilers; percentages are coarse. Note temperature, throttling, memory and app size.
3. Compare 30 FPS default first. Acceptance targets: average >= 27 FPS, p95 <= 50 ms, stable temperature, no background rendering, and acceptable battery drain measured against the no-game baseline. These are design gates, not achieved results.
4. Test web offline after complete service-worker installation: refresh in airplane mode and open the world without prior world visit. Test Safari/Chrome physical devices. WebGPU optional; if unsupported switch to WebGL, using a new canvas.
5. Compare Godot standalone on Android/iOS, then investigate embedding, lifecycle, input and asset compatibility before selecting native renderer. Use Instruments Energy Log / Android Studio power profiler where supported. Never claim native superiority without matched measurements.

## Sources
- https://github.com/BabylonJS/BabylonNative (Project Status)
- https://github.com/BabylonJS/BabylonNative/blob/master/Documentation/WhenToUseBabylonNative.md
- https://doc.babylonjs.com/setup/support/webGPU
- https://docs.godotengine.org/en/4.7/tutorials/platform/android/android_library.html
- https://docs.godotengine.org/en/stable/about/faq.html
- https://www.npmjs.com/package/@babylonjs/core
