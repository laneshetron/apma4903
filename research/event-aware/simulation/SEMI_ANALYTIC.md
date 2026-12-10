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
