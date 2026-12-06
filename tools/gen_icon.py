"""Generate app-icon variations with the local ComfyUI (MOSS-Image concept workflow, Apache-2.0).

    <meal-planner venv python> tools/gen_icon.py <count> <out-dir>
"""
import io, json, random, sys, time, urllib.parse, urllib.request
from pathlib import Path
from PIL import Image

COMFY = "http://127.0.0.1:8188"
WORKFLOW = Path(r"C:\Users\Jimmy\ai-pipeline\comfy_workflows\concept.json")
PROMPT = ("flat vector app icon, minimal graphic design, top-down view of a round cream white dinner plate "
          "centered on a solid dark forest green square background (#1f3a2e), a fork standing upright to the left "
          "of the plate and a knife upright to the right, both cream white flat silhouettes, in the middle of the "
          "plate a single bright green four-leaf clover with four heart-shaped leaves and a short curved stem, "
          "bold simple shapes, clean edges, flat colors, no shading, symmetrical, centered composition, "
          "modern iOS app icon style")
NEGATIVE = ("text, letters, words, watermark, logo text, people, hands, food, photo, realistic, 3d render, gradient, "
            "shadow, texture, crosshair, lines through the middle, cluttered background, border, frame, mockup, "
            "rounded phone screen, multiple icons, grid, three-leaf clover, shamrock")

def fill(node, values):
    if isinstance(node, dict): return {k: fill(v, values) for k, v in node.items()}
    if isinstance(node, list): return [fill(v, values) for v in node]
    if isinstance(node, str):
        for key, val in values.items():
            if node == "{{" + key + "}}": return val
            node = node.replace("{{" + key + "}}", str(val))
    return node

def call(path, data=None):
    req = urllib.request.Request(COMFY + path, data=json.dumps(data).encode() if data else None,
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r: return r.read()

def main():
    n, out = int(sys.argv[1]), Path(sys.argv[2]); out.mkdir(parents=True, exist_ok=True)
    for i in range(n):
        seed = random.randint(1, 2**31)
        wf = fill(json.loads(WORKFLOW.read_text(encoding="utf-8")),
                  {"PROMPT": PROMPT, "NEGATIVE_PROMPT": NEGATIVE, "SEED": seed, "FILENAME_PREFIX": "menuapp_icon"})
        pid = json.loads(call("/prompt", {"prompt": wf}))["prompt_id"]
        t = time.time()
        while True:
            time.sleep(2)
            h = json.loads(call(f"/history/{pid}")).get(pid)
            if h and h.get("outputs"): break
            if time.time() - t > 600: raise RuntimeError("timeout")
        img = next(x for o in h["outputs"].values() for x in o.get("images", []))
        raw = call("/view?" + urllib.parse.urlencode({"filename": img["filename"], "subfolder": img["subfolder"], "type": img["type"]}))
        Image.open(io.BytesIO(raw)).convert("RGB").save(out / f"v{i+1}_{seed}.png")
        print(f"v{i+1} seed {seed} {time.time()-t:.0f}s", flush=True)

if __name__ == "__main__":
    main()
