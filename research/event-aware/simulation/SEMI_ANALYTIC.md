# Semi-analytical event-aware HJB benchmark

This standalone Node.js prototype implements the two-point-kernel Hamiltonian reduction and the constant-scale logistic diffusion propagator derived in [PR #4](https://github.com/laneshetron/apma4903/pull/4). It uses the main paper calibration, including unit trade size, certain pickoff, inventory bounds [-5,5], Gaussian-shaped hazard with integrated mass log(10), and the original augmented distance grid. It does not change the Python simulator or existing published experiment.

## Reproduce

From this directory, with Node.js and no external dependencies:

```sh
node semi_analytic_benchmark.mjs 21 500 .02 scan
node semi_analytic_benchmark.mjs 21 500 .02 tick
node semi_analytic_benchmark.mjs 21 100 .02 mild-tick 4
node semi_analytic_benchmark.mjs 21 200 .02 mild-tick 4
node semi_analytic_benchmark.mjs 41 2000 .01 scan
node semi_analytic_benchmark.mjs 41 100 .01 mild-tick 4
node semi_analytic_benchmark.mjs 41 200 .01 mild-tick 8
node semi_analytic_benchmark.mjs 41 100 .01 mild-continuous 4
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 4
```

The JSON output includes initial value, elapsed seconds, sampled bid/ask distances, Picard iteration counts, and the entire initial value surface (flattened regime, probability, inventory). Saved results in ../results omit the full surface. Quotes are sampled at p=0.5, pending regime, inventories -2, 0, +2, and times 0, 0.5, 0.6, 0.65, 0.7, 0.9. An entry flagged by limitingQuotes is the location of an excluded one-sided supremum, NOT an executable optimal quote. The tick mode uses the original 1e-12 crossing tolerance; continuous mode uses the mathematical strict inequality.

## Algorithm

- Scan mode ports the original explicit Euler Bellman recurrence, including linear news interpolation, risk charges, disabled inventory-boundary sides, and exhaustive augmented quote distances. The continuous hazard normalization is used instead of the original discrete sum; for this calibration their difference is negligible.
- Tick mode retains exactly the same action set, but evaluates only ticks neighboring crossing boundaries and the principal Lambert W stationary point in each smooth interval. The principal branch is computed by bracketed root finding for y exp(-y) = a on [0,1]. Continuous mode evaluates the corresponding interval limits, endpoints and interior maxima.
- Mild modes replace the finite-difference diffusion operator with Duhamel evolution over time slabs. The Gaussian mixture gives the probability mass m on a probability cell [p_j,p_{j+1}]. Since the posterior times the mixture density equals the positive-outcome Gaussian component times the starting probability, the truncated first moment a is also obtained from normal CDF differences. The exact expectations of the linear interpolation basis are therefore (p_{j+1} m - a)/dp and (a - p_j m)/dp. The implementation checks nonnegativity, unit mass and the martingale first moment for each row (up to floating-point tolerance). It propagates the resulting piecewise-linear interpolant, not an exact continuous-state value function.
- Each slab uses composite trapezoidal time quadrature of the mild equation and simultaneous Picard updates at all interior nodes until the maximum update is below 1e-10. This is an iteration-difference tolerance, not a global solution-error bound. Gaussian propagation is evaluated for each lag within the slab rather than repeatedly projecting the value at every time node.

## Measured results

All recorded runtimes are single runs in the same JavaScript execution environment, not native Node or Python timings. The original 41-node archived value in refinement.json is 0.32869632135267596; the 81-node value in main.json is 0.32911175185503766.

| Probability nodes | Time intervals | Method | Initial value | Seconds |
|---:|---:|---|---:|---:|
| 21 | 500 | Euler scan | 0.327840604261 | 3.119 |
| 21 | 500 | Euler tick | 0.327840604261 | 3.800 |
| 21 | 100 | Mild tick, 4 intervals/slab | 0.328431217425 | 9.629 |
| 21 | 200 | Mild tick, 4 intervals/slab | 0.328793782919 | 14.466 |
| 41 | 2000 | Euler scan | 0.328696321281 | 37.089 |
| 41 | 100 | Mild tick, 4 intervals/slab | 0.328896391436 | 20.837 |
| 41 | 200 | Mild tick, 8 intervals/slab | 0.328899312203 | 39.203 |
| 41 | 100 | Mild continuous, 4 intervals/slab | 0.329898331500 | 16.088 |
| 81 | 100 | Mild tick, 4 intervals/slab | 0.329169129917 | 43.755 |
| 81 | 4000 | Archived Python Euler scan | 0.329111751855 | not measured |

The 21-node Euler scan/tick runs have identical entire initial value surfaces (maximum absolute difference and RMSE both zero). The independent 41-node scan reproduces the archived Python value within 7.2e-11. The 41-node mild tick run with 100 intervals differs from the independent scan by 0.00020007 (0.061%), with all 18 sampled bid/ask pairs identical and a 1.78x single-run wall-clock speedup in this JS implementation. Holding slab length at 0.04 and doubling time quadrature resolution changes the value by 2.92e-6; the more refined run is not faster than the scan. On the 81-node main grid the 100-interval mild tick value differs from the archived scan by 5.74e-5 (0.0174%), with 40x fewer time intervals. No speedup relative to the original Python implementation is established.

The continuous mild result is 0.00100194 above the same-resolution mild tick result. This is a difference in computed optimal objective under different admissible quote sets, not an out-of-sample trading improvement. At peak hazard and zero inventory both methods place quotes at the jump destinations. For nonzero inventory, continuous optimization can prefer an excluded left limit at an adverse threshold: the corresponding flags are retained in the continuous results. A finite tick grid avoids this issue.

## Limitations and next checks

The remaining error mixes probability interpolation, diffusion discretization, time quadrature and (for continuous quotes) action-set effects. Fewer time intervals do not mean fewer Hamiltonian evaluations: each slab requires Picard iterations. Fixed-probability-grid refinement of slab lengths may introduce repeated projection error. A more thorough spatial/time refinement study and native Python/Node runtime comparison are needed before drawing speed conclusions. No common-environment policy evaluation or Monte Carlo comparison of the new solver has been performed. The prototype is fixed to the paper's baseline calibration; it is not a replacement for the existing general Config/partial-pickoff simulator. No claims of a finite closed-form value function are made.


## Nonlinear convergence and causal acceleration

The composite trapezoid discrete mild system is triangular in backward time.
At node j its equation is U_j = B_j + a N_j(U_j), a = dt/2, where B_j depends only on the terminal slab state and already computed nodes. Solving nodes causally therefore gives exactly the same quadrature fixed point as simultaneous slab Picard, up to solver tolerances. It also permits a local residual check rather than relying only on successive slab iterate differences.

If L_j = 2(2A + lambda_u + h(t_j)), the ordinary local Picard map has sup-norm contraction bound a L_j whenever this is less than one. For dt=.01, the worst-case bound in the paper calibration is about .374. The continuous-time factorial Picard bound in the paper is not the convergence rate of this discrete implicit endpoint iteration.

There is also an unconditional contraction construction for each implicit node. Take R_j >= the largest total controlled transition rate, e.g. R_j = 2A + lambda_u + h(t_j). For every admissible action the operator N_j(V)+R_j V is an affine map with nonnegative continuation coefficients summing to R_j (including the stay-put coefficient); the optimized operator is their pointwise supremum, so it is R_j-Lipschitz in the sup norm. The same property holds for the strict-crossing limiting branches. Thus the equivalent uniformized map

    F(V) = [B_j + a (N_j(V) + R_j V)] / (1 + a R_j)

is contractive with factor a R_j/(1+a R_j) < 1 for any positive dt and bounded R_j. For dt=.01 its worst-case bound is approximately .158. This is a guarantee for the implicit node, not unconditional accuracy or convergence of the full discretization. The implemented uniformized iteration checks the residual of the original unshifted equation. Its a posteriori local solution error is at most that residual, by the contraction estimate; residuals can still accumulate over nodes and slabs.

The optional Anderson method uses depth-one least-squares mixing of the last two unshifted fixed-point residuals, a coefficient bound and a residual-growth history reset. It is empirical acceleration, not a general convergence guarantee. The plain causal and uniformized solvers provide alternatives.

Run e.g.:

```sh
node semi_analytic_benchmark.mjs 41 100 .01 mild-tick 4 picard
node semi_analytic_benchmark.mjs 41 100 .01 mild-tick 4 causal
node semi_analytic_benchmark.mjs 41 100 .01 mild-tick 4 anderson
node semi_analytic_benchmark.mjs 41 100 .01 mild-tick 4 uniformized
```

A final optional tolerance argument defaults to 1e-10. The JSON also reports generator calls (including quote diagnostics), max discrete fixed-point residual, maximum per-node iterations for causal methods, and per-slab statistics. The picard method checks the final residual independently; its stopping test remains the slab iterate difference.

| Probability nodes | Iteration | Generator calls | Runtime (s) | Initial value |
|---:|---|---:|---:|---:|
| 21 | Simultaneous Picard | 1267 | 10.145 | .328431217425269 |
| 21 | Causal Picard | 809 | 6.030 | .328431217426121 |
| 21 | Causal Anderson | 705 | 5.450 | .328431217424885 |
| 41 | Simultaneous Picard | 1271 | 21.887 | .328896391436346 |
| 41 | Causal Anderson | 700 | 11.047 | .328896391436584 |
| 41 | Uniformized causal | 961 | 14.965 | .328896390517304 |
| 81 | Causal Anderson | 702 | 22.956 | .329169129917072 |

All runs use 100 time intervals and 4 intervals/slab, with the original resolution-dependent action steps .02, .01 and .005 respectively. Maximum initial-surface differences between Anderson and simultaneous Picard are 1.35e-11 (21 nodes) and 1.85e-11 (41 nodes). All reported implicit residuals are below 1e-10. On 81 nodes Anderson gives the same initial value as the earlier simultaneous solve to within 1e-13, with runtime 22.956 s vs 43.755 s (separate single runs). These are JS timings, not comparisons against native NumPy.

## Spatial and projection convergence

The explicit diffusion kernel does not remove the error from projecting onto a finite probability grid. In particular, the interpolated matrices generally fail the semigroup identity: P_h^grid P_h^grid != P_(2h)^grid.

This can be seen from the convex function p^2. At a grid point p_i with spacing dp, for a diffusion increment Z that stays within the two neighboring cells, linear interpolation gives

    I(p^2)(p_i+Z) = p_i^2 + 2 p_i Z + dp |Z|.

For an interior p_i and sufficiently short slab H, E|Z| ~ sigma(p_i) sqrt(2H/pi). Thus the one-step projected variance is asymptotic to dp sigma(p_i) sqrt(2H/pi), whereas the actual diffusion variance is sigma(p_i)^2 H. At fixed dp, the projected variance per unit time diverges like H^(-1/2) as H -> 0. Repeated short-slab interpolation is therefore not a consistent diffusion discretization when time is refined independently of space. For smooth functions, the usual O(dp^2) linear interpolation bound suggests requiring dp^2/H -> 0 to control accumulated endpoint projection error under joint refinement. This is a sufficient scaling for that smooth-function error term, not a convergence proof for the nonsmooth full HJB.

Empirically, with 41 probability nodes, .01 action step, 100 time intervals, and Anderson acceleration:

| Slab length H | Initial value |
|---:|---:|
| .01 | .329438224627 |
| .04 | .328896391437 |
| .10 | .328789823131 |
| .20 | .328753522094 |

All local residuals are below 1e-10. Differences of order 1e-4 to 1e-3 are discretization effects, not nonlinear iteration error. Changing slab length also changes the integral quadrature representation, so these observations are not a clean isolation of projection error alone.

Holding the action step fixed at .005, the time interval at .01 and slab length at .10 gives:

| Probability nodes | Initial value | Runtime (s) |
|---:|---:|---:|
| 21 | .329508869135 | 5.807 |
| 41 | .329224028706 | 11.031 |
| 81 | .329142497049 | 23.581 |

Successive differences shrink from 2.8484e-4 to 8.1532e-5 (ratio 3.49; observed order about 1.80). This is evidence of near-second-order spatial refinement for this scalar observable in this range, not a proof or a bound on the entire surface. The fixed action grid still includes probability-dependent crossing thresholds as in the original solver. Time and slab errors remain at fixed quadrature; Richardson extrapolation is only exploratory. A joint study at more resolutions and fixed controls, including common-environment policy evaluation, remains necessary.

Convergence outputs are saved as semi_analytic_convergence_*.json, semi_analytic_uniformized_41.json, semi_analytic_slab_sensitivity_41.json and semi_analytic_spatial_*.json in ../results.
