#!/usr/bin/env python3
"""Thesis figures 1-6.

Reads only committed data and never re-runs an experiment or recomputes a metric:
  results/bench-2026-11-18-m3max-v4/figure-data.json  written by scripts/bench/analyze-arch.mjs
                                                      (model curves, bounds, E4 runs, E6 distributions)
  results/app-capture-2026-11-18/app-full*.{png,json} written by scripts/figures/capture-app.mjs (Fig. 1)
Writes manuscript/figures/fig<k>-<name>.pdf (vector, made at final size for the LaTeX page) and a
.png preview of each; the folder is created if it does not exist.

  .venv/bin/python scripts/figures/make_figures.py
"""
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.image as mpimg
import matplotlib.pyplot as plt
import matplotlib.transforms as mtransforms
from matplotlib.lines import Line2D
from matplotlib.patches import FancyArrowPatch, Patch, Rectangle

ROOT = Path(__file__).resolve().parents[2]
RESULTS = ROOT / "results/bench-2026-11-18-m3max-v4"
CAPTURE = ROOT / "results/app-capture-2026-11-18"
OUT = ROOT / "manuscript/figures"
FIG = json.loads((RESULTS / "figure-data.json").read_text())

TEXT_WIDTH_IN = 6.0  # thesis text width; every figure is drawn at this final width

ARCHS = ["main-direct", "w-transfer", "w-offscreen"]
LABEL = {"main-direct": "Main-Direct", "w-transfer": "W-Transfer", "w-offscreen": "W-Offscreen"}
COLOR = {"main-direct": "#D55E00", "w-transfer": "#0072B2", "w-offscreen": "#009E73"}  # Okabe-Ito, validated
MARKER = {"main-direct": "o", "w-transfer": "s", "w-offscreen": "^"}
INK, MUTED, FAINT, GRID = "#1a1a1a", "#5c5c5c", "#9a9a9a", "#e4e4e4"
SIM_FILL, COPY_FILL, DRAW_FILL = "#505050", "#9a9a9a", "#d4d4d4"
FRAME_MS = FIG["frameMs"]
GRIDS = sorted({r["n"] for r in FIG["e6"]})

plt.rcParams.update({
    "font.family": "DejaVu Sans", "font.size": 8, "axes.labelsize": 8, "axes.titlesize": 8.5,
    "xtick.labelsize": 7.5, "ytick.labelsize": 7.5, "legend.fontsize": 7.5,
    "axes.edgecolor": MUTED, "axes.linewidth": 0.6, "axes.labelcolor": INK, "text.color": INK,
    "xtick.color": MUTED, "ytick.color": MUTED, "xtick.labelcolor": INK, "ytick.labelcolor": INK,
    "xtick.major.width": 0.6, "ytick.major.width": 0.6, "xtick.major.size": 3, "ytick.major.size": 3,
    "axes.spines.top": False, "axes.spines.right": False, "grid.color": GRID, "grid.linewidth": 0.5,
    "legend.frameon": False, "legend.handlelength": 1.6, "pdf.fonttype": 42, "savefig.dpi": 220,
    "axes.titlelocation": "left", "axes.titleweight": "bold", "axes.titlepad": 6,
})


def save(fig, name):
    OUT.mkdir(parents=True, exist_ok=True)
    fig.savefig(OUT / f"{name}.pdf", metadata={"CreationDate": None})
    fig.savefig(OUT / f"{name}.png")
    plt.close(fig)
    print("wrote", (OUT / f"{name}.pdf").relative_to(ROOT))


def arch_handles(**kw):
    return [Line2D([], [], color=COLOR[a], marker=MARKER[a], linestyle=kw.get("ls", "none"), markersize=5,
                   label=LABEL[a]) for a in ARCHS]


def e4_row(n, arch):
    return next(r for r in FIG["e4"] if r["n"] == n and r["arch"] == arch)


def e6_row(n, arch):
    return next(r for r in FIG["e6"] if r["n"] == n and r["arch"] == arch)


