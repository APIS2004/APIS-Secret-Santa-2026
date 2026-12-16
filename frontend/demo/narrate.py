"""Add the spoken voice-over to the demo video (run by the Demo video workflow, on Linux).

Reads demo-results/narration.json (each caption's text and the second it appeared), speaks every line
with Piper (free, offline text to speech), and mixes the clips under the silent MP4 at those times.
A clip longer than the gap before the next line is sped up a little (at most 1.3x) so lines never overlap.

    python demo/narrate.py demo-results/APIS-Secret-Santa-2026-demo.mp4 demo-results/narration.json \
        --voice hi_IN-priyamvada-medium --script demo/narration-hinglish.json --voices voices \
        --out demo-results/APIS-Secret-Santa-2026-demo-narrated.mp4

--script maps each English caption to the words actually spoken (here Hinglish, in Devanagari for the
Hindi voice). A caption missing from it stops the run, so a changed demo never ships a half-English voice.
"""

import argparse
import json
import subprocess
import sys
import wave
from pathlib import Path


def piper_module() -> str:
    """The Piper command-line module: 'piper' in current releases; try the other spelling too."""
    for mod in ("piper", "piper_tts"):
        if subprocess.run([sys.executable, "-m", mod, "--help"], capture_output=True).returncode == 0:
            return mod
    raise SystemExit("Piper is not installed (pip install piper-tts).")


def seconds(wav: Path) -> float:
    with wave.open(str(wav)) as w:
        return w.getnframes() / w.getframerate()


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("narration")
    ap.add_argument("--voice", default="en_GB-alba-medium")
    ap.add_argument("--voices", default="voices", help="Folder with the downloaded voice")
    ap.add_argument("--script", help="JSON mapping each English caption to the words to speak")
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    lines = json.loads(Path(args.narration).read_text(encoding="utf-8"))
    if args.script:
        spoken = json.loads(Path(args.script).read_text(encoding="utf-8"))
        missing = [line["text"] for line in lines if line["text"] not in spoken]
        if missing:
            raise SystemExit("No spoken line for these captions; add them to the script:\n" + "\n".join(missing))
        for line in lines:
            line["text"] = spoken[line["text"]]
    clips = Path(args.out).parent / "voice"
    clips.mkdir(parents=True, exist_ok=True)
    mod = piper_module()

    tracks = []
    for i, line in enumerate(lines):
        wav = clips / f"{i:03d}.wav"
        subprocess.run([sys.executable, "-m", mod, "-m", args.voice, "--data-dir", args.voices, "-f", str(wav), "--", line["text"]],
                       check=True, capture_output=True)
        length = seconds(wav)
        gap = (lines[i + 1]["t"] - line["t"] - 0.25) if i + 1 < len(lines) else length
        tempo = min(max(length / gap, 1.0), 1.3) if gap > 0 else 1.3
        tracks.append((wav, line["t"], tempo, length))
        print(f"{line['t']:7.1f}s  {length:4.1f}s  x{tempo:.2f}  {line['text'][:70]}")

    inputs = ["-i", args.video]
    parts = []
    for n, (wav, start, tempo, _) in enumerate(tracks, start=1):
        inputs += ["-i", str(wav)]
        delay = int(start * 1000)
        parts.append(f"[{n}:a]atempo={tempo:.3f},aresample=48000,adelay=delays={delay}:all=1[a{n}]")
    mix = "".join(f"[a{n}]" for n in range(1, len(tracks) + 1))
    graph = ";".join(parts) + f";{mix}amix=inputs={len(tracks)}:normalize=0:dropout_transition=0,apad[voice]"
    cmd = ["ffmpeg", "-y", *inputs, "-filter_complex", graph, "-map", "0:v", "-map", "[voice]",
           "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-shortest", "-movflags", "+faststart", args.out]
    subprocess.run(cmd, check=True)
    squeezed = sum(1 for t in tracks if t[2] > 1.0)
    print(f"{len(tracks)} lines spoken, {squeezed} sped up slightly. Wrote {args.out}")


if __name__ == "__main__":
    main()
