# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pillow", "opencv-contrib-python-headless", "torch>=2.6", "torchvision", "transformers>=4.57,<5"]
# ///

import argparse
import gc
import hashlib
from io import BytesIO
import json
from pathlib import Path
from time import perf_counter

import cv2
import numpy as np
from PIL import Image, ImageDraw

from build_assets import as_u8, fill

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parents[1] / "src/assets/hero/water-lily-pond.jpg"
CACHE = HERE / ".cache"
DEBUG = HERE / "debug"
PUBLIC = HERE.parents[1] / "public/hero/layers"
SAM = "facebook/sam2.1-hiera-large"
LAMA_URL = "https://github.com/enesmsahin/simple-lama-inpainting/releases/download/v0.1.0/big-lama.pt"
LAMA_SHA = "7ba7aa7ac37a4d41fdbbeba3a2af7ead18058552997e3a3cd1a3b2210c9e6b4c"
WORK_WIDTH, EXPORT_WIDTH, BUDGET = 1500, 2250, 2_500_000
STAGES = ("masks", "backfill", "export", "preview")
VIEWS = {"left": (-1, 0), "right": (1, 0), "up": (0, -1), "down": (0, 1)}
CROPS = [("right", 40, 250, "crop_shrub_edge.jpg"), ("down", 670, 280, "crop_lily_band.jpg"),
         *((direction, x, y, f"crop_{area}_{direction}.jpg")
           for direction in ("left", "right")
           for area, x, y in (("bridge_shrub", 75, 70), ("far_bank", 840, 170)))]
PREVIEWS = ("layers_sheet.jpg", "ownership.jpg", "backfill.jpg", "rest_diff.jpg",
             *(f"parallax_{name}.jpg" for name in VIEWS), "parallax.gif", "parallax_contact.jpg",
             "alpha_straight_runs.txt", *(name for _, _, _, name in CROPS))


def resize(image, width):
    return image.resize((width, round(image.height * width / image.width)), Image.Resampling.LANCZOS)


def sam_masks(painting, layers):
    """Returns the SAM 2 masks using a shared image embedding."""
    import torch
    from transformers import Sam2Config, Sam2Model, Sam2Processor

    device = "cuda" if torch.cuda.is_available() else "cpu"
    torch.set_num_threads(4)
    processor = Sam2Processor.from_pretrained(SAM)
    # The published checkpoint includes video weights; the image model uses their shared subset.
    config = Sam2Config.from_pretrained(SAM)
    model, loading = Sam2Model.from_pretrained(SAM, config=config, output_loading_info=True)
    if loading["missing_keys"] or loading["mismatched_keys"]:
        raise RuntimeError(f"Incomplete SAM 2 image checkpoint: {loading}")
    model = model.to(device).eval()
    print(f"SAM 2: {device}", flush=True)
    inputs = processor(images=painting, return_tensors="pt")
    sizes = inputs["original_sizes"]
    wh = np.array(painting.size)
    result = {}
    with torch.inference_mode():
        embeddings = model.get_image_embeddings(inputs.pixel_values.to(device))
        for layer in (layer for layer in layers if "prompts" in layer):
            combined = np.zeros(painting.size[::-1], dtype=bool)
            for prompt in layer["prompts"]:
                positive, negative = prompt["points"], prompt["negative"]
                points = (np.array(positive + negative) * wh).tolist()
                box = (np.array(prompt["box"]) * np.tile(wh, 2)).tolist()
                prompts = processor(original_sizes=sizes, input_points=[[points]],
                                    input_labels=[[[1] * len(positive) + [0] * len(negative)]],
                                    input_boxes=[[box]], return_tensors="pt")
                prompts.pop("original_sizes")
                output = model(image_embeddings=embeddings, **prompts.to(device))
                best = int(output.iou_scores[0, 0].argmax())
                masks = processor.post_process_masks(output.pred_masks[:, :, best:best + 1].cpu(), sizes)
                combined |= masks[0][0, 0].numpy()
            result[layer["id"]] = combined
    del model, embeddings, output, masks, inputs, prompts
    gc.collect()
    if device == "cuda":
        torch.cuda.empty_cache()
    return result


def reciprocal_z(layer, y):
    if "z" in layer:
        return 1 / layer["z"]
    p = layer["plane"]
    t = np.clip((y - p["y0"]) / (p["y1"] - p["y0"]), 0, 1)
    return (1 - t) / p["z0"] + t / p["z1"]


def draw_order(layers):
    return sorted(range(len(layers)), key=lambda i: (
        -layers[i]["z"] if "z" in layers[i] else -max(layers[i]["plane"]["z0"], layers[i]["plane"]["z1"]),
        layers[i]["id"],
    ))


def layer_indices(layers):
    return {layer["id"]: i for i, layer in enumerate(layers)}