def median(xs):
    s = sorted(xs)
    k = len(s) // 2
    return s[k] if len(s) % 2 else (s[k - 1] + s[k]) / 2


# ---------------------------------------------------------------- Fig. 1: the app during a brush stroke
FIG1_FRAME = "app-full-1000ms.png"  # 1 s after the stroke: inner part lit, outer end not yet


def fig1():
    info = json.loads((CAPTURE / "app-full.json").read_text())
    frame = next(f for f in info["frames"] if f["file"] == FIG1_FRAME)
    image = mpimg.imread(CAPTURE / FIG1_FRAME)
    h, w = image.shape[:2]
    img_h = TEXT_WIDTH_IN * h / w
    key_h = 0.95
    fig = plt.figure(figsize=(TEXT_WIDTH_IN, img_h + key_h))
    ax = fig.add_axes([0, key_h / (img_h + key_h), 1, img_h / (img_h + key_h)])
    ax.imshow(image, interpolation="none")  # screenshot pixels, unresampled
    ax.set_axis_off()
    # Numbered badges, in screenshot pixels (2x device pixels of a 1600 x 1160 CSS px window).
    badges = [(1593, 150), (2890, 138), (1500, 700), (990, 1525), (1545, 290), (2640, 309), (990, 1975)]
    for k, (x, y) in enumerate(badges, start=1):
        ax.plot(x, y, marker="o", markersize=10, markerfacecolor="white", markeredgecolor=INK, markeredgewidth=0.8, zorder=5)
        ax.text(x, y + 2, str(k), ha="center", va="center", fontsize=6.8, fontweight="bold", color=INK, zorder=6)
    key = [
        "Playback controls and speed (steps/s | model time/s)",
        "Live readouts: model time, biomass ON fraction, quorum time",
        "S1 colony: biomass + quorum glow; blue halo = AHL signal",
        "Inner part of the spiral, painted first: ON",
        "Tip of the spiral, painted last: still OFF",
        f"Brush: layer B, paint, radius {info['brushRadius']} cells",
        "Chart: biomass ON fraction; quorum at ≈ 65 tu, dip at the stroke",
    ]
    kx = fig.add_axes([0, 0, 1, key_h / (img_h + key_h)])
    kx.set_axis_off()
    kx.set_xlim(0, 1)
    kx.set_ylim(0, 1)
    for k, text in enumerate(key):
        col, row = (0, k) if k < 4 else (1, k - 4)
        x, y = 0.005 + col * 0.5, 0.86 - row * 0.235
        kx.plot(x + 0.008, y, marker="o", markersize=7.5, markerfacecolor="white", markeredgecolor=INK, markeredgewidth=0.7)
        kx.text(x + 0.008, y + 0.005, str(k + 1), ha="center", va="center", fontsize=5.6, fontweight="bold")
        kx.text(x + 0.022, y, text, ha="left", va="center", fontsize=6.2)
    save(fig, "fig1-app-stroke")


