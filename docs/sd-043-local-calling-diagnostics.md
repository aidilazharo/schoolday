# SD-043: local browser calling diagnostics

The existing adult calling development lab offers **Run local diagnostics**.
It is optional and does not enable the lab, start a call, request camera or
microphone access, or change a media or signalling setting. It makes no
network request or upload and saves no diagnostic report.

- **WebRTC** prepares one data-channel offer on a temporary peer with no ICE
  servers. It never installs a local description, connects, or exposes the
  description. This is a local offer-preparation time, not call quality or
  network performance. [WebRTC specification](https://www.w3.org/TR/webrtc/)
- **WebCodecs** encodes and decodes one generated 64×64 VP8 frame in memory
  where the interfaces and configuration are supported. No content is
  loaded or retained. [WebCodecs specification](https://www.w3.org/TR/webcodecs/)
- **WebTransport** is shown as interface presence only and is not opened or
  required. **Media Capabilities** reports browser estimates for the fixed
  synthetic configuration. Smoothness and power-efficiency hints are not
  proof of hardware acceleration. [Media Capabilities specification](https://www.w3.org/TR/media-capabilities/)

A shared deadline bounds the tests. Canceling, leaving the panel, or starting
a call closes owned resources. Missing or failed features keep existing call
and chat fallbacks unchanged. Timings are coarse and in memory only.

From `apps/app`, run the web unit suite and
`node scripts/check-browser-calling.mjs` with local Chromium. Set `CHROME`
to use an existing Chromium binary. Tests use generated data and do not
measure a real connection, microphone, camera, battery, device hardware, or
browser matrix. Real service and compatibility acceptance remain separate;
SD-036, SD-038 and SD-039 are not waived.