def shore_curve(points, shape):
    h, w = shape
    x, y = np.array(points).T
    cols = (np.arange(w) + 0.5) / w
    trace = np.interp(cols, x, y)
    for i in range(len(x) - 1):
        inside = (cols > x[i]) & (cols < x[i + 1])
        span = x[i + 1] - x[i]
        t = (cols[inside] - x[i]) / span
        left, right = max(0, i - 1), min(len(x) - 1, i + 2)
        m0 = (y[i + 1] - y[left]) / (x[i + 1] - x[left])
        m1 = (y[right] - y[i]) / (x[right] - x[i])
        trace[inside] += t * (1 - t) * ((1 - t) * (span * m0 - y[i + 1] + y[i])
                                             + t * (y[i + 1] - y[i] - span * m1))
    return (trace * h).astype(np.float32)[None]


def build_masks(painting, layers, reflection_only):
    """Returns raw masks, exclusive ownership, and guided alpha weights."""
    rgb = np.asarray(painting)
    shape = rgb.shape[:2]
    masks = sam_masks(painting, layers)
    ids = layer_indices(layers)
    back, front, reflect, lilies, shrub = (ids[key] for key in (
        "L3a_bank_back", "L3b_bank_front", "L4_reflect", "L5_lilies", "L6_shrub"))
    raw = np.ones((len(layers), *shape), dtype=bool)
    for i, layer in enumerate(layers):
        if "prompts" in layer:
            raw[i] = masks[layer["id"]]

    yy, xx = np.ogrid[:shape[0], :shape[1]]
    cuts = {i: yy + 0.5 - shore_curve(layers[i]["waterline"], shape)
            for i in (back, front, reflect)}
    top = shore_curve(layers[back]["shoreTop"], shape)
    shore = (yy >= top) & (xx >= 0.26 * shape[1]) & (xx <= 0.777 * shape[1])
    back_grass = raw[back].copy()
    raw[back] = (back_grass | shore) & (cuts[back] <= 0)
    # Connect the clump to the traced base without making the prompt box an alpha edge.
    front_bottom = shape[0] - np.argmax(raw[front][::-1], axis=0)
    front_base = raw[front].any(axis=0) & (front_bottom >= yy - 24)
    raw[front] = (raw[front] | (front_base & (yy >= top) & (xx >= 0.753 * shape[1]))) & (cuts[front] <= 0)
    raw[reflect] = cuts[reflect] >= 0

    hue, s, v = cv2.split(cv2.cvtColor(rgb, cv2.COLOR_RGB2HSV))
    green = ((hue >= 40) & (hue <= 100) & (v > 0.35 * 255)) | ((v > 0.70 * 255) & (s < 0.35 * 255))
    water = raw[reflect] & ~raw[shrub] & ~raw[back] & ~raw[front] & ~fill(reflection_only, shape)
    band = np.logical_or.reduce([fill(p, shape) for p in layers[lilies]["distantBand"]])
    prompt = cv2.GaussianBlur(band.astype(np.float32), (0, 0), 6)
    r, g, b = rgb.astype(np.int16).transpose(2, 0, 1)
    pink = (r > 118) & (r - g > 12 + 24 * (1 - prompt)) & (b - g > 3)
    # The prompt gradually raises the HSV threshold in the distant band; it never clips the mask.
    foreground = np.clip((yy / shape[0] - 0.59) / 0.05, 0, 1)
    green = (green & (v > 255 * (0.65 - foreground * 0.30))) & (foreground > 0)
    kernel = np.ones((3, 3), dtype=np.uint8)
    seed = ((pink & (prompt > 0.15)) | green) & water
    opened = cv2.morphologyEx(seed.astype(np.uint8), cv2.MORPH_OPEN, kernel)
    raw[lilies] = cv2.morphologyEx(opened, cv2.MORPH_CLOSE, kernel).astype(bool) & water

    owner = np.zeros(shape, dtype=np.uint8)
    for i in draw_order(layers):
        owner[raw[i]] = i
    guide = rgb.astype(np.float32) / 255
    guided = cv2.ximgproc.createGuidedFilter(guide, 4, 0.01 ** 2)
    alpha = [np.full(shape, 255, dtype=np.uint8)]
    for i, layer in enumerate(layers):
        count = int(np.count_nonzero(owner == i))
        print(f"  {layer['id']}: {count:,} owned pixels", flush=True)
        if not count:
            raise ValueError(f"Empty ownership mask: {layer['id']}")
        if i:
            owned = (owner == i).astype(np.uint8)
            soft = guided.filter(owned.astype(np.float32))
            edge = cv2.dilate(owned, np.ones((5, 5), np.uint8)) != cv2.erode(owned, np.ones((5, 5), np.uint8))
            soft = np.where(edge, soft, owned)
            if i in cuts:
                taper = np.clip(0.5 + cuts[i] * (1 if i == reflect else -1) / 12, 0, 1)
                soft = np.minimum(soft, taper)
                # Provide real color on both sides of a traced transition into water.
                next_to_cut = (taper > 0) & (taper < 1) & (distance(~owned.astype(bool)) <= 7)
                soft[next_to_cut] = taper[next_to_cut]
            if i == back:
                support = (shore & ~back_grass) & ((xx < 0.268 * shape[1]) | (xx > 0.769 * shape[1]) | (yy < top + 12))
                taper = np.clip(np.minimum.reduce(np.broadcast_arrays(
                    (xx - 0.26 * shape[1]) / 12, (0.777 * shape[1] - xx) / 12, (yy - top) / 12)), 0, 1)
                soft[support] *= taper[support]
            alpha.append(as_u8(soft))
    return dict(raw=raw, owner=owner, alpha=np.array(alpha))


