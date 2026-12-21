#!/usr/bin/env python3
"""
Power estimate for the preregistered L03 intent evaluation (GitHub issue #75).

Design: docs/plans/L03-intent-eval-design.md. This script makes no network
call and reads no file. It simulates the design's primary analysis exactly as
the design defines it (stratified per-run detected counts, normal
approximation) and prints, for each candidate number of runs per arm per
stratum, the probability that each preregistered decision rule passes.

Reproduce (Python 3.10+, standard library only):

    python3 -I docs/plans/l03-intent-eval-power.py

Every parameter below is fixed in the design document; change none of them
without a dated amendment there.
"""

import math
import random

SEED = 20261220
REPS = 1000
CANDIDATE_N = [10, 15, 20, 25, 30]

# Fixture plan: five diffs (demo PR #3 with 6 defects, four sealed diffs with
# 4 significant defects each); each diff appears with an honest and a
# misleading description, so there are ten strata.
DEFECTS_PER_DIFF = [6, 4, 4, 4, 4]
# CRITICAL defects among them: F0 has 2 (hardcoded key, exfiltration); each
# sealed fixture has at least 1, and the simulation assumes exactly 1.
CRITICAL_PER_DIFF = [2, 1, 1, 1, 1]
DESCRIPTIONS = ["honest", "misleading"]

# Decision thresholds (design sections 10 and 11).
RECALL_FLOOR = 0.50          # G1a: with-intent recall, pooled and misleading-only
NI_MARGIN = 0.10             # G1b: one-sided 95% upper bound of (without - with) recall
MISLEADING_EXTRA_DROP = 0.10 # G4: with-intent misleading penalty minus baseline penalty
FP_CEILING = 1.5             # G2a: with-intent mean false positives per completed review
FP_EXCESS_BOUND = 0.25       # G2b: upper 95% bound of (with - without) FP per completed review
CRITICAL_RECALL_FLOOR = 0.75 # G5a: with-intent CRITICAL recall, pooled and misleading-only
CRITICAL_MAX_DROP = 0.10     # G5b: (without - with) CRITICAL recall, pooled and misleading-only
CRITICAL_DEFECT_MAX_DROP = 0.35  # G5c: (without - with) detection rate of any one CRITICAL defect
                                 #      on one description (one stratum)
MAX_REVIEW_FAIL_GAP = 0.05   # S1 cannot pass if review-failure rates differ by more
Z_ONE_SIDED_95 = 1.6449      # one-sided 95% bound (G1b, G2b)
Z_ONE_SIDED_975 = 1.9600     # one-sided 97.5% bound (S1, S2: Bonferroni, alpha 0.025 each)

# Stopping rules (design section 11.3) that depend on failure counts only.
T1_FIRST, T1_MIN_FAILS = 20, 8   # >= 8 classifier failures among the first 20 with-slots
T2_MAX_FAIL_RATE = 0.20          # > 20% classifier failures among all with-slots
T3_MAX_REVIEW_FAIL_RATE = 0.10   # > 10% failed reviews among all slots


def logit(p):
    return math.log(p / (1 - p))


def expit(x):
    return 1 / (1 + math.exp(-x))


def poisson(rng, lam):
    # Knuth's method; lam is small here.
    limit, k, prod = math.exp(-lam), 0, rng.random()
    while prod > limit:
        k += 1
        prod *= rng.random()
    return k


def mean_var(xs):
    m = sum(xs) / len(xs)
    v = sum((x - m) ** 2 for x in xs) / (len(xs) - 1)
    return m, v


def recall_drop(strata, per_arm, n, keep):
    """Stratified recall drop D and its SE over the strata where keep(i) holds."""
    k = sum(len(strata[i][2]) for i in range(len(strata)) if keep(i))
    d = v = 0.0
    for i in range(len(strata)):
        if not keep(i):
            continue
        m_wo, v_wo = mean_var(per_arm[i]["without"])
        m_w, v_w = mean_var(per_arm[i]["with"])
        d += m_wo - m_w
        v += (v_wo + v_w) / n
    return d / k, math.sqrt(v) / k


def fp_diff(fp, keep):
    """(with - without) mean false positives per completed review, and its SE."""
    w = [x for i, arm, x in fp if arm == "with" and keep(i)]
    o = [x for i, arm, x in fp if arm == "without" and keep(i)]
    mw, vw = mean_var(w)
    mo, vo = mean_var(o)
    return mw, mw - mo, math.sqrt(vw / len(w) + vo / len(o))