# ---------------------------------------------------------------- Fig. 2: who runs what, when
def fig2():
    fig, ax = plt.subplots(figsize=(TEXT_WIDTH_IN, 3.6))
    ax.set_axis_off()
    lane_h, x0, x1 = 0.36, 0.0, 6.1
    rows = {"main-direct": 3.3, "w-transfer": 1.75, "w-offscreen": 0.2}  # worker lane y; main lane above
    main_dy = 0.64

    def box(y, start, dur, kind, text=""):
        fill = {"sim": SIM_FILL, "draw": DRAW_FILL, "copy": COPY_FILL}[kind]
        ax.add_patch(Rectangle((start, y), dur, lane_h, facecolor=fill, edgecolor="white", lw=1.0))
        if text:
            ax.text(start + dur / 2, y + lane_h / 2, text, ha="center", va="center", fontsize=7,
                    color="white" if kind == "sim" else INK)

    def lane(y, label, empty_text=None):
        ax.add_patch(Rectangle((x0, y), x1 - x0, lane_h, facecolor="#f4f4f4", edgecolor="none", zorder=0))
        ax.text(x0 - 0.08, y + lane_h / 2, label, ha="right", va="center", fontsize=7, color=MUTED)
        if empty_text:
            ax.text(x0 + 0.1, y + lane_h / 2, empty_text, ha="left", va="center", fontsize=7, color=MUTED, style="italic")

    def arrow(p, q, text=None, text_xy=None, ha="left"):
        ax.add_patch(FancyArrowPatch(p, q, arrowstyle="-|>,head_length=3.5,head_width=2", color=INK, lw=0.7,
                                     shrinkA=0, shrinkB=0, zorder=5))
        if text:
            ax.text(*text_xy, text, fontsize=6.5, color=INK, ha=ha, va="center")

    def input_wait(y_main, arrive, handled, text, side="right"):
        top = y_main + lane_h
        ax.plot([arrive], [top + 0.1], marker="v", color=INK, markersize=4.5, zorder=6)
        if handled > arrive:
            ax.plot([arrive, handled], [top + 0.1, top + 0.1], color=INK, lw=0.8, zorder=6)
            ax.plot([handled, handled], [top + 0.04, top + 0.16], color=INK, lw=0.8, zorder=6)
        if side == "right":
            ax.text((handled if handled > arrive else arrive) + 0.1, top + 0.11, text, fontsize=6.5, ha="left", va="center")
        else:
            ax.text(arrive - 0.1, top + 0.11, text, fontsize=6.5, ha="right", va="center")

    for arch, y in rows.items():
        ym = y + main_dy
        head = ym + lane_h + 0.13
        ax.add_patch(Rectangle((-1.72, head - 0.055), 0.11, 0.11, facecolor=COLOR[arch], edgecolor="none"))
        ax.text(-1.56, head, LABEL[arch], fontsize=8, fontweight="bold", ha="left", va="center")
        lane(ym, "main thread")
        lane(y, "worker", "no worker" if arch == "main-direct" else None)

    # Main-Direct: everything on the main thread, one task after the other.
    y = rows["main-direct"]; ym = y + main_dy
    for k, t in enumerate([0, 3]):
        box(ym, t, 2, "sim", f"simulate {k + 1}")
        box(ym, t + 2, 1, "draw", f"draw {k + 1}")
    input_wait(ym, 0.7, 2.0, "longest task: one chunk (2c + s); input can run before draw 1")

    # W-Transfer: the worker simulates chunk k+1 while the main thread draws chunk k.
    y = rows["w-transfer"]; ym = y + main_dy
    for k in range(3):
        box(y, 2 * k, 1.84, "sim", f"simulate {k + 1}")
        box(y, 2 * k + 1.84, 0.16, "copy")
    for k in range(2):
        box(ym, 2 * k + 2.08, 1, "draw", f"draw {k + 1}")
        arrow((2 * k + 2.0, y + lane_h), (2 * k + 2.08, ym))
    ax.text(1.95, y + lane_h + 0.13, "snapshot (transfer)", fontsize=6.2, ha="right", va="center")
    input_wait(ym, 4.45, 5.08, "longest task: one draw (r)", side="left")
    arrow((5.14, ym), (5.98, y + lane_h))
    ax.text(5.22, ym + lane_h / 2, "edit", fontsize=6.2, ha="left", va="center")

    # W-Offscreen: the worker simulates and draws; the main thread only receives telemetry.
    y = rows["w-offscreen"]; ym = y + main_dy
    for k, t in enumerate([0, 3]):
        box(y, t, 2, "sim", f"simulate {k + 1}")
        box(y, t + 2, 1, "draw", f"draw {k + 1}")
        arrow((t + 3.0, y + lane_h), (t + 3.06, ym))
    ax.text(3.12, y + lane_h + 0.13, "telemetry", fontsize=6.2, ha="left", va="center")
    input_wait(ym, 0.7, 0.7, "no application task to wait for")
    arrow((0.74, ym), (2.98, y + lane_h))
    ax.text(0.86, ym + lane_h / 2, "edit sent to the worker, applied at the next chunk boundary", fontsize=6.2, ha="left", va="center")

    # Time axis and legend.
    ax.add_patch(FancyArrowPatch((0, -0.12), (x1, -0.12), arrowstyle="-|>,head_length=4,head_width=2", color=MUTED, lw=0.7))
    ax.text(x1, -0.27, "time", fontsize=7, color=MUTED, ha="right", va="center")
    legend = [Patch(facecolor=SIM_FILL, label="2 simulation steps + summary (one chunk)"),
              Patch(facecolor=DRAW_FILL, label="draw (render to the canvas)"),
              Patch(facecolor=COPY_FILL, label="copy into a snapshot slot"),
              Line2D([], [], color=INK, marker="v", linestyle="-", lw=0.8, markersize=4.5, label="pointer input: arrival → handler")]
    ax.legend(handles=legend, loc="upper center", bbox_to_anchor=(0.5, -0.02), ncol=2, fontsize=7,
              handlelength=1.4, columnspacing=1.6)
    ax.set_xlim(-1.75, x1 + 0.05)
    ax.set_ylim(-0.35, rows["main-direct"] + main_dy + lane_h + 0.3)
    fig.subplots_adjust(left=0.01, right=0.99, top=0.99, bottom=0.17)
    save(fig, "fig2-thread-timeline")