def load_lama():
    """Loads the published Big LaMa TorchScript model."""
    import torch

    device = "cuda" if torch.cuda.is_available() else "cpu"
    torch.set_num_threads(4)
    path = Path(torch.hub.get_dir()) / "checkpoints/big-lama.pt"
    path.parent.mkdir(parents=True, exist_ok=True)
    try:
        if not path.is_file():
            torch.hub.download_url_to_file(LAMA_URL, str(path), hash_prefix=LAMA_SHA)
        with path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != LAMA_SHA:
                raise ValueError(f"Invalid weight checksum: {path}")
        model = torch.jit.load(str(path), map_location=device).eval()
    except (OSError, RuntimeError, ValueError) as error:
        raise RuntimeError(f"Could not obtain or load Big LaMa weights from {LAMA_URL}") from error
    print(f"Big LaMa: {device}", flush=True)

    @torch.inference_mode()
    def inpaint(rgb, hidden):
        image = torch.from_numpy(rgb.transpose(2, 0, 1).copy()).to(device).float()[None] / 255
        mask = torch.from_numpy(hidden.copy()).to(device).long()[None, None]
        return model(image, mask)[0].permute(1, 2, 0).cpu().numpy()

    return inpaint


def distance(mask):
    return cv2.distanceTransform(mask.astype(np.uint8), cv2.DIST_L2, cv2.DIST_MASK_PRECISE)


