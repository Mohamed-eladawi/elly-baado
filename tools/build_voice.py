"""Joins the recorded words into web/audio/<language>.mp3 and its index.

    python tools/build_voice.py ar tools/recordings
"""
import array, json, pathlib, subprocess, sys, wave
from words import words

language, folder = sys.argv[1], pathlib.Path(sys.argv[2]).resolve()
out = pathlib.Path(sys.argv[3]).resolve() if len(sys.argv) > 3 else pathlib.Path(__file__).resolve().parent.parent / "web" / "audio"
missing = [key for key, _ in words(language) if not (folder / f"{key}.wav").exists()]
if missing:
    sys.exit(f"Still to record: {', '.join(missing)}")

index, joined, rate = {}, array.array("h"), None
for key, _ in words(language):
    with wave.open(str(folder / f"{key}.wav")) as w:
        if w.getnchannels() != 1 or w.getsampwidth() != 2 or rate not in (None, w.getframerate()):
            sys.exit(f"{key}.wav must be 16-bit mono at one rate")
        rate = w.getframerate()
        clip = array.array("h", w.readframes(w.getnframes()))
    peak = max(map(abs, clip))
    loud = [i for i in range(0, len(clip), 16) if abs(clip[i]) > max(40, peak * 0.03)]
    # A breath or a click before the word is cut: go back from the first strong sound
    # until 0.22 seconds of quiet, which is longer than the stop inside any word.
    first = next(i for i in loud if abs(clip[i]) > peak * 0.25)
    for i in reversed(loud):
        if i < first:
            if first - i > rate * 0.22:
                break
            first = i
    clip = clip[max(0, first - rate // 50): loud[-1] + rate // 16]
    fade = rate // 200
    # The average of the voiced parts, since a single sharp letter can hide a quiet word.
    steps = [sum(x * x for x in clip[i:i + rate // 50]) / (rate // 50) for i in range(0, len(clip) - rate // 50, rate // 50)]
    voiced = [x for x in steps if x > max(steps) * 0.05]
    gain = min(4200 / (sum(voiced) / len(voiced)) ** 0.5, 30000 / peak)
    for i in range(len(clip)):   # the same loudness for every word, and no clicks at the ends
        clip[i] = int(clip[i] * gain * min(1, i / fade, (len(clip) - 1 - i) / fade))
    joined.extend([0] * (rate // 4))
    index[key] = [round(len(joined) / rate, 3), round(len(clip) / rate, 3)]
    joined.extend(clip)
joined.extend([0] * (rate // 4))

out.mkdir(exist_ok=True)
source = folder / "all.wav"
with wave.open(str(source), "w") as w:
    w.setparams((1, 2, rate, 0, "NONE", ""))
    w.writeframes(joined.tobytes())
script = pathlib.Path(__file__).with_name("to_mp3.ps1")
subprocess.run(["powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-File", str(script), str(source), str(out), f"{language}.mp3", str(rate)], check=True)
(out / f"{language}.json").write_text(json.dumps(index, separators=(",", ":")))
print(f"{len(index)} words, {len(joined) / rate:.0f} seconds, {(out / f'{language}.mp3').stat().st_size // 1024} KB")