# ---------------------------------------------------------------- Fig. 3: the cost model
def fig3():
    model = FIG["model"]
    budget = model["budget"]
    fig = plt.figure(figsize=(TEXT_WIDTH_IN, 4.6))
    gs = fig.add_gridspec(2, 1, height_ratios=[1.0, 1.55], hspace=0.85)
    ax, bx = fig.add_subplot(gs[0]), fig.add_subplot(gs[1])

    # (a) Work per 16.7 ms chunk period at 1120², per thread.
    thread_name = {"main": "main", "worker": "worker"}
    rows = budget["rows"]
    period = budget["periodMs"]
    for i, row in enumerate(rows):
        y = len(rows) - 1 - i
        parts = {"simulate": 0.0, "copy": 0.0, "draw": 0.0}
        for kind, ms in row["segments"]:
            parts["simulate" if kind in ("step", "summary") else kind] += ms
        left = 0.0
        for kind, fill in (("simulate", SIM_FILL), ("copy", COPY_FILL), ("draw", DRAW_FILL)):
            if parts[kind] > 0:
                ax.barh(y, parts[kind], left=left, height=0.62, color=fill, edgecolor="white", linewidth=0.8)
                left += parts[kind]
        total = left
        if total > 0:
            ax.text(total + 0.3, y, f"{total:.1f} ms ({100 * total / period:.0f}%)", va="center", fontsize=7,
                    bbox=dict(facecolor="white", edgecolor="none", pad=0.6))
        else:
            ax.text(0.3, y, "idle: no simulation, no drawing", va="center", fontsize=7, color=MUTED, style="italic")
        ax.plot([-0.012], [y], marker=MARKER[row["arch"]], color=COLOR[row["arch"]], markersize=4.5,
                transform=mtransforms.blended_transform_factory(ax.transAxes, ax.transData), clip_on=False)
    ax.set_yticks(range(len(rows)))
    ax.set_yticklabels([f"{LABEL[r['arch']]} · {thread_name[r['thread']]}" for r in reversed(rows)])
    ax.tick_params(axis="y", length=0, pad=10)
    ax.axvline(period, color=INK, lw=0.8, ls=(0, (4, 2)))
    ax.text(period + 0.35, 2, f"one chunk period at\n120 steps/s ({period:.1f} ms)", fontsize=7, va="center", ha="left")
    ax.set_xlim(0, 27)
    ax.set_ylim(-0.6, len(rows) - 0.25)
    ax.set_xlabel("work per chunk period (ms)")
    ax.spines["left"].set_visible(False)
    ax.set_title(f"(a) Work per thread in one chunk period at {budget['n']}²")
    ax.legend(handles=[Patch(facecolor=SIM_FILL, label="2 steps + summary (2c + s)"),
                       Patch(facecolor=COPY_FILL, label="copy (p)"),
                       Patch(facecolor=DRAW_FILL, label="draw (r)")],
              loc="upper center", bbox_to_anchor=(0.45, -0.38), ncol=3, fontsize=7, handlelength=1.2)

    # (b) Predicted demand vs grid size.
    curve = model["curve"]
    ns = [p["n"] for p in curve]
    lines = [("main-direct/main", "main-direct", "-", "Main-Direct · main thread"),
             ("w-offscreen/worker", "w-offscreen", (0, (5, 2)), "W-Offscreen · worker"),
             ("w-transfer/worker", "w-transfer", "-", "W-Transfer · worker"),
             ("w-transfer/main", "w-transfer", (0, (1, 1.5)), "W-Transfer · main thread")]
    bx.axhline(100, color=INK, lw=0.7)
    bx.text(520, 104, "100% = one thread busy", fontsize=7, va="bottom")
    for n in GRIDS:
        bx.axvline(n, color=GRID, lw=0.8, zorder=0)
        bx.text(n, 1.01, f"{n}²", ha={1024: "right", 1120: "left"}.get(n, "center"), va="bottom", fontsize=7, color=MUTED,
                transform=mtransforms.blended_transform_factory(bx.transData, bx.transAxes))
    for key, arch, ls, label in lines:
        bx.plot(ns, [p["demandPct"][key] for p in curve], color=COLOR[arch], ls=ls, lw=1.5, label=label)
    cross = model["crossoverN"]
    for key, arch in (("main-direct/main", "main-direct"), ("w-offscreen/worker", "w-offscreen"),
                      ("w-transfer/worker", "w-transfer"), ("w-transfer/main", "w-transfer")):
        bx.plot([cross[key]], [100], marker="o", color=COLOR[arch], markersize=4, markeredgecolor="white", markeredgewidth=0.6, zorder=5)
    single = (cross["main-direct/main"] + cross["w-offscreen/worker"]) / 2
    bx.annotate(f"N ≈ {round(cross['w-offscreen/worker'])}–{round(cross['main-direct/main'])}:\nsingle-thread designs\nsaturate",
                xy=(single, 100), xytext=(830, 232), fontsize=7, ha="center", va="center",
                arrowprops=dict(arrowstyle="-", color=MUTED, lw=0.6))
    bx.annotate(f"N ≈ {round(cross['w-transfer/worker'])}:\nW-Transfer's worker\nsaturates",
                xy=(cross["w-transfer/worker"], 100), xytext=(1250, 238), fontsize=7, ha="center", va="center",
                arrowprops=dict(arrowstyle="-", color=MUTED, lw=0.6))
    bx.annotate(f"N ≈ {round(cross['w-transfer/main'])}: W-Transfer's main thread\n(never binding: the worker limits first)",
                xy=(cross["w-transfer/main"], 100), xytext=(1745, 30), fontsize=7, ha="center", va="center",
                arrowprops=dict(arrowstyle="-", color=MUTED, lw=0.6))
    bx.set_xlim(512, 2048 + 30)
    bx.set_ylim(0, 470)
    bx.set_xticks([512, 768, 1024, 1280, 1536, 1792, 2048])
    bx.set_xlabel("grid size N (cells per side)")
    bx.set_ylabel("predicted thread demand\nat 120 steps/s (%)")
    bx.legend(loc="upper left", fontsize=7, ncol=1, bbox_to_anchor=(0.0, 1.0))
    bx.set_title("(b) Predicted demand on each thread vs. grid size", pad=16)
    fig.subplots_adjust(left=0.215, right=0.98, top=0.95, bottom=0.085)
    save(fig, "fig3-cost-model")