def extend_bridge(rgb, visible, shrub, band):
    """Clones an arch-aligned strip behind the shrub and tapers its hidden end."""
    h, w = visible.shape
    scale = w / 1500
    x = np.arange(w, dtype=np.float32)
    fit_x = np.arange(round(445 * scale), round(620 * scale))
    columns = visible[:, fit_x]
    assert columns.any(axis=0).all(), "Bridge donor does not span the fit window"
    top = columns.argmax(axis=0)
    bottom = h - columns[::-1].argmax(axis=0) - 1
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY).astype(np.float32)
    contrast = abs(cv2.Sobel(cv2.GaussianBlur(gray, (0, 0), 2), -1, 0, 1))
    landmarks = [top]
    # The review marks seed the two rails and both deck edges; fit against nearby paint gradients.
    for at_410, slope in ((454, -0.29), (486, -0.26), (557, -0.23), (590, -0.26)):
        expected = at_410 * scale + slope * (fit_x - 410 * scale)
        offsets = np.arange(-9, 10)[:, None]
        rows = np.rint(expected).astype(int) + offsets
        score = contrast[rows, fit_x] * np.exp(-0.5 * (offsets / 5) ** 2)
        score *= visible[rows, fit_x]
        landmarks.append(np.where(score.max(axis=0) > 0, rows[score.argmax(axis=0), np.arange(len(fit_x))], expected))
    landmarks.append(bottom)
    # Fit local curvature once; the offset lanes retain the measured rail/deck spacing.
    center = (top + bottom) / 2
    bend = np.polyval(np.polyfit(fit_x, center, 2), x)
    curves = np.array([bend + np.polyval(np.polyfit(fit_x, row - bend[fit_x], 1), x) for row in landmarks])
    for i in range(1, len(curves)):
        curves[i] = np.maximum(curves[i], curves[i - 1] + 2)
    curves[0] -= 10
    curves[-1] += 10
    centerline = (curves[0] + curves[-1]) / 2
    arc = np.r_[0, np.cumsum(np.hypot(1, np.diff(centerline)))].astype(np.float32)
    u = np.arange(int(arc[-1]) + 1, dtype=np.float32)
    strip_x = np.interp(u, arc, x).astype(np.float32)
    lanes = np.linspace(0, len(curves) - 1, 280, dtype=np.float32)
    strip_y = np.array([np.interp(lanes, np.arange(len(curves)), curves[:, j]) for j in range(w)]).T
    strip_y = np.array([np.interp(strip_x, x, row) for row in strip_y], dtype=np.float32)
    map_x = np.broadcast_to(strip_x, strip_y.shape).copy()
    strip_alpha = cv2.remap(visible.astype(np.float32), map_x, strip_y, cv2.INTER_LINEAR)
    strip_rgb = cv2.remap(rgb, map_x, strip_y, cv2.INTER_LINEAR).astype(np.float32)

    lo, hi = (int(arc[round(col * scale)]) for col in (370, 465))
    solid = cv2.morphologyEx((strip_alpha[:, lo:hi] > 0.8).astype(np.uint8), cv2.MORPH_OPEN,
                             np.ones((1, 11), np.uint8))
    start = np.where(solid.any(axis=1), solid.argmax(axis=1) + lo, hi).astype(np.float32)
    start = cv2.GaussianBlur(start[:, None], (1, 15), 3)
    delta = start - u[None, :]
    rng = np.random.default_rng(12)
    jitter = np.interp(u, u[::20], rng.uniform(-4, 4, len(u[::20])))
    donor = start + np.abs(delta) * 0.55 + jitter
    vv = np.broadcast_to(np.arange(len(lanes), dtype=np.float32)[:, None], strip_y.shape).copy()
    clone = cv2.remap(strip_rgb, donor.astype(np.float32), vv, cv2.INTER_LINEAR)
    clone_alpha = cv2.remap(strip_alpha, donor.astype(np.float32), vv, cv2.INTER_LINEAR)
    # A second, offset donor dissolves the reflection point without moving ink across the lanes.
    blend = np.clip((np.abs(delta) - 5) / 12, 0, 1)[..., None]
    second = cv2.remap(strip_rgb, (donor + 16).astype(np.float32), vv, cv2.INTER_LINEAR)
    clone = clone * (1 - blend) + second * blend
    clone_alpha *= np.clip((band - delta) / 12, 0, 1) * np.clip((delta + 35) / 12, 0, 1)
    window = slice(round(260 * scale), round(480 * scale))
    rows = np.arange(h)
    map_v = np.array([np.interp(rows, curves[:, j], np.linspace(0, len(lanes) - 1, len(curves)),
                               left=-2, right=-2) for j in range(*window.indices(w))], dtype=np.float32).T
    map_u = np.broadcast_to(arc[window], map_v.shape).copy()
    result = rgb.copy()
    alpha = np.zeros(visible.shape, np.float32)
    alpha[:, window] = cv2.remap(clone_alpha, map_u, map_v, cv2.INTER_LINEAR) * shrub[:, window]
    result[:, window] = cv2.remap(clone, map_u, map_v, cv2.INTER_LINEAR).astype(np.uint8)
    assert np.count_nonzero(alpha > 0.5) > band * 8 and not alpha[~shrub].any()
    assert not alpha[:, (window.start, window.stop - 1)].any(), "Bridge strip hits its working window"
    return result, alpha


def tile_starts(length, tile, overlap):
    last = max(0, length - tile)
    return [*range(0, last, tile - overlap), last]


