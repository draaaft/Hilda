# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow", "opencv-python-headless", "torch>=2.6", "transformers>=4.57,<5"]
# ///

import argparse
import json
from pathlib import Path
from shutil import copyfile

import cv2
import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
CACHE = HERE / ".cache/depth_raw.png"
DEBUG = HERE / "debug"
PUBLIC = ROOT / "public/hero"
MODEL = "depth-anything/Depth-Anything-V2-Base-hf"
WIDTH = 1024
REFLECT_DEPTH = 0.30


def polygon_pixels(polygon, shape):
    h, w = shape
    return np.rint(np.array(polygon) * [w - 1, h - 1]).astype(np.int32)


def fill(polygon, shape):
    mask = np.zeros(shape, dtype=np.uint8)
    cv2.fillPoly(mask, [polygon_pixels(polygon, shape)], 1)
    return mask.astype(bool)


def blur(values, sigma):
    return cv2.GaussianBlur(values, (0, 0), sigma)


def as_u8(values):
    return np.rint(values.clip(0, 1) * 255).astype(np.uint8)


def mask_u8(values):
    # Quantize the soft weights to fit the texture budget without reducing spatial resolution.
    return as_u8(np.rint(values * 31) / 31)


def model_depth(painting, reuse):
    if reuse:
        with Image.open(CACHE) as cached:
            if cached.mode != "I;16" or cached.size != painting.size:
                raise ValueError(f"Unexpected depth cache format or size: {CACHE}")
            depth = np.asarray(cached)
        return depth.astype(np.float32) / 65535

    from transformers import pipeline

    estimate = pipeline("depth-estimation", model=MODEL, device="cpu")
    raw = estimate(painting)["predicted_depth"].squeeze().float().cpu().numpy()
    lo, hi = np.percentile(raw, [2, 98])
    if not np.isfinite(raw).all() or hi <= lo or raw.shape != painting.size[::-1]:
        raise ValueError("The model returned an invalid depth map.")
    normalized = ((raw - lo) / (hi - lo)).clip(0, 1)
    depth = np.rint(normalized * 65535).astype(np.uint16)
    CACHE.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(depth).save(CACHE)
    return depth.astype(np.float32) / 65535


def build_masks(rgb, regions, shrub):
    shape = rgb.shape[:2]
    water = fill(regions["water"], shape) & ~fill(shrub, shape)
    force_reflection = water & fill(regions["reflectionOnly"], shape)
    h, s, v = cv2.split(cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV))
    red = (((h <= 17) | (h > 165)) & (s > 0.25 * 255) & (v < 0.60 * 255)) | (v < 0.28 * 255)
    green = ((h >= 40) & (h <= 100) & (v > 0.35 * 255)) | ((v > 0.70 * 255) & (s < 0.35 * 255))
    kernel = np.ones((3, 3), dtype=np.uint8)

    def clean(mask):
        opened = cv2.morphologyEx((mask & water).astype(np.uint8), cv2.MORPH_OPEN, kernel)
        closed = cv2.morphologyEx(opened, cv2.MORPH_CLOSE, kernel)
        return closed.astype(bool) & water

    red = blur((clean(red) | force_reflection).astype(np.float32), 2)
    green = blur((clean(green) & ~force_reflection).astype(np.float32), 2)
    total = np.maximum(red + green, 1)
    return red / total, green / total


def build_depth(shape, regions, reflection, depth):
    h, w = shape
    y = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    strength = 0.8 if depth is not None else 1.0
    if depth is None:
        depth = np.full(shape, 0.3, dtype=np.float32)
    for region in regions:
        target = region["target"]
        if isinstance(target, dict):
            target = np.interp(y, [target["y0"], target["y1"]], [target["v0"], target["v1"]])
        weight = strength * blur(fill(region["polygon"], shape).astype(np.float32), w * 0.015)
        depth = depth + (target - depth) * weight
    depth = depth + (REFLECT_DEPTH - depth) * (0.8 * reflection)
    return as_u8(blur(depth, 6))