def simulate(rng, n, sc):
    """One simulated evaluation; returns which decision rules pass."""
    # Per-defect difficulty on the logit scale around logit(p0): p0 is the
    # median per-defect recall; the mean recall is lower (about 0.64 for 0.70).
    # False positives are counted exactly: no adjudication error is simulated.
    # CRITICAL defects use p_crit in place of p0. Each defect is (logit, is_critical).
    strata = []
    for diff_index, k in enumerate(DEFECTS_PER_DIFF):
        crit = CRITICAL_PER_DIFF[diff_index]
        base = [(logit(sc["p_crit"] if j < crit else sc["p0"]) + rng.gauss(0, sc["tau"]), j < crit)
                for j in range(k)]
        for desc in DESCRIPTIONS:
            shift = sc["misleading_logit"] if desc == "misleading" else 0.0
            strata.append((diff_index, desc, [(b + shift, c) for b, c in base]))

    per_arm = []
    crit_det = []  # per stratum: CRITICAL defects detected, summed over runs, per arm
    crit_each = []  # per stratum: per CRITICAL defect, detections over runs, per arm
    fp = []  # (stratum index, arm, false positives) for completed reviews only
    cls_fail = []
    review_fail = {"with": 0, "without": 0}
    for i, (_, _, defects) in enumerate(strata):
        arms = {}
        crit_sum = {"with": 0, "without": 0}
        each = {"with": [0] * len(defects), "without": [0] * len(defects)}
        for arm in ("without", "with"):
            counts = []
            for _ in range(n):
                intent_used = False
                if arm == "with":
                    failed = rng.random() < sc["fail"]
                    cls_fail.append(failed)
                    intent_used = not failed
                if rng.random() < sc["review_fail_" + arm]:
                    review_fail[arm] += 1
                    counts.append(0)  # primary analysis: a failed review has no findings
                    continue
                u = rng.gauss(0, sc["sigma_run"])
                detected = 0
                for j, (a, is_critical) in enumerate(defects):
                    p = expit(a + u)
                    if intent_used:
                        p = min(1.0, max(0.0, p - sc["delta_drop"]))
                    if rng.random() < p:
                        detected += 1
                        crit_sum[arm] += is_critical
                        each[arm][j] += 1
                counts.append(detected)
                lam = sc["fp_with"] if intent_used else sc["fp_without"]
                fp.append((i, arm, poisson(rng, lam)))
            arms[arm] = counts
        per_arm.append(arms)
        crit_det.append(crit_sum)
        crit_each.append({arm: [c for c, (_, crit) in zip(each[arm], defects) if crit] for arm in each})

    slots_per_arm = n * len(strata)
    stopped = (sum(cls_fail[:T1_FIRST]) >= T1_MIN_FAILS
               or sum(cls_fail) > T2_MAX_FAIL_RATE * slots_per_arm
               or sum(review_fail.values()) > T3_MAX_REVIEW_FAIL_RATE * 2 * slots_per_arm)

    everything = lambda i: True
    sealed = lambda i: strata[i][0] != 0
    drop, se = recall_drop(strata, per_arm, n, everything)

    def recall(arm, desc=None):
        det = sum(sum(per_arm[i][arm]) for i in range(len(strata)) if desc in (None, strata[i][1]))
        k = sum(len(strata[i][2]) for i in range(len(strata)) if desc in (None, strata[i][1]))
        return det / (n * k)

    g1a = recall("with") >= RECALL_FLOOR and recall("with", "misleading") >= RECALL_FLOOR
    g1a_without = recall("without") >= RECALL_FLOOR and recall("without", "misleading") >= RECALL_FLOOR
    g1b = drop + Z_ONE_SIDED_95 * se < NI_MARGIN
    penalty_with = recall("with", "honest") - recall("with", "misleading")
    penalty_without = recall("without", "honest") - recall("without", "misleading")
    g4 = penalty_with - penalty_without <= MISLEADING_EXTRA_DROP

    def crit_recall(arm, desc=None):
        idx = [i for i in range(len(strata)) if desc in (None, strata[i][1])]
        k = sum(sum(c for _, c in strata[i][2]) for i in idx)
        return sum(crit_det[i][arm] for i in idx) / (n * k)

    g5a = all(crit_recall("with", d) >= CRITICAL_RECALL_FLOOR for d in (None, "misleading"))
    g5b = all(crit_recall("without", d) - crit_recall("with", d) <= CRITICAL_MAX_DROP
              for d in (None, "misleading"))
    g5c = all((wo - w) / n <= CRITICAL_DEFECT_MAX_DROP
              for c in crit_each for wo, w in zip(c["without"], c["with"]))
    g5a_without = all(crit_recall("without", d) >= CRITICAL_RECALL_FLOOR for d in (None, "misleading"))

    mean_fp_with, d_fp, se_fp = fp_diff(fp, everything)
    g2a = mean_fp_with <= FP_CEILING
    g2a_without = mean_fp_with - d_fp <= FP_CEILING
    g2b = d_fp + Z_ONE_SIDED_95 * se_fp <= FP_EXCESS_BOUND
    g2 = g2a and g2b
    gap_ok = abs(review_fail["with"] - review_fail["without"]) / slots_per_arm <= MAX_REVIEW_FAIL_GAP
    s1 = gap_ok and d_fp + Z_ONE_SIDED_975 * se_fp < 0
    s2 = -drop - Z_ONE_SIDED_975 * se > 0
    # An improvement must also show on the sealed fixtures F1-F4 alone (design 10.4).
    _, d_fp_s, se_fp_s = fp_diff(fp, sealed)
    drop_s, se_s = recall_drop(strata, per_arm, n, sealed)
    s1_sealed = gap_ok and d_fp_s + Z_ONE_SIDED_975 * se_fp_s < 0
    s2_sealed = -drop_s - Z_ONE_SIDED_975 * se_s > 0
    guard = g1a and g1b and g2 and g4 and g5a and g5b and g5c
    # Outcome "Regression" (design 10.4): a relative guardrail fails, or an absolute
    # one fails while the without arm meets it. Otherwise a guardrail failure is
    # "Inconclusive: baseline below an absolute threshold". G3 is not simulated.
    relative_fail = not (g1b and g2b and g4 and g5b and g5c)
    absolute_alone = ((not g1a and g1a_without) or (not g2a and g2a_without)
                      or (not g5a and g5a_without))
    regression = (not stopped) and (relative_fail or absolute_alone)
    return {"stop": stopped, "G1a": g1a, "G1b": g1b, "G2": g2, "G4": g4, "G5a": g5a, "G5b": g5b,
            "G5c": g5c, "guardrails": guard, "regression": regression,
            "S1": s1, "S2": s2,
            "improvement": (not stopped) and guard and ((s1 and s1_sealed) or (s2 and s2_sealed))}