def backfill(painting, layers, masks):
    """Returns LaMa-filled RGB planes and their backfill masks."""
    inpaint = load_lama()
    rgb = np.asarray(painting)
    h, w = rgb.shape[:2]
    raw, owner = masks["raw"], masks["owner"]
    result = np.repeat(rgb[None], len(layers), axis=0)
    filled = np.zeros(raw.shape, dtype=np.uint8)
    ids = layer_indices(layers)
    bridge, back, front, reflect, lilies, shrub = (ids[key] for key in (
        "L2_bridge", "L3a_bank_back", "L3b_bank_front", "L4_reflect", "L5_lilies", "L6_shrub"))
    rank = np.argsort(draw_order(layers))
    tile, overlap = 1024, 128
    band = round(0.06 * w)
    for i, layer in enumerate(layers[:-1]):
        if i == bridge:
            result[i], alpha = extend_bridge(rgb, owner == i, owner == shrub, band)
            filled[i] = as_u8(alpha)
            print(f"  {layer['id']}: {(filled[i] > 0).sum():,} arch-extension pixels", flush=True)
            continue
        hidden = rank[owner] > rank[i]
        feather = np.ones((h, w), np.float32) if i == 0 else np.clip(
            (band - np.maximum(distance(hidden), distance(~raw[i]))) / 12, 0, 1)
        if i == reflect:
            feather[np.isin(owner, (back, front, lilies))] = 1
        if i == back:
            # Fade away from the shadow junction rather than following an extrapolated waterline.
            yy, xx = np.ogrid[:h, :w]
            junction = np.hypot(xx - 0.761 * w, yy - 0.48 * h)
            feather = np.where(owner == front, feather * np.clip((band - junction) / 12, 0, 1), feather)
        target = hidden & (feather > 0)
        if not target.any():
            continue
        # Keep nearby painting context for local fills without copying the occluder's edges.
        model_mask = hidden if i == 0 else hidden & (distance(~target) <= 64)
        print(f"  {layer['id']}: {target.sum():,} backfill pixels", flush=True)
        total = np.zeros((h, w, 3), dtype=np.float32)
        weight = np.zeros((h, w), dtype=np.float32)
        for top in tile_starts(h, tile, overlap):
            for left in tile_starts(w, tile, overlap):
                window = np.s_[top:top + tile, left:left + tile]
                if not target[window].any():
                    continue
                th, tw = target[window].shape
                pad = ((0, tile - th), (0, tile - tw))
                estimate = inpaint(np.pad(rgb[window], (*pad, (0, 0)), mode="symmetric"),
                                   np.pad(model_mask[window], pad, mode="symmetric"))[:th, :tw]
                yy, xx = np.arange(th, dtype=np.float32) + 0.5, np.arange(tw, dtype=np.float32) + 0.5
                wy = np.minimum(yy / overlap if top else np.ones_like(yy), (th - yy) / overlap if top + th < h else 1)
                wx = np.minimum(xx / overlap if left else np.ones_like(xx), (tw - xx) / overlap if left + tw < w else 1)
                blend = np.minimum(1, wy[:, None]) * np.minimum(1, wx)
                estimate *= blend[..., None]
                total[window] += estimate
                weight[window] += blend
                del estimate
        assert np.all(weight[target] > 0), "Some backfill pixels were not covered by LaMa tiles"
        estimate = total[target] / weight[target, None]
        if i == back:
            # Tint the revealed continuation toward the painted shadow at the clump junction.
            yy, xx = np.where(target)
            shade = np.exp(-0.5 * (((xx / w - 0.765) / 0.027) ** 2 + ((yy / h - 0.477) / 0.028) ** 2))
            shade *= owner[target] == front
            estimate = estimate * (1 - 0.50 * shade[:, None]) + np.array([0.13, 0.16, 0.13]) * 0.50 * shade[:, None]
        result[i, target] = as_u8(estimate)
        filled[i, target] = as_u8(feather[target])
    del inpaint
    gc.collect()
    import torch

    if torch.cuda.is_available():
        torch.cuda.empty_cache()
    return dict(rgb=result, filled=filled)


def export(source, layers, pivot, masks, fills):
    """Writes cropped straight-alpha textures and their normalized bounds."""
    painting = resize(source, EXPORT_WIDTH)
    rgb = np.asarray(painting)
    w, h = painting.size
    manifest = {"image": list(source.size), "pivotZ": pivot, "layers": []}
    textures = []
    for i in draw_order(layers):
        layer = layers[i]
        alpha = np.maximum(masks["alpha"][i], fills["filled"][i])
        alpha = cv2.resize(alpha, (w, h), interpolation=cv2.INTER_LINEAR)
        target = (fills["filled"][i] > 0).astype(np.float32)
        keep = 1 - cv2.resize(target, (w, h), interpolation=cv2.INTER_LINEAR)
        composite = np.empty((h, w, 4), dtype=np.uint8)
        composite[..., 3] = alpha
        for channel in range(3):
            fill_channel = cv2.resize(fills["rgb"][i, ..., channel] * target, (w, h), interpolation=cv2.INTER_LINEAR)
            fill_channel += rgb[..., channel] * keep
            composite[..., channel] = np.rint(fill_channel)
        x, y, cw, ch = cv2.boundingRect(alpha)
        texture = Image.fromarray(composite).crop((x, y, x + cw, y + ch))
        entry = {key: layer[key] for key in ("id", "z", "plane") if key in layer}
        entry.update(file=f"{layer['id']}.webp", bbox=[x / w, y / h, (x + cw) / w, (y + ch) / h])
        manifest["layers"].append(entry)
        textures.append(texture)

    PUBLIC.mkdir(parents=True, exist_ok=True)
    for quality in range(86, -1, -4):
        total = 0
        for entry, texture in zip(manifest["layers"], textures):
            path = PUBLIC / entry["file"]
            texture.save(path, quality=quality, method=4)
            total += path.stat().st_size
        if total + 4096 <= BUDGET:
            break
    else:
        raise RuntimeError("Layer textures exceed the budget at the lowest export quality")
    path = PUBLIC / "manifest.json"
    path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    (PUBLIC / "L3_bank.webp").unlink(missing_ok=True)
    print(f"  WebP quality {quality}; {total + path.stat().st_size:,} bytes with manifest", flush=True)


