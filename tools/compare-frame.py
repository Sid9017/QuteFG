#!/usr/bin/env python3
"""Compare an actual native capture to the preview. Requires ImageMagick 7 (verification only).
Usage: python3 tools/compare-frame.py reference.png stage.png native.png

Everything is measured on the 640x360 playfield, not the identical letterbox.
The reference foreground mask is the real character, effect and shadow footprint,
not a mostly-empty bounding rectangle. No auto-alignment or colour normalization.
"""
import argparse
import json
import math
import subprocess


def pixels(path):
    size = subprocess.check_output(['magick', 'identify', '-format', '%wx%h', path], text=True)
    if size != '640x480':
        raise ValueError(f'{path}: expected 640x480, got {size}')
    return subprocess.check_output(['magick', path, '-alpha', 'off', '-depth', '8', 'rgb:-'])


class Scores:
    def __init__(self):
        self.count = self.equal = self.absolute = self.squared = 0
        self.errors = [0] * 256

    def add(self, delta):
        self.count += 1
        self.equal += max(delta) == 0
        self.absolute += sum(delta)
        self.squared += sum(e * e for e in delta)
        self.errors[max(delta)] += 1

    def report(self):
        if not self.count:
            return {'pixels': 0}
        cumulative = 0
        for n, frequency in enumerate(self.errors):
            cumulative += frequency
            if cumulative >= self.count * .95:
                break
        return {'pixels': self.count, 'mean_abs_rgb_0_255': round(self.absolute / (3*self.count), 3),
                'rgb_rmse_0_255': round(math.sqrt(self.squared/(3*self.count)), 3),
                'p95_max_channel_error': n, 'exact_pixels_percent': round(100*self.equal/self.count, 2)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ['preview', 'stage_only', 'native']:
        parser.add_argument(name)
    args = parser.parse_args()
    reference, stage, native = map(pixels, [args.preview, args.stage_only, args.native])
    total, foreground, silhouette = Scores(), Scores(), Scores()
    # Evaluate both sides of a one-pixel contour separately: a blurred or aliased
    # contour can be invisible in a frame-wide average. Mask is reference-only.
    mask = bytearray(640*480)
    for pixel in range(640*60, 640*420):
        i = 3*pixel
        mask[pixel] = max(abs(reference[i+j]-stage[i+j]) for j in range(3)) >= 12
    for pixel in range(640*60, 640*420):
        i = 3*pixel
        delta = tuple(abs(reference[i+j]-native[i+j]) for j in range(3))
        total.add(delta)
        if mask[pixel]:
            foreground.add(delta)
        if pixel%640 not in (0,639) and any(mask[pixel]!=mask[pixel+off] for off in (-1,1,-640,640)):
            silhouette.add(delta)
    print(json.dumps({'playfield': total.report(), 'reference_foreground': foreground.report(),
                      'silhouette_band': silhouette.report()}, indent=2))


if __name__ == '__main__':
    main()