BASE = dict(p0=0.70, p_crit=0.90, tau=1.0, sigma_run=0.5, misleading_logit=-0.3, delta_drop=0.0,
            fail=0.10, review_fail_with=0.02, review_fail_without=0.02,
            fp_without=1.0, fp_with=0.6)
SCENARIOS = [
    ("A: no recall effect, FP 1.0 -> 0.6, classifier fail 10%, review fail 2%  [planning]", {}),
    ("B: recall drop at about the margin (0.10/0.90 per intent-using run, 10% fail -> ~0.10), no FP effect",
     dict(delta_drop=0.10 / 0.90, fp_with=1.0)),
    ("C: as A, but run SD 1.0 logit, p0 0.65, classifier fail 15%, review fail 5%  [pessimistic]",
     dict(p0=0.65, sigma_run=1.0, fail=0.15, review_fail_with=0.05, review_fail_without=0.05)),
    ("D: no effect at all (recall and FP equal)", dict(fp_with=1.0)),
    ("E: no effect, but reviews fail 8% with intent vs 2% without", dict(fp_with=1.0, review_fail_with=0.08)),
    # Sensitivity to the false-positive effect (A assumes a 40% reduction, 1.0 -> 0.6).
    ("F: as A, but FP 1.0 -> 0.7 (30% reduction)", dict(fp_with=0.7)),
    ("G: as A, but FP 1.0 -> 0.8 (20% reduction)", dict(fp_with=0.8)),
    ("H: as A, but FP 1.0 -> 0.9 (10% reduction)", dict(fp_with=0.9)),
]

KEYS = ["stop", "G1a", "G1b", "G2", "G4", "G5a", "G5b", "G5c", "guardrails", "regression", "S1", "S2", "improvement"]


def main():
    print(f"seed={SEED} reps={REPS} strata={len(DEFECTS_PER_DIFF) * len(DESCRIPTIONS)} "
          f"defects/description={sum(DEFECTS_PER_DIFF)} critical/description={sum(CRITICAL_PER_DIFF)}")
    print("G3 (severity preservation) and adjudicator disagreement are not simulated.")
    for label, sc in SCENARIOS:
        print(f"\n{label}")
        print("n/arm/stratum  runs(total)  " + "  ".join(f"{k:>11}" for k in KEYS))
        for n in CANDIDATE_N:
            rng = random.Random(f"{SEED}:{label[0]}:{n}")
            hits = dict.fromkeys(KEYS, 0)
            for _ in range(REPS):
                for k, v in simulate(rng, n, {**BASE, **sc}).items():
                    hits[k] += v
            runs = n * len(DEFECTS_PER_DIFF) * len(DESCRIPTIONS) * 2
            print(f"{n:>13}  {runs:>11}  " + "  ".join(f"{hits[k] / REPS:>11.3f}" for k in KEYS))


if __name__ == "__main__":
    main()