def camera(size, image_size, layers, pivot, view):
    """Returns the rest crop, common look offset, and view-scaled parallax factor."""
    w, h = size
    ratio = (w / h) / (image_size[0] / image_size[1])
    scale = np.array([min(1, ratio), min(1, 1 / ratio)], dtype=np.float32)
    offset = np.array([0.55, 0.43], dtype=np.float32) * (1 - scale)
    zoom = 1.10
    half = scale / (2 * zoom)
    center = offset + scale / 2
    margin = np.minimum(center - half, 1 - center - half)
    k = np.array([0.022, 0.015], dtype=np.float32) * scale / zoom
    maximum = max(abs(1 - pivot * reciprocal_z(layer, y)) for layer in layers for y in (0, 1))
    lmax = np.maximum(0, margin - abs(view) * k * maximum)
    look = np.clip(view * lmax * 0.45, -lmax, lmax)
    x, y = np.meshgrid((np.arange(w, dtype=np.float32) + 0.5) / w,
                       (np.arange(h, dtype=np.float32) + 0.5) / h)
    base = offset + (0.5 + (np.stack((x, y), axis=-1) - 0.5) / zoom) * scale
    return base, look, view * k


def sample(texture, uv, premultiply=False):
    """Returns bilinear texture samples with WebGL's texel-center and clamp conventions."""
    h, w = texture.shape[:2]
    x = np.clip(uv[..., 0] * w - 0.5, 0, w - 1)
    y = np.clip(uv[..., 1] * h - 0.5, 0, h - 1)
    x0, y0 = x.astype(np.int32), y.astype(np.int32)
    x1, y1 = np.minimum(x0 + 1, w - 1), np.minimum(y0 + 1, h - 1)
    fx, fy = (x - x0.astype(np.float32))[..., None], (y - y0.astype(np.float32))[..., None]
    def texels(rows, cols):
        values = texture[rows, cols].astype(np.float32)
        if texture.dtype == np.uint8:
            values /= 255
        if premultiply:
            values[..., :3] *= values[..., 3:4]
        return values

    top = texels(y0, x0) * (1 - fx) + texels(y0, x1) * fx
    bottom = texels(y1, x0) * (1 - fx) + texels(y1, x1) * fx
    return top * (1 - fy) + bottom * fy


def render(size, view, manifest, textures):
    """Composites decoded textures back to front with premultiplied over."""
    layers, pivot = manifest["layers"], manifest["pivotZ"]
    base, look, shift = camera(size, manifest["image"], layers, pivot, np.asarray(view, np.float32))
    out = np.empty((*base.shape[:2], 3), np.float32)
    for top in range(0, size[1], 64):
        rows = slice(top, top + 64)
        out[rows] = render_rows(base[rows] + look, shift, view, layers, pivot, textures)
    return out, base


def render_rows(origin, shift, view, layers, pivot, textures):
    out = np.zeros((*origin.shape[:2], 4), np.float32)
    for layer, texture in zip(layers, textures):
        if "plane" in layer:
            uv = origin
            for _ in range(2):
                p = shift * (1 - pivot * reciprocal_z(layer, uv[..., 1]))[..., None]
                uv = origin - p
        else:
            uv = origin - shift * (1 - pivot * reciprocal_z(layer, 0))
        if layer is layers[0]:
            if not np.all((uv >= 0) & (uv <= 1)):
                raise ValueError(f"View {view}: base UV is outside [0, 1]")
        bbox = np.asarray(layer["bbox"], np.float32)
        local = (uv - bbox[:2]) / (bbox[2:] - bbox[:2])
        inside = ((local >= 0) & (local <= 1)).all(axis=-1)
        color = sample(texture, local[inside], premultiply=True)
        out[inside] = color + out[inside] * (1 - color[:, 3:4])
    if not np.allclose(out[..., 3], 1, rtol=0, atol=2e-7):
        raise ValueError(f"View {view}: composite is not opaque everywhere (minimum alpha {out[..., 3].min()})")
    return out[..., :3]


