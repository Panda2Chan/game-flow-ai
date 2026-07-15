#!/bin/sh
set -eu

if [ "$(id -u)" -eq 0 ]; then
  echo "media smoke must run as a non-root user" >&2
  exit 1
fi

assert_package_version() {
  package="$1"
  expected="$2"
  actual="$(dpkg-query -W -f='${Version}' "${package}")"
  if [ "${actual}" != "${expected}" ]; then
    echo "${package} version mismatch: expected ${expected}, got ${actual}" >&2
    exit 1
  fi
}

assert_package_version ffmpeg "${GAMEFLOW_FFMPEG_DEB_VERSION}"
assert_package_version fontconfig "${GAMEFLOW_FONTCONFIG_DEB_VERSION}"
assert_package_version libass9 "${GAMEFLOW_LIBASS_DEB_VERSION}"
assert_package_version fonts-noto-cjk "${GAMEFLOW_NOTO_CJK_DEB_VERSION}"

ffmpeg -hide_banner -version | grep -F "ffmpeg version ${GAMEFLOW_FFMPEG_VERSION}" >/dev/null
ffprobe -hide_banner -version | grep -F "ffprobe version ${GAMEFLOW_FFMPEG_VERSION}" >/dev/null
ffmpeg -hide_banner -filters 2>/dev/null | grep -Eq '(^|[[:space:]])ass[[:space:]]'
fc-match 'Noto Sans CJK SC' | grep -F 'NotoSansCJK' >/dev/null

workdir="$(mktemp -d "${TMPDIR}/media-smoke.XXXXXX")"
trap 'rm -rf "${workdir}"' EXIT HUP INT TERM

cat >"${workdir}/subtitle.ass" <<'EOF'
[Script Info]
ScriptType: v4.00+
PlayResX: 640
PlayResY: 360

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Noto Sans CJK SC,64,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,3,0,5,24,24,24,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:01.00,Default,,0,0,0,,游戏高光容器测试
EOF

ffmpeg -v error \
  -f lavfi -i 'color=c=black:s=640x360:r=25' \
  -f lavfi -i 'sine=frequency=880:sample_rate=48000' \
  -t 1 -c:v libx264 -pix_fmt yuv420p -c:a aac -shortest \
  "${workdir}/source.mp4"

ffmpeg -v error -i "${workdir}/source.mp4" \
  -vf "ass='${workdir}/subtitle.ass':fontsdir=/usr/share/fonts/opentype/noto" \
  -c:v libx264 -pix_fmt yuv420p -c:a copy -movflags +faststart \
  "${workdir}/subtitled.mp4"

video_metadata="$(ffprobe -v error -select_streams v:0 \
  -show_entries stream=codec_name,width,height,pix_fmt \
  -of csv=p=0 "${workdir}/subtitled.mp4")"
audio_codec="$(ffprobe -v error -select_streams a:0 \
  -show_entries stream=codec_name -of default=nw=1:nk=1 \
  "${workdir}/subtitled.mp4")"

if [ "${video_metadata}" != 'h264,640,360,yuv420p' ]; then
  echo "unexpected video metadata: ${video_metadata}" >&2
  exit 1
fi
if [ "${audio_codec}" != 'aac' ]; then
  echo "unexpected audio codec: ${audio_codec}" >&2
  exit 1
fi

ffmpeg -v error -ss 0.5 -i "${workdir}/subtitled.mp4" \
  -vf "signalstats,metadata=print:file='${workdir}/metrics.txt'" \
  -frames:v 1 -f null -
ymax="$(sed -n 's/^lavfi.signalstats.YMAX=//p' "${workdir}/metrics.txt" | head -n 1)"
if [ -z "${ymax}" ] || [ "${ymax}" -lt 200 ]; then
  echo "ASS text was not rendered into the video frame" >&2
  exit 1
fi

echo "media smoke passed: ffmpeg=${GAMEFLOW_FFMPEG_VERSION} video=${video_metadata} audio=${audio_codec} ymax=${ymax}"