# ---------------------------------------------------------------- Fig. 4: E4 playback
def fig4():
    fig, (ax, bx) = plt.subplots(1, 2, figsize=(TEXT_WIDTH_IN, 2.75), gridspec_kw={"width_ratios": [1.35, 1], "wspace": 0.32})
    curve = FIG["model"]["curve"]
    ns = [p["n"] for p in curve]
    styles = {"main-direct": "-", "w-transfer": "-", "w-offscreen": (0, (5, 2))}
    dodge = {"main-direct": -16, "w-transfer": 0, "w-offscreen": 16}
    for arch in ARCHS:
        ax.plot(ns, [p["sps"][arch] for p in curve], color=COLOR[arch], lw=1.0, ls=styles[arch], alpha=0.8)
        for n in GRIDS:
            sps = e4_row(n, arch)["sps"]
            m = median(sps)
            ax.errorbar([n + dodge[arch]], [m], yerr=[[m - min(sps)], [max(sps) - m]], fmt=MARKER[arch], color=COLOR[arch],
                        markersize=4.5, markeredgecolor="white", markeredgewidth=0.5, elinewidth=0.8, capsize=0, zorder=5)
    for n, dy in ((1120, -16), (2048, 13)):
        wt, md = median(e4_row(n, "w-transfer")["sps"]), median(e4_row(n, "main-direct")["sps"])
        ax.annotate(f"{wt / md:.2f}×", xy=(n + 26, (wt + md) / 2 + dy), fontsize=7.5, ha="left", va="center", fontweight="bold")
    for n in GRIDS:
        ax.axvline(n, color=GRID, lw=0.8, zorder=0)
    ax.set_xlim(512, 2160)
    ax.set_ylim(0, 132)
    ax.set_xticks([512, 1024, 1536, 2048])
    ax.set_xlabel("grid size N (cells per side)")
    ax.set_ylabel("simulation steps per second")
    ax.set_title("(a) Throughput: measured vs. predicted")
    model_line = Line2D([], [], color=MUTED, lw=1.0, label="cost-model prediction")
    ax.legend(handles=arch_handles() + [model_line], loc="lower left", fontsize=7)

    width = 0.26
    for i, arch in enumerate(ARCHS):
        for g, n in enumerate(GRIDS):
            gaps = e4_row(n, arch)["rafGapP95"]
            x = g + (i - 1) * width
            bx.bar(x, median(gaps), width=width * 0.92, color=COLOR[arch], edgecolor="none", alpha=0.9)
            bx.plot([x] * len(gaps), gaps, linestyle="none", marker=".", color=INK, markersize=2.2, zorder=5)
    bx.axhline(FRAME_MS, color=INK, lw=0.8, ls=(0, (4, 2)))
    bx.annotate(f"one display frame\n({FRAME_MS:.1f} ms at 120 Hz)", xy=(1.5, FRAME_MS), xytext=(1.5, 24), ha="center", va="center",
                fontsize=6.8, arrowprops=dict(arrowstyle="-", color=MUTED, lw=0.6))
    md2048 = median(e4_row(2048, "main-direct")["rafGapP95"])
    bx.text(3 - width, md2048 + 1.2, f"{md2048:.0f} ms", ha="center", fontsize=6.8)
    bx.set_xticks(range(len(GRIDS)))
    bx.set_xticklabels([f"{n}²" for n in GRIDS])
    bx.set_xlabel("grid size")
    bx.set_ylabel("main-thread frame gap, p95 (ms)")
    bx.set_ylim(0, 55)
    bx.set_title("(b) Main-thread frame gaps")
    fig.subplots_adjust(left=0.09, right=0.99, top=0.9, bottom=0.17)
    save(fig, "fig4-e4-playback")


