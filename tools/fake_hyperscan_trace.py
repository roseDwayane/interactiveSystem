#!/usr/bin/env python3
"""An invented trace in the layout that dump_fusion_trace.py --source real writes.

Every number is made up here: 12 windows in 3 trials (one of each state), 32 channels named as the
real recordings are, 1024 points per window, and input images of 16 x 9 pixels. The tests pack it
with pack_hyperscan.py, and the packed result is what the browser tests play as a real trace
(e2e/fixtures/hyperscan_real.{json,bin}).

  python tools/fake_hyperscan_trace.py <file.npz>

No real result may ever be copied into this file.
"""
import json
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
CLASSES = ["Single", "Competition", "Cooperation"]
WINDOWS_PER_TRIAL = 4
POINTS = 1024
THUMB = (9, 16)          # height, width


def softmax(z):
    e = np.exp(z - z.max(axis=1, keepdims=True))
    return e / e.sum(axis=1, keepdims=True)


def entropy(p):
    return -(p * np.log(p + 1e-12)).sum(axis=1)


def fake_trace():
    channels = json.loads((ROOT / "tools" / "eeg_positions_32.json").read_text())["channels"]
    trials = len(CLASSES)
    n = trials * WINDOWS_PER_TRIAL
    labels = np.repeat(np.arange(trials), WINDOWS_PER_TRIAL)
    window_trial = np.repeat(np.arange(trials), WINDOWS_PER_TRIAL).astype(np.int32)

    # gaze is sure and right in the first trial, EEG in the last; the middle one is mixed
    img_logits = np.full((n, 3), -1.0, dtype=np.float32)
    eeg_logits = np.full((n, 3), -1.0, dtype=np.float32)
    for w in range(n):
        t = labels[w]
        img_logits[w, t if t != 2 else 0] += 4.0 - t
        eeg_logits[w, t if t != 0 else 1] += 1.0 + t
    p_img, p_eeg = softmax(img_logits), softmax(eeg_logits)
    h_img, h_eeg = entropy(p_img), entropy(p_eeg)
    alpha = np.clip(0.5 + 0.4 * (h_eeg - h_img), 0.05, 0.95).astype(np.float32)
    p_fused = alpha[:, None] * p_img + (1 - alpha[:, None]) * p_eeg
    firing = np.stack([1 - h_img / 1.1, h_img / 1.1, (1 - h_img / 1.1) * (1 - h_eeg / 1.1), h_eeg / 1.1], axis=1).astype(np.float32)

    # EEG: the same channel of the two players moves together more as the trial number grows,
    # and only above the rate the dashboard shows: the correlation must come from the full recording
    t = np.arange(POINTS) / 256.0
    eeg1 = np.zeros((n, 32, POINTS), dtype=np.float32)
    eeg2 = np.zeros((n, 32, POINTS), dtype=np.float32)
    for w in range(n):
        for c in range(32):
            slow = np.sin(2 * np.pi * (3 + c % 5) * t + 0.3 * c + 0.1 * w)
            fast = np.sin(2 * np.pi * 64.0 * t + 0.7 * c)                     # 64 Hz: four points a period, so the mean of four is 0
            eeg1[w, c] = slow + fast
            eeg2[w, c] = np.cos(2 * np.pi * (3 + c % 5) * t + 0.3 * c + 0.1 * w) + labels[w] * fast
    for e in (eeg1, eeg2):                                                     # as the dataset normalises a window
        e -= e.mean(axis=(1, 2), keepdims=True)
        e /= e.std(axis=(1, 2), keepdims=True)

    thumb = np.zeros((trials, 2, *THUMB, 3), dtype=np.uint8)
    for i in range(trials):
        thumb[i, 0, :, :, 0] = 60 + 60 * i            # each trial and player has a colour of its own
        thumb[i, 1, :, :, 2] = 60 + 60 * i
        thumb[i, :, 4, 8, 1] = 255                    # one bright dot, which the heat map below follows
    heat = np.zeros((n, 32, 32), dtype=np.float32)
    heat[:, 16, 16] = 1.0

    return dict(
        labels=labels.astype(np.int64), class_names=np.array(CLASSES),
        img_logits=img_logits, eeg_logits=eeg_logits, fused_logits=np.log(p_fused).astype(np.float32),
        prob_img=p_img.astype(np.float32), prob_eeg=p_eeg.astype(np.float32), prob_fused=p_fused.astype(np.float32),
        pred_img=p_img.argmax(1), pred_eeg=p_eeg.argmax(1), pred_fused=p_fused.argmax(1),
        alpha=alpha, entropy_img=h_img.astype(np.float32), entropy_eeg=h_eeg.astype(np.float32),
        temp_img=1.25, temp_eeg=0.75, max_entropy=float(np.log(3)), mode="full",
        mu_img_rel=1 - h_img / 1.1, mu_img_unrel=h_img / 1.1, mu_eeg_rel=1 - h_eeg / 1.1, mu_eeg_unrel=h_eeg / 1.1,
        firing_strengths=firing, consequents=np.array([0.8, 0.2, 0.56, 0.5], dtype=np.float32),
        c_unreliable_img=0.8, c_unreliable_eeg=0.9, sigma_reliable_img=0.3, sigma_reliable_eeg=0.33,
        sigma_unreliable_img=0.35, sigma_unreliable_eeg=0.32,
        gaze1=heat, gaze2=heat, gaze_thumb=thumb, gaze_is_derived=True,
        eeg1=eeg1.astype(np.float16), eeg2=eeg2.astype(np.float16),
        eeg_channels=np.array(channels), eeg_sampling_rate=256,
        sample_id=np.arange(100, 100 + n, dtype=np.int32), window_trial=window_trial,
        window_start=np.tile(np.arange(WINDOWS_PER_TRIAL) * 512, trials).astype(np.int32),
        trial_number=np.array([7, 21, 33], dtype=np.int32), pair=99, n_validation=1000,
        selection_rule="invented: three trials of an invented pair", split="sample-level",
        checkpoint="invented/best_model.pt", source="real", checked_against="invented/predictions.csv",
    )


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: python tools/fake_hyperscan_trace.py <file.npz>")
    np.savez_compressed(sys.argv[1], **fake_trace())
    print(f"wrote an invented real-format trace to {sys.argv[1]}")