def straight_runs(alpha):
    """Finds straight 50% alpha contour segments within 0.8 working pixels of a line."""
    contours, _ = cv2.findContours((alpha >= 128).astype(np.uint8), cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    h, w = alpha.shape
    for contour in contours:
        if cv2.arcLength(contour, True) <= 80:
            continue
        points = cv2.approxPolyDP(contour, 0.8, True).reshape(-1, 2)
        segments = zip(points, np.roll(points, -1, axis=0))
        for a, b in segments if len(points) != 2 else [(points[0], points[1])]:
            length = float(np.linalg.norm(b - a))
            if length > 40:
                border = (a[0] == b[0] and a[0] in (0, w - 1)) or (a[1] == b[1] and a[1] in (0, h - 1))
                yield length, tuple(map(int, a)), tuple(map(int, b)), "image edge" if border else "interior"


def preview(source, painting, layers, masks, fills):
    """Writes diagnostic overlays, extreme camera views, and an orbit GIF."""
    DEBUG.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((PUBLIC / "manifest.json").read_text(encoding="utf-8"))
    swatches = np.array([(125, 135, 160), (75, 190, 90), (244, 196, 55), (240, 116, 110),
                          (244, 156, 95), (67, 160, 245), (75, 235, 213), (190, 103, 223)])
    rgb = np.asarray(painting)
    shrub_layer = next(layer for layer in manifest["layers"] if layer["id"] == "L6_shrub")
    with Image.open(PUBLIC / shrub_layer["file"]) as image:
        shrub = np.asarray(image.convert("RGBA").getchannel("A"))
    export_height = round(EXPORT_WIDTH * rgb.shape[0] / rgb.shape[1])
    sw, sh = (round(uv * size) for uv, size in zip(shrub_layer["bbox"], (EXPORT_WIDTH, export_height)))
    shrub_index = layer_indices(layers)["L6_shrub"]
    interior = cv2.erode((masks["owner"] == shrub_index).astype(np.uint8), np.ones((7, 7), np.uint8))
    interior = cv2.resize(interior, (EXPORT_WIDTH, export_height),
                          interpolation=cv2.INTER_NEAREST)[sh:sh + shrub.shape[0], sw:sw + shrub.shape[1]]
    if not interior.any() or np.any(shrub[interior != 0] != 255):
        raise ValueError("Shrub interior is not opaque")

    test = np.zeros((100, 100), np.uint8)
    test[10:20, 11:53] = 255
    assert any(length == 41 for length, *_ in straight_runs(test))
    test[:, 52] = 0
    assert not list(straight_runs(test))
    lines = ["50% alpha contour: straight runs > 40 px at 1500w (endpoints in working coordinates)."]
    for i, layer in enumerate(layers):
        alpha = np.maximum(masks["alpha"][i], fills["filled"][i])
        runs = sorted(straight_runs(alpha), reverse=True)
        if layer["id"] in ("L2_bridge", "L6_shrub"):
            assert not any(abs(a[0] - b[0]) <= 2 and 340 <= a[0] <= 490 and 370 <= a[1] <= 720
                           for _, a, b, _ in runs), f"{layer['id']}: vertical cut at the shrub/bridge junction"
        count = sum(kind == "interior" for _, _, _, kind in runs)
        summary = f"{layer['id']}: {count} interior, {len(runs) - count} image edge"
        print(f"  {summary}", flush=True)
        lines.extend([summary, *(f"  {length:.1f}px {a} to {b}: {kind}" for length, a, b, kind in runs)])
    (DEBUG / "alpha_straight_runs.txt").write_text("\n".join(lines) + "\n", encoding="utf-8")

    def save(name, values):
        Image.fromarray(as_u8(values)).save(DEBUG / name, quality=93)

    save("ownership.jpg", (rgb * 0.5 + swatches[masks["owner"]] * 0.5) / 255)
    weight = 0.4 * fills["filled"].max(axis=0)[..., None] / 255
    save("backfill.jpg", (rgb * (1 - weight) + np.array([255, 0, 255]) * weight) / 255)

    textures = []
    sheet = Image.new("RGB", (1200, 880), "#202020")
    draw = ImageDraw.Draw(sheet)
    for i, layer in enumerate(manifest["layers"]):
        with Image.open(PUBLIC / layer["file"]) as opened:
            texture = opened.convert("RGBA")
        textures.append(np.asarray(texture))
        x, y = i % 3 * 400, i // 3 * 290
        texture.thumbnail((388, 258), Image.Resampling.LANCZOS)
        w, h = texture.size
        yy, xx = np.ogrid[:h, :w]
        checker = Image.fromarray((130 + 45 * ((xx // 12 + yy // 12) % 2)).astype(np.uint8)).convert("RGB")
        checker.paste(texture, mask=texture.getchannel("A"))
        sheet.paste(checker, (x + 6, y + 24))
        draw.text((x + 6, y + 6), layer["id"], fill="white")
    sheet.save(DEBUG / "layers_sheet.jpg", quality=93)

    size = (1440, 810)
    rest, base = render(size, (0, 0), manifest, textures)
    original = np.asarray(source)
    for top in range(0, size[1], 64):
        rows = slice(top, top + 64)
        rest[rows] -= sample(original, base[rows])
    difference = np.abs(rest, out=rest)
    save("rest_diff.jpg", difference * 4)
    print(f"  Rest RGB absolute error: mean {difference.mean() * 255:.2f}/255, "
          f"95th percentile {np.percentile(difference, 95) * 255:.2f}/255", flush=True)
    for name, view in VIEWS.items():
        frame, _ = render(size, view, manifest, textures)
        save(f"parallax_{name}.jpg", frame)
        for direction, x, y, file in CROPS:
            if direction == name:
                save(file, frame[y:y + 400, x:x + 600])
    frames = []
    for angle in np.arange(24) * (2 * np.pi / 24):
        frame, _ = render(size, (np.cos(angle), np.sin(angle)), manifest, textures)
        frames.append(resize(Image.fromarray(as_u8(frame)), 720))
    contact = Image.new("RGB", (1440, 406))
    for i, frame in enumerate(frames[::3]):
        contact.paste(resize(frame, 360), (i % 4 * 360, i // 4 * 203))
    contact.save(DEBUG / "parallax_contact.jpg", quality=93)
    for colors in (128, 96, 64, 48, 32):
        gif = BytesIO()
        indexed = [frame.quantize(colors=colors, method=Image.Quantize.FASTOCTREE) for frame in frames]
        indexed[0].save(gif, format="GIF", save_all=True, append_images=indexed[1:], duration=90, loop=0)
        if gif.tell() < 4_000_000:
            (DEBUG / "parallax.gif").write_bytes(gif.getbuffer())
            print(f"  Preview opacity and base UV checked for 29 frames; GIF: {gif.tell():,} bytes ({colors} colors)", flush=True)
            break
    else:
        raise ValueError("The 720px preview GIF exceeds 4 MB")


def main():
    parser = argparse.ArgumentParser(description="Builds and reviews the offline Hero layers.")
    parser.add_argument("--stage", choices=(*STAGES, "all"), default="all")
    parser.add_argument("--reuse", action="store_true", help="Skips stages with current cached outputs.")
    args = parser.parse_args()
    definitions = HERE / "layers.json"
    config = json.loads(definitions.read_text(encoding="utf-8"))
    layers, pivot = config["layers"], config["pivotZ"]
    plane = next(layer for layer in layers if "plane" in layer)
    for layer in layers:
        if "contactY" in layer:
            y = layer["contactY"]
            plane_z = 1 / reciprocal_z(plane, y)
            layer.setdefault("z", round(plane_z, 6))
            print(f"{layer['id']} contact y={y:.3f}: z={layer['z']:.6f}, plane z={plane_z:.6f}, "
                  f"delta z={layer['z'] - plane_z:+.6f}", flush=True)
    with Image.open(SOURCE) as original:
        source = original.convert("RGB")
    painting = resize(source, WORK_WIDTH)
    CACHE.mkdir(parents=True, exist_ok=True)
    revision = hashlib.sha256(Path(__file__).read_bytes() + definitions.read_bytes() + SOURCE.read_bytes()).hexdigest()
    stages = STAGES if args.stage == "all" else (args.stage,)
    data = {}
    for stage in stages:
        start = perf_counter()
        stamp = CACHE / f"layers-{stage}.stamp"
        cache = CACHE / f"layers-{stage}.npz"
        outputs = {
            "masks": [cache], "backfill": [cache],
            "export": [PUBLIC / "manifest.json", *(PUBLIC / f"{layer['id']}.webp" for layer in layers)],
            "preview": [DEBUG / name for name in PREVIEWS],
        }[stage]
        if args.reuse and all(path.is_file() for path in outputs) and stamp.is_file() and stamp.read_text() == revision:
            print(f"{stage}: reused", flush=True)
            continue
        print(f"{stage}: running", flush=True)
        for later in STAGES[STAGES.index(stage):]:
            (CACHE / f"layers-{later}.stamp").unlink(missing_ok=True)
        for dependency in {"masks": (), "backfill": ("masks",), "export": ("masks", "backfill"),
                           "preview": ("masks", "backfill", "export")}[stage]:
            marker = CACHE / f"layers-{dependency}.stamp"
            if not marker.is_file() or marker.read_text() != revision:
                parser.error(f"Run --stage {dependency} first (no current cache).")
            if dependency not in data and dependency != "export":
                with np.load(CACHE / f"layers-{dependency}.npz") as saved:
                    data[dependency] = dict(saved)
        if stage == "masks":
            data[stage] = build_masks(painting, layers, config["reflectionOnly"])
        elif stage == "backfill":
            data[stage] = backfill(painting, layers, data["masks"])
        elif stage == "export":
            export(source, layers, pivot, data["masks"], data["backfill"])
        else:
            preview(source, painting, layers, data["masks"], data["backfill"])
        if stage in data:
            np.savez_compressed(cache, **data[stage])
        stamp.write_text(revision, encoding="utf-8")
        print(f"{stage}: {perf_counter() - start:.1f}s", flush=True)


if __name__ == "__main__":
    main()