# ---------------------------------------------------------------- Fig. 5: E6 brush stroke
def boxes(ax, metric, with_bounds):
    width = 0.24
    trans = mtransforms.blended_transform_factory(ax.transData, ax.transAxes)
    for i, arch in enumerate(ARCHS):
        for g, n in enumerate(GRIDS):
            row = e6_row(n, arch)
            d = row[metric]
            x = g + (i - 1) * (width + 0.04)
            half = width / 2
            if with_bounds:
                bound = row["boundMs"]
                ax.add_patch(Rectangle((x - half - 0.02, bound), width + 0.04, FRAME_MS, facecolor="#e9e9e9", edgecolor="none", zorder=0))
                ax.plot([x - half - 0.02, x + half + 0.02], [bound, bound], color=INK, lw=1.1, zorder=4, solid_capstyle="butt")
                if row["noYieldBoundMs"] is not None:
                    ax.plot([x - half - 0.02, x + half + 0.02], [row["noYieldBoundMs"]] * 2, color=INK, lw=0.9,
                            ls=(0, (2, 1.2)), zorder=4)
            ax.plot([x, x], [d["p5"], d["p25"]], color=COLOR[arch], lw=0.8, zorder=2)
            ax.plot([x, x], [d["p75"], d["p95"]], color=COLOR[arch], lw=0.8, zorder=2)
            ax.add_patch(Rectangle((x - half, d["p25"]), width, max(d["p75"] - d["p25"], 0.15), facecolor=COLOR[arch],
                                   alpha=0.28, edgecolor=COLOR[arch], lw=0.8, zorder=3))
            ax.plot([x - half, x + half], [d["p50"]] * 2, color=COLOR[arch], lw=1.6, zorder=5, solid_capstyle="butt")
            ax.plot([x] * len(d["runMax"]), d["runMax"], linestyle="none", marker=MARKER[arch], markersize=2.8,
                    markerfacecolor="white", markeredgecolor=COLOR[arch], markeredgewidth=0.7, zorder=6)
            if metric == "handler":
                dispatched = round(median(row["dispatched"]))
                ax.text(x, -0.2, f"{dispatched}", transform=trans, ha="center", va="top", fontsize=6.3,
                        color=INK if dispatched < 600 else FAINT, fontweight="bold" if dispatched < 600 else "normal")
    ax.set_xticks(range(len(GRIDS)))
    ax.set_xticklabels([f"{n}²" for n in GRIDS])
    ax.set_xlim(-0.55, len(GRIDS) - 0.45)


