#!/usr/bin/env python3
"""Pack an EyeGaze-Multimodal fusion trace for the NEXUS Assistant dashboard.

A synthetic trace (dump_fusion_trace.py --source synth, trace.npz) becomes the two tracked files
  hyperscan.json  per-window scalars (logits → probs, α, entropies, memberships, rule firing,
                  inter-brain correlation), fusion parameters, summary stats and event list
  hyperscan.bin   gaze heatmaps as uint8 [n][2][32][32], then EEG as int8 [n][2][8][128]

A real trace (--source real, trace_real.npz) becomes hyperscan_real.json and hyperscan_real.bin,
which git ignores: they are real results and this repository is public. Their bin holds the
model's input images, one pair per trial, as uint8 RGB [trials][2][h][w][3], then EEG as int8
[n][2][32][len]. The EEG is shown at a quarter of its rate, but the inter-brain correlation is
taken from the full recording. The dashboard plays the real trace when it is there.

Usage:
  python tools/pack_hyperscan.py                                   # the synthetic trace
  python tools/pack_hyperscan.py --trace path/to/trace_real.npz    # a real one
  python tools/pack_hyperscan.py --trace ... --out personaplex/client/public/data
"""
import argparse
import json
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_TRACE = Path("/Users/kyc/PythonProject/EyeGaze-Multimodal/7_Analysis/video/trace.npz")
EEG_CLIP = 4.0                      # z-scored EEG clipped to ±4 before int8 quantisation
EEG_SCALE = 127.0 / EEG_CLIP
EVENT_MIN_GAP = 3                   # windows; keeps next/prev from hopping one window at a time
REAL_DECIMATE = 4                   # a real window of 1024 points is shown as 256
POSITIONS = ROOT / "tools" / "eeg_positions_32.json"


def r4(x):
    """Round floats (and nested lists of floats) to 4 decimals for a compact JSON."""
    if isinstance(x, (list, tuple)):
        return [r4(v) for v in x]
    if isinstance(x, np.ndarray):
        return r4(x.tolist())
    if isinstance(x, (float, np.floating)):
        return round(float(x), 4)
    return x


def runs_of(labels):
    out, s = [], 0
    for i in range(1, len(labels) + 1):
        if i == len(labels) or labels[i] != labels[s]:
            out.append([int(labels[s]), s, i])
            s = i
    return out


