# Media Fixtures

These intentionally small fixtures exercise media ingestion and preprocessing.
They were generated with FFmpeg 8.1 using only `lavfi` test sources.

- `landscape.mp4`: 160x90 H.264 video with AAC tone, 1.2 seconds.
- `portrait.mp4`: 90x160 H.264 video with AAC tone, 1 second.
- `no-audio.mp4`: 160x90 H.264 video without an audio stream.
- `silent.mp4`: 160x90 H.264 video with a silent AAC stream.
- `audio-only.mp4`: AAC audio without a video stream.
- `black.mp4`: 1080x1920 all-black H.264 video with an AAC tone.
- `very-short.mp4`: two-frame H.264 boundary sample.
- `vfr.mp4`: variable-frame-rate H.264 sample.
- `scene-cuts.mp4`: red, blue, and green hard cuts for scene detection.
- `safe.ass`: bottom-aligned two-line subtitle inside the 9:16 safe area.
- `damaged.mp4`: invalid ISO BMFF container.
- `truncated.mp4`: valid ISO BMFF header without playable media data.
- `voice.wav`: 16kHz mono PCM synthetic voice stand-in.

`manifest.json` is the source of truth for committed byte sizes and SHA-256
checksums. Regenerating a fixture requires intentionally updating that file.