def fig5():
    fig, (ax, bx) = plt.subplots(2, 1, figsize=(TEXT_WIDTH_IN, 5.5), gridspec_kw={"hspace": 1.0})
    boxes(ax, "handler", True)
    ax.set_ylim(0, 70)
    ax.set_ylabel("UI handler delay (ms)")
    ax.set_title("(a) UI handler delay (input wait)")
    ax.text(-0.55, -0.2, "events\ndispatched\n(of 601 samples)", transform=mtransforms.blended_transform_factory(ax.transData, ax.transAxes),
            ha="right", va="top", fontsize=6.3, color=INK, linespacing=1.1)
    enc = [Patch(facecolor="#cccccc", edgecolor=MUTED, lw=0.6, label="p25–p75, line = median; whiskers p5–p95"),
           Line2D([], [], linestyle="none", marker="o", markerfacecolor="white", markeredgecolor=MUTED, markersize=3.5, label="worst case of each run (5 runs)"),
           Line2D([], [], color=INK, lw=1.1, label="longest main-thread task (model): 2c + s, r or 0"),
           Patch(facecolor="#e9e9e9", label="longest task + one display frame (8.3 ms)"),
           Line2D([], [], color=INK, lw=0.9, ls=(0, (2, 1.2)), label="Main-Direct chunk + draw, as if not yielding (2c + s + r)")]
    ax.legend(handles=enc, loc="upper center", bbox_to_anchor=(0.45, -0.47), fontsize=6.6, ncol=2, columnspacing=1.4, handlelength=1.6)

    boxes(bx, "strokeToDraw", False)
    bx.set_ylim(0, 185)
    bx.set_ylabel("stroke-to-draw latency (ms)")
    bx.set_xlabel("grid size")
    bx.set_title("(b) Stroke-to-draw latency: oldest input sample → first draw showing the edit")
    fig.legend(handles=arch_handles(), loc="upper center", ncol=3, fontsize=7.5, bbox_to_anchor=(0.55, 1.0))
    fig.subplots_adjust(left=0.13, right=0.99, top=0.91, bottom=0.075)
    save(fig, "fig5-e6-brush")


