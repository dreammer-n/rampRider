# Blender (background) helper for the M6 recordings: builds an MP4 (H.264 + AAC) per recording from the WAV and the
# timestamped page frames written by scripts/audio_record.mjs (<name>_frames/frames.json). Each frame is placed at its
# own audio time, so picture and sound stay in sync even when the headless page renders unevenly.
# usage: blender -b --factory-startup --python scripts/audio_mux.py -- <recordings dir>
import bpy, sys, os, json

FPS = 30
rec = sys.argv[sys.argv.index('--') + 1:][0]
items = json.load(open(os.path.join(rec, 'recordings.json')))
for it in items:
    name = it['name']
    fdir, wav, out = os.path.join(rec, name + '_frames'), os.path.join(rec, name + '.wav'), os.path.join(rec, name + '.mp4')
    meta = json.load(open(os.path.join(fdir, 'frames.json')))
    frames = [(fn, max(0.0, t)) for fn, t in meta['frames']]
    if not frames:
        continue
    sc = bpy.data.scenes.new(name)
    sc.render.fps = FPS
    sc.view_settings.view_transform = 'Standard'   # pass the page colours through untouched (the default AgX washes them out)
    sc.view_settings.look = 'None'
    se = sc.sequence_editor_create()
    strips = se.strips if hasattr(se, 'strips') else se.sequences
    snd = strips.new_sound('a', wav, channel=1, frame_start=1)
    end = 1 + snd.frame_duration
    starts = [1 + round(t * FPS) for _, t in frames]
    placed = 0
    for i, (fn, _) in enumerate(frames):
        f0 = starts[i] if i else 1                      # the first frame also covers the start
        f1 = starts[i + 1] if i + 1 < len(frames) else end
        if f1 <= f0 or f0 >= end:
            continue
        im = strips.new_image(f'f{i}', os.path.join(fdir, fn), channel=2 + (placed % 2), frame_start=f0)
        im.frame_final_duration = min(f1, end) - f0
        placed += 1
    sc.frame_start, sc.frame_end = 1, end - 1
    first = bpy.data.images.load(os.path.join(fdir, frames[0][0]))
    sc.render.resolution_x, sc.render.resolution_y = first.size[0] // 2 * 2, first.size[1] // 2 * 2
    sc.render.resolution_percentage = 100
    r = sc.render
    if hasattr(r.image_settings, 'media_type'):
        r.image_settings.media_type = 'VIDEO'
    r.image_settings.file_format = 'FFMPEG'
    r.ffmpeg.format = 'MPEG4'; r.ffmpeg.codec = 'H264'; r.ffmpeg.constant_rate_factor = 'MEDIUM'
    r.ffmpeg.audio_codec = 'AAC'; r.ffmpeg.audio_bitrate = 192; r.ffmpeg.audio_channels = 'STEREO'; r.ffmpeg.audio_mixrate = 48000
    r.filepath = out
    bpy.ops.render.render(animation=True, scene=sc.name)
    print('MUX', name, 'frames placed', placed, 'of', len(frames), 'length', round((end - 1) / FPS, 1), 's', os.path.getsize(out), 'bytes')