def real_fields(z, images, n_channels):
    """What only a real trace has: where it comes from, its trials and its channels."""
    pos = json.loads(POSITIONS.read_text())
    channels = [str(c) for c in z["eeg_channels"]]
    if channels != pos["channels"] or len(channels) != n_channels:
        raise SystemExit(f"eeg_channels of the trace are not the channels of {POSITIONS.name}: {channels}")
    window_trial = z["window_trial"].astype(int)
    trials = int(images.shape[0])
    if window_trial.min() < 0 or window_trial.max() >= trials:
        raise SystemExit("window_trial points outside the images of the trace")
    return {
        "gaze": {"kind": "image", "w": int(images.shape[3]), "h": int(images.shape[2]), "trials": trials},
        "eeg": {"ch": n_channels, "len": int(z["eeg1"].shape[2]) // REAL_DECIMATE, "scale": r4(1.0 / EEG_SCALE),
                "rate": int(z["eeg_sampling_rate"]) // REAL_DECIMATE, "channels": channels, "positions": pos["positions"]},
        "windowTrial": window_trial.tolist(),
        "real": {
            "pair": int(z["pair"]),
            "trials": [int(t) for t in z["trial_number"]],
            "sampleIds": [int(s) for s in z["sample_id"]],
            "nValidation": int(z["n_validation"]),
            "split": str(z["split"]),
            "selection": str(z["selection_rule"]),
            "checkpoint": str(z["checkpoint"]).replace("\\", "/"),
            "checkedAgainst": str(z["checked_against"]) if "checked_against" in z.files else None,
        },
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--trace", type=Path, default=DEFAULT_TRACE)
    ap.add_argument("--out", type=Path, default=ROOT / "personaplex" / "client" / "public" / "data")
    a = ap.parse_args()

    z = np.load(a.trace, allow_pickle=True)
    real = str(z["source"]) == "real"
    name = "hyperscan_real" if real else "hyperscan"
    n = int(z["labels"].shape[0])
    labels = z["labels"].astype(int)
    pred = {k: z[f"pred_{k}"].astype(int) for k in ("img", "eeg", "fused")}
    alpha = z["alpha"].astype(float)
    h_img, h_eeg = z["entropy_img"].astype(float), z["entropy_eeg"].astype(float)

    # ---- big arrays → bin ----
    g1, g2 = z["gaze1"], z["gaze2"]                      # (n, 32, 32), values 0..1
    e1, e2 = z["eeg1"].astype(np.float32), z["eeg2"].astype(np.float32)   # synth (n, 8, 128); real (n, 32, 1024)
    eeg = np.stack([e1, e2], axis=1)
    if real:
        # what is drawn: the mean of every REAL_DECIMATE points
        eeg = eeg.reshape(*eeg.shape[:3], -1, REAL_DECIMATE).mean(axis=4)
        images = z["gaze_thumb"]                          # (trials, 2, h, w, 3) uint8, the model's input
        if images.dtype != np.uint8 or images.ndim != 5 or images.shape[1] != 2 or images.shape[4] != 3:
            raise SystemExit(f"gaze_thumb: expected uint8 (trials, 2, h, w, 3), got {images.dtype} {images.shape}")
        gaze_bytes = images.tobytes(order="C")
    else:
        gaze = np.stack([g1, g2], axis=1)                 # (n, 2, 32, 32)
        peak = gaze.reshape(n, 2, -1).max(axis=2)[:, :, None, None] + 1e-9
        gaze_bytes = np.clip(gaze / peak * 255.0, 0, 255).astype(np.uint8).tobytes(order="C")
    eeg_i8 = np.clip(np.round(eeg * EEG_SCALE), -127, 127).astype(np.int8)

    a.out.mkdir(parents=True, exist_ok=True)
    with open(a.out / f"{name}.bin", "wb") as f:
        f.write(gaze_bytes)
        f.write(eeg_i8.tobytes(order="C"))

    # ---- per-window scalars ----
    # inter-brain correlation per channel (Pearson within the window, at the full rate) — the IBS arcs in the 3D view
    ibs = np.zeros((n, e1.shape[1]))
    for i in range(n):
        for c in range(e1.shape[1]):
            x, y = e1[i, c], e2[i, c]
            sx, sy = x.std(), y.std()
            ibs[i, c] = 0.0 if sx < 1e-6 or sy < 1e-6 else float(np.corrcoef(x, y)[0, 1])
    # heat-map peak per player (normalised 0..1, x to the right, y down) — gaze ray targets
    hot = {}
    for key, arr in (("a", g1), ("b", g2)):
        idx = arr.reshape(n, -1).argmax(axis=1)
        hot[key] = [[float((k % 32) / 31.0), float((k // 32) / 31.0)] for k in idx]

    # ---- events: phase changes + windows where fusion fixed a wrong single-modality call ----
    runs = runs_of(labels)
    recovered = ((pred["img"] != labels) | (pred["eeg"] != labels)) & (pred["fused"] == labels)
    events = []
    for cls, s, e in runs[1:]:
        events.append({"w": s, "kind": "phase", "to": cls})
    last = -EVENT_MIN_GAP
    for w in np.flatnonzero(recovered):
        w = int(w)
        if any(ev["w"] == w for ev in events):
            continue
        if w - last < EVENT_MIN_GAP:
            continue
        events.append({"w": w, "kind": "recovered"})
        last = w
    events.sort(key=lambda ev: ev["w"])

    dh = h_eeg - h_img          # ΔH as the dashboard shows it: EEG minus gaze, positive → trust gaze
    corr = float(np.corrcoef(dh, alpha)[0, 1])
    doc = {
        "n": n,
        "classes": [str(c) for c in z["class_names"]],
        "source": str(z["source"]),
        "mode": str(z["mode"]),
        "gaze": {"w": 32, "h": 32},
        "eeg": {"ch": int(e1.shape[1]), "len": int(eeg.shape[3]), "scale": r4(1.0 / EEG_SCALE)},
        "params": {
            "temp_img": r4(float(z["temp_img"])), "temp_eeg": r4(float(z["temp_eeg"])),
            "max_entropy": r4(float(z["max_entropy"])),
            "c_unr_img": r4(float(z["c_unreliable_img"])), "c_unr_eeg": r4(float(z["c_unreliable_eeg"])),
            "s_rel_img": r4(float(z["sigma_reliable_img"])), "s_rel_eeg": r4(float(z["sigma_reliable_eeg"])),
            "s_unr_img": r4(float(z["sigma_unreliable_img"])), "s_unr_eeg": r4(float(z["sigma_unreliable_eeg"])),
            "consequents": r4(z["consequents"]),
        },
        "labels": labels.tolist(),
        "pred": {k: v.tolist() for k, v in pred.items()},
        "prob": {k: r4(z[f"prob_{k}"]) for k in ("img", "eeg", "fused")},
        "alpha": r4(alpha),
        "H": {"img": r4(h_img), "eeg": r4(h_eeg)},
        "mu": {k: r4(z[f"mu_{k}"]) for k in ("img_rel", "img_unrel", "eeg_rel", "eeg_unrel")},
        "firing": r4(z["firing_strengths"]),
        "ibs": r4(ibs),
        "hot": hot,
        "runs": runs,
        "events": events,
        "summary": {
            "acc": {k: r4(float((v == labels).mean())) for k, v in pred.items()},
            "recovered": int(recovered.sum()),
            "alpha_std": r4(float(alpha.std())), "alpha_min": r4(float(alpha.min())), "alpha_max": r4(float(alpha.max())),
            "corr_dh_alpha": r4(corr),
        },
    }
    if real:
        doc.update(real_fields(z, images, e1.shape[1]))
    with open(a.out / f"{name}.json", "w") as f:
        json.dump(doc, f, separators=(",", ":"))

    print(f"windows {n} · events {len(events)} ({sum(e['kind']=='recovered' for e in events)} recovered, "
          f"{sum(e['kind']=='phase' for e in events)} phase changes) · recovered total {int(recovered.sum())}")
    print(f"acc gaze {doc['summary']['acc']['img']} · eeg {doc['summary']['acc']['eeg']} · fused {doc['summary']['acc']['fused']} · corr(ΔH, α) {corr:.3f}")
    for file in (f"{name}.bin", f"{name}.json"):
        print(f"{file}: {(a.out / file).stat().st_size / 1024:.0f} KB")


if __name__ == "__main__":
    main()