# ---------------------------------------------------------------- Fig. 6: one recorded event as a timeline
def fig6():
    ex = FIG["e6Example"]
    fig, ax = plt.subplots(figsize=(TEXT_WIDTH_IN, 2.05))
    lane_h, x_lo, x_hi = 0.42, -16.0, 64.0
    ax.add_patch(Rectangle((x_lo, 0), x_hi - x_lo, lane_h, facecolor="#f4f4f4", edgecolor="none", zorder=0))
    ax.text(x_lo - 0.8, lane_h / 2, "main thread", ha="right", va="center", fontsize=7, color=MUTED)

    def task(item, fill, text, text_color):
        start, end = max(item["start"], x_lo), min(item["end"], x_hi)
        if end <= start:
            return
        ax.add_patch(Rectangle((start, 0), end - start, lane_h, facecolor=fill, edgecolor="white", lw=1.0, zorder=2))
        if item["start"] >= x_lo and item["end"] <= x_hi:
            ax.text((start + end) / 2, lane_h / 2, text, ha="center", va="center", fontsize=6.8, color=text_color, zorder=3)

    for c in ex["chunks"]:
        task(c, SIM_FILL, f"chunk {c['chunk']}", "white")
    for d in ex["draws"]:
        task(d, DRAW_FILL, "draw", INK)

    top = lane_h
    def mark(x, row, text, marker=None, ha="center"):
        y_text = top + (0.34 if row == 0 else 0.68)
        ax.plot([x, x], [top, y_text - 0.07], color=INK, lw=0.6, zorder=4)
        if marker:
            ax.plot([x], [top + 0.09], marker="v", markersize=5, color=INK, markerfacecolor=marker, zorder=5, clip_on=False)
        ax.text(x, y_text, text, ha=ha, va="bottom", fontsize=6.6)

    mark(0, 0, "oldest merged sample arrives", marker=INK)
    mark(ex["newestMs"], 1, "newer sample arrives (the event's timestamp)", marker="white", ha="right")
    mark(ex["handlerMs"], 0, "handler starts")
    applied = next(c for c in ex["chunks"] if c["chunk"] == ex["drawChunk"])["start"]
    mark(applied, 1, "edit applied at the chunk boundary", ha="left")
    mark(ex["drawEndMs"], 0, "first draw with the edit ends", ha="right")

    def interval(x0, x1, y, text, color=INK, label_x=None, ha="left"):
        ax.plot([x0, x1], [y, y], color=color, lw=0.9, solid_capstyle="butt")
        for x in (x0, x1):
            ax.plot([x, x], [y - 0.06, y + 0.06], color=color, lw=0.9)
        ax.text(x1 + 0.9 if label_x is None else label_x, y, text, ha=ha, va="center", fontsize=6.6, color=color)

    handler, newest, drawn = ex["handlerMs"], ex["newestMs"], ex["drawEndMs"]
    interval(0, handler, -0.24, f"UI handler delay, from the oldest sample: {handler:.1f} ms")
    interval(newest, handler, -0.50, f"timed from the event's timestamp instead: {handler - newest:.1f} ms", color=MUTED)
    interval(0, drawn, -0.76, f"stroke-to-draw latency: {drawn:.1f} ms", label_x=drawn / 2, ha="center")
    ax.texts[-1].set_position((drawn / 2, -0.89))

    ax.set_xlim(x_lo, x_hi)
    ax.set_ylim(-1.02, top + 0.9)
    ax.set_yticks([])
    ax.spines["left"].set_visible(False)
    ax.set_xticks(range(-10, 61, 10))
    ax.set_xlabel("time since the oldest merged sample arrived (ms)", labelpad=2)
    fig.subplots_adjust(left=0.115, right=0.99, top=0.99, bottom=0.2)
    save(fig, "fig6-e6-event")


if __name__ == "__main__":
    fig1()
    fig2()
    fig3()
    fig4()
    fig5()
    fig6()