def draw_regions(image, regions):
    for name, polygon in regions:
        points = polygon_pixels(polygon, image.shape[:2])
        cv2.polylines(image, [points], True, (255, 243, 208), 2, cv2.LINE_AA)
        x, y = points.mean(axis=0).astype(int)
        label_width = cv2.getTextSize(name, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)[0][0]
        x = max(2, min(x - label_width // 2, image.shape[1] - label_width - 2))
        for color, thickness in [((25, 18, 14), 4), ((255, 243, 208), 1)]:
            cv2.putText(image, name, (x, y), cv2.FONT_HERSHEY_SIMPLEX, 0.5, color, thickness, cv2.LINE_AA)


def main():
    parser = argparse.ArgumentParser(description="Builds the offline Hero textures and review overlays.")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--reuse-depth", action="store_true", help="Uses the cached model depth.")
    modes.add_argument("--no-model", action="store_true", help="Uses only manual depth regions.")
    args = parser.parse_args()
    if args.reuse_depth and not CACHE.is_file():
        parser.error("No cached depth map. Run without --reuse-depth first.")

    regions = json.loads((HERE / "regions.json").read_text(encoding="utf-8"))
    shrub = next(region["polygon"] for region in regions["depth"] if region["name"] == regions["waterExclusion"])
    with Image.open(ROOT / "src/assets/hero/water-lily-pond.jpg") as source:
        source = source.convert("RGB")
    painting = source.resize((WIDTH, round(source.height * WIDTH / source.width)), Image.Resampling.LANCZOS)
    rgb = np.asarray(painting)
    red, green = build_masks(rgb, regions, shrub)
    model = None if args.no_model else model_depth(painting, args.reuse_depth)
    depth = build_depth(rgb.shape[:2], regions["depth"], red, model)
    red_u8 = mask_u8(red)
    masks = np.dstack((red_u8, np.minimum(mask_u8(green), 255 - red_u8), np.zeros_like(red_u8)))

    PUBLIC.mkdir(parents=True, exist_ok=True)
    DEBUG.mkdir(parents=True, exist_ok=True)
    Image.fromarray(depth).save(PUBLIC / "depth.png")
    Image.fromarray(masks).save(PUBLIC / "masks.png", optimize=True)
    soft = source.resize((800, round(source.height * 800 / source.width)), Image.Resampling.LANCZOS)
    Image.fromarray(blur(np.asarray(soft), 4)).save(PUBLIC / "painting-soft.webp", quality=80)

    turbo = cv2.cvtColor(cv2.applyColorMap(depth, cv2.COLORMAP_TURBO), cv2.COLOR_BGR2RGB)
    depth_overlay = cv2.addWeighted(rgb, 0.5, turbo, 0.5, 0)
    draw_regions(depth_overlay, [(region["name"], region["polygon"]) for region in regions["depth"]])
    Image.fromarray(depth_overlay).save(DEBUG / "depth_overlay.jpg", quality=92)

    mask_weights = masks.astype(np.float32) / 255
    masks_overlay = np.rint(rgb * (1 - 0.5 * mask_weights.sum(axis=2, keepdims=True)) + 0.5 * masks).astype(np.uint8)
    draw_regions(masks_overlay, [("Water", regions["water"]), ("Shrub exclusion", shrub), ("Reflection only", regions["reflectionOnly"])])
    Image.fromarray(masks_overlay).save(DEBUG / "masks_overlay.jpg", quality=92)
    for name in ("depth.png", "masks.png"):
        preview = DEBUG / f"{name}.tmp"
        copyfile(PUBLIC / name, preview)
        preview.replace(DEBUG / name)
    print(f"Wrote Hero textures to {PUBLIC} and review overlays to {DEBUG}")


if __name__ == "__main__":
    main()
