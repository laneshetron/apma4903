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


## Log-odds spectral diffusion propagator

Use the Doob transform with x=log(p/(1-p)), phi(x)=cosh(x/2).
For a probability-grid function f with separate endpoint values f(0), f(1), lift
B(p)=(1-p)f(0)+p f(1). The lift is harmonic. On [-L,L] expand
w(x)=phi(x)(f(p(x))-B(p(x))) in Dirichlet sine modes, imposing w(+-L)=0.
The n-2 interior nodes are x_i=-L+2Li/(n-1), i=1,...,n-2; the two
remaining stored nodes are the actual absorbing probability endpoints, not
p(+-L). Each sine coefficient evolves by exp(-mu_m h), where
mu_m=(sigma_scale^2/2)*[(m*pi/(2L))^2+1/4].
After propagation divide by phi and restore B. The affine lift plus the
invertible finite sine transform is a direct-sum representation, so the
resulting finite-dimensional propagator is a semigroup and preserves 1 and p
exactly in exact arithmetic. Setting the residual to zero at finite L is
a boundary approximation, not an identity for the original diffusion.
News continuation values still use piecewise-linear interpolation in p
(including the tails between the outermost interior node and 0 or 1).
The benchmark currently constructs dense sine-propagator matrices, not an FFT
or fast DST implementation.

Example commands (last two optional arguments select spatial representation
and half-width L):
```sh
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 spectral 5
node semi_analytic_benchmark.mjs 81 200 .005 mild-tick 1 anderson 1e-10 spectral 5
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 logit-linear 5
```

The last mode retains exact Gaussian expectations of the piecewise-linear
basis on the same nonuniform logit-derived probability grid. The default
linear mode retains the original uniform probability grid.
The benchmark reports the infinity operator norm of the semigroup defect
P(dt)^2-P(2dt), maximum absolute row mass and martingale mean errors, maximum
row negative mass, and relative midpoint variance error against independent
normal Simpson quadrature. Diagnostics-only runs are available through the
benchmark function. Timing includes diagnostic construction; the historical
linear benchmarks predate this extra diagnostic.

| Nodes | Uniform-p linear variance error | Logit-grid linear variance error | Spectral variance error |
|---:|---:|---:|---:|
| 41 | +46.3161% | +230.9844% | -0.189301% |
| 81 | +11.5845% | +71.7434% | -0.040513% |
| 161 | +2.8961% | +18.0647% | -0.0006681% |

All use dt=.01 and L=5 where applicable. Spectral semigroup defects are
below 8e-14, versus about .115-.116 for the uniform-p linear matrices
(maximum over rows, including near-boundary rows). Mass and mean errors are
near machine precision. Spectral weights need not be nonnegative: maximum
negative row masses are .0387, .0633 and .00262 at 41, 81 and 161 nodes.
Thus the spectral method is not a monotone scheme, even though the local
Hamiltonian remains monotone after uniformization. The latter property
does not establish global stability or viscosity-solution convergence of the
spectral time-stepping method.

With an exact finite-dimensional semigroup S_h, the composite-trapezoidal
mild recurrence is equivalent algebraically to the one-step exponential
trapezoidal equation

    U_(j+1) = S_h[U_j + h N_j(U_j)/2] + h N_(j+1)(U_(j+1))/2.

This follows by multiplying the previous trapezoidal equation by S_h
and adding the missing half-weight of the old endpoint and the new
implicit endpoint. Hence changing the slab partition at fixed dt has no
effect in exact arithmetic. The 41-node spectral runs with 1 and 10
intervals/slab agree to 2.36e-10 over the initial surface, as expected
given the nonlinear residual tolerance. Unlike the linear projection
scheme, the spectral diffusion step does not repeatedly inject the
piecewise-linear interpolation variance into the propagator.

| Nodes | Time intervals | L | Slab intervals | Initial value | Seconds |
|---:|---:|---:|---:|---:|---:|
| 41 | 100 | 5 | 1 | .328940235024 | 9.269 |
| 41 | 100 | 5 | 10 | .328940235016 | 8.982 |
| 81 | 100 | 5 | 1 | .329157040563 | 19.846 |
| 161 | 100 | 5 | 1 | .329125754400 | 43.169 |
| 81 | 200 | 5 | 1 | .329156387852 | 34.227 |
| 81 | 100 | 4 | 1 | .329239298398 | 20.366 |
| 81 | 100 | 6 | 1 | .329016388878 | 19.501 |

All use action step .005, Anderson iteration, and residual tolerance 1e-10.
At fixed L=5 the scalar spatial differences shrink from 2.1681e-4 to
3.1286e-5 (observed order 2.79), but this is not evidence of exponential
spectral convergence of the HJB: jump interpolation, boundary truncation,
and active-quote switching remain. Doubling the time resolution at 81 nodes
changes the initial value by 6.53e-7, although intermediate-time values
can differ more. The 161-node value is within 1.40e-5 of the archived
81-node Euler reference; the Euler value is itself discretized and is not
ground truth. The 81-node spectral and previously recorded linear solver
agree on all 18 sampled quote pairs. A single timing at 81 nodes gives
19.846 s vs 22.956 s for the previous accelerated linear method; this
does not establish a general speedup, especially at matched spatial accuracy.

Increasing L at fixed node count reduces tail truncation but coarsens the
center grid, so the domain sensitivity above is not a pure truncation
study. A proper joint study should hold logit spacing fixed while extending
the domain, and then refine spacing at fixed L. Further work should test
positive/monotone semigroup alternatives, boundary and entire-surface errors,
and evaluate policies in the common simulation. Fast DST/FFT implementation
and a one-step exponential integrator can remove dense matrix construction
and unnecessary slab sums; neither speedup has been benchmarked here.

Recorded outputs: semi_analytic_spectral_propagators.json,
semi_analytic_spectral_41.json, semi_analytic_spectral_81.json,
semi_analytic_spectral_161.json, semi_analytic_spectral_time_81.json,
and semi_analytic_spectral_domain_81.json.


## Spectral news operators and boundary taper

The spectral news implementation extends the same affine-lift sine basis used
by the diffusion propagator to the two deterministic destinations of each news
kernel. For x=logit(p), write f(p)=B(p)+sum_m c_m sin(m*pi*(x+L)/(2L))/phi(x),
where B(p)=(1-p)f(0)+p f(1). At destination y=p_rho^+ or p_rho^-, precompute
E(y,m)=sin(m*pi*(logit(y)+L)/(2L))/phi(logit(y)) for |logit(y)|<L.
Outside the domain the pure spectral version sets the residual to zero and
uses the affine lift, consistent with the diffusion boundary approximation.
No periodic wrap is used.

Compose E with the inverse nodal-to-coefficient sine transform and the
affine-lift subtraction to form four fixed nodal evaluation matrices, one
for each direction and news type. At each generator evaluation, multiply
these matrices into the relevant regime/inventory slices once. The resulting
destination values are shared between the no-fill jump operator and the
inventory-shifted stale-fill increments. Scheduled destinations always use
regime 1; unscheduled destinations use the current regime. No rates, hazard,
risk charges, crossing rules or quote candidate sets change. The matrices
are exact on the finite represented pure spectral space, not on arbitrary
continuous functions. The current implementation is dense nodal collocation,
not a fast coefficient-space transform.

Pure spectral evaluation exactly preserves 1 and p and the represented sine
modes (the diagnostics test the first mode). However, using only the affine
lift in the tails introduces a fixed finite-domain error. To repair it, the
hybrid method uses a convex combination of evaluation rows: spectral weight
a=smoothstep(clamp(L-|logit(y)|,0,1)), with smoothstep(u)=u^2(3-2u), and
linear interpolation weight 1-a. Thus destinations within |logit(y)|<=L-1
retain the spectral evaluator and destinations outside the truncated domain
use positive linear interpolation. Constants and p remain exactly
reproduced. The hybrid changes the spatial approximation of the news
operator only, and is not globally monotone because the interior weights
are still signed. It does not repair the finite-domain diffusion boundary.

Run from the simulation directory:
```sh
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 spectral 5 linear
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 spectral 5 spectral
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 spectral 5 hybrid
```
The final argument selects the news evaluator; the default remains linear.
Signed news modes reject the uniformized iteration because its positivity
proof no longer applies. Diagnostics report maximum negative row mass,
mass/mean errors, quadratic destination errors, first basis-mode error,
and kernel second-moment errors (the latter are numerical moment tests,
not changes to the physical running risk charge).

### Independent jump-operator tests

All use L=5 and the same logit-derived grid. For the analytic test
f(p)=p^2, the exact jump variance is rho^2 p(1-p).
The following are absolute errors in the *uncontrolled kernel variance*,
maximized over both kernels and all grid states unless marked central.
Central means starting p in [.1,.9].

| Nodes | Linear global | Pure spectral global | Hybrid global | Hybrid central |
|---:|---:|---:|---:|---:|
| 41 | 6.08595e-4 | 5.40327e-3 | 1.31781e-4 | 1.81325e-5 |
| 81 | 2.26548e-4 | 6.35072e-3 | 3.93687e-5 | 5.74214e-6 |
| 161 | 5.37235e-5 | 6.48086e-3 | 1.25883e-5 | 1.59324e-6 |

At 81 nodes and p=.5 the relative errors for the unscheduled and scheduled
kernels are respectively +4.0275% and +.14895% for linear interpolation,
versus -.01625% and -.003256% for both spectral variants. At 161 nodes
the unscheduled relative error falls from +.56888% to -.002066%.
The hybrid substantially reduces global quadratic test error compared with
either alternative; pure spectral accuracy in the interior does not cure
its nonvanishing finite-domain tail bias. The first pure sine basis mode
is reproduced to within 2.65e-14 over tested grids. This test is not a
general error bound on the value function.

### Nonlinear HJB comparison

All use 100 intervals, slab=1, action step .005, L=5, spectral diffusion,
Anderson iteration and tolerance 1e-10. Timings are single runs in the same
JavaScript environment; for the 81-node comparison the linear and hybrid
runs are paired, pure spectral ran separately.

| Nodes | News evaluator | Initial value | Seconds | Max initial surface difference vs linear |
|---:|---|---:|---:|---:|
| 41 | Linear | .328940235024 | 8.051 | 0 |
| 41 | Pure spectral | .328903892572 | 10.469 | .00565214 |
| 41 | Hybrid | .328904028454 | 10.605 | .000215964 |
| 81 | Linear | .329157040563 | 17.546 | 0 |
| 81 | Pure spectral | .329147502276 | 28.825 | not measured |
| 81 | Hybrid | .329147503596 | 28.536 | .0000797306 |
| 121 | Hybrid | .329045732686 | 52.627 | not measured |

The 41-node pure and hybrid value surfaces differ by .00571920 in sup
norm even though their initial neutral-inventory midpoint values differ
by only 1.36e-7. The hybrid and linear midpoint values at 81 nodes differ
by 9.54e-6, with all 18 sampled quote pairs identical. The hybrid 121-node
value is not monotone in resolution. Neither agreement with the archived
Euler result nor the midpoint sequence establishes exponential convergence
of the full HJB. Fixed domain, action switching, truncation and temporal
errors remain. Full 161-node HJB hybrid solve has not been run; independent
operator tests extend to 161 nodes. No out-of-sample policy evaluation has
been conducted.

### Signed weights and contraction

Let K be the maximum absolute row sum of all news evaluation matrices.
Rows sum to one, so K=1+2 times the maximum negative row mass.
For each fixed quote the ordinary continuation contribution is at most
4A-Lipschitz in sup norm and the news contributions are at most
(K+1)(lambda_u+h) Lipschitz, including the subtraction of the current
value. The same bound holds after taking the pointwise supremum. Thus
the causal implicit Picard map has a sufficient contraction bound

    dt/2 * [4A+(K+1)(lambda_u+h)].

For example, K is about 3.936 at 81 nodes, giving a bound of about .571
at peak hazard for dt=.01 (less than one). This guarantees local plain
Picard contraction for that discretization; it does not prove Anderson
convergence, global stability, or HJB viscosity convergence. All measured
hybrid solves had residuals below 1e-10. The signed spectral evaluation
weights cannot be treated as transition probabilities or used directly
as a Monte Carlo sampler.

Precomputing matrices removes repeated basis evaluations, but their
dense application costs O(N_p^2 N_q) per generator evaluation rather
than O(N_p N_q) for the linear interpolant. The measured 81-node runtime
increases by 63%, so the present implementation is an accuracy experiment,
not a speedup. A promising next step is fast nonuniform sine evaluation
(e.g. NUFFT) or a local high-order monotone/limited interpolant as an
accuracy-cost comparator. A fast DST for diffusion alone does not remove
the dense news cost. Joint domain/spacing refinement and policy evaluation
remain necessary.

Recorded results: semi_analytic_spectral_news_diagnostics.json,
semi_analytic_spectral_news_hybrid_diagnostics.json,
semi_analytic_spectral_news_41.json, semi_analytic_spectral_news_41_hybrid.json,
semi_analytic_spectral_news_81.json, semi_analytic_spectral_news_81_pure.json,
and semi_analytic_spectral_news_121_hybrid.json.


## Analytical operator splitting

All splitting schemes preserve the complete original jointly optimized
Hamiltonian N (ordinary and stale fills share the same quotes). None
independently optimizes two pieces of that control problem.

In backward time tau=T-t, write dV/dtau=D V+N(t,V). D is the spectral
diffusion generator described above. Three new one-step schemes use
P_(h/2) before and after the nondiffusive evolution, with physical time
frozen at the midpoint t=(i+.5)h for the nondiffusive substep.

1. split-rk2: explicit midpoint for the entire joint Hamiltonian N.
   This has no nonlinear fixed-point iteration.
2. split-defect: define the reference ordinary-fill interior Hamiltonian
   A_q(V)=A/(k e) sum_{q' adjacent to q} exp(k(V_q'-V_q)), suppressing
   unavailable inventory transitions. It need not describe admissible
   quotes: it is an algebraic reference field. Define R(t,V)=N(t,V)-A(V)
   exactly, retaining all quote bounds, ticks, news, and stale coupling.
   The transformation Z_q=exp(k V_q) gives dZ/dtau=(A/e) C Z, where C is
   the adjacency matrix of the finite inventory path. Its exact flow is
   (1/k) log[exp(h A C/e) exp(k V)], with componentwise exp/log.
   C has eigenvalues 2 cos(m*pi/(N_q+1)) and discrete sine eigenvectors.
   The code precomputes the small positive inventory matrix exponential
   by a convergent series and uses a max shift in log space. The step
   uses exact half flows of A surrounding an explicit midpoint step of R,
   itself surrounded by diffusion half steps. This is a defect splitting,
   not a separate optimization or replacement of the bounded Hamiltonian.
   The residual is potentially stiff/nonmonotone where the reference
   interior Hamiltonian is large; no unconditional stability is claimed.
3. split-policy: predict a midpoint value using N(W) and optimize quotes
   once more at the predicted midpoint. Freeze these quotes and the hazard
   over the nondiffusive substep. The resulting generator F_pi(V)=Q_pi V+r_pi
   is affine, with a controlled CTMC matrix Q_pi for positive linear news
   interpolation. The exact frozen-policy flow is the top block of
   exp(h [[Q_pi,r_pi],[0,0]]) [V;1]. It includes ordinary and stale fills,
   running risk, and both news types. The code uses affine uniformization
   rather than a dense full-state exponential: R>=2A+lambda+h(t),
   G(V)=V+F_pi(V)/R and the exponential flow is
   exp(-Rh) sum_{m>=0} (Rh)^m G^m(V)/m!. The Poisson tail is truncated
   below 1e-15; affine rewards can grow with m, so that is a Poisson
   probability bound rather than a rigorous absolute value error bound.
   Only tick quotes and positive linear news are supported in this mode.
   No claim is made that the frozen midpoint policy stays optimal over
   the entire substep.

For smooth autonomous fields, Strang splitting and midpoint substeps have
second-order consistency; midpoint freezing handles smooth time dependence.
Here the optimized field has active-set changes, so a global second-order
claim requires additional analysis. The local exact flows alone do not
make the full nonlinear controlled HJB closed form. The diffusion spectral
truncation and signed diffusion weights remain unchanged.

Run with final optional scheme argument, e.g.
```sh
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 spectral 5 linear mild
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 spectral 5 linear split-rk2
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 spectral 5 linear split-defect
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 spectral 5 linear split-policy
```
All split schemes require spectral diffusion and slab=1. The iteration
argument is not used to solve split substeps; the scheme uses no implicit
nonlinear iterations. The output separates optimized generator calls,
fixed-policy generator calls and exact ordinary-flow calls. Its old
implicit-residual field is zero by initialization for split methods and
does NOT measure splitting error.

### Matched benchmark

81 nodes, 100 time intervals, L=5, .005 quote step, linear news. All
times are single same-runtime JavaScript measurements. Surface differences
are measured at t=0 against the implicit spectral trapezoid solution,
not against an exact continuous HJB.

| Scheme | Initial value | Seconds | Optimized calls | Fixed policy calls | Max surface difference |
|---|---:|---:|---:|---:|---:|
| Implicit mild Anderson | .329157040563 | 18.088 | 829 | 0 | 0 |
| Split RK2 | .329168267613 | 5.494 | 206 | 0 | 2.92567e-5 |
| Split defect | .329172348735 | 5.935 | 206 | 0 | 1.08764e-4 |
| Split frozen policy | .329159261651 | 9.501 | 206 | 1118 | 1.43807e-5 |

At 41 nodes and the same resolution, RK2, defect and frozen-policy took
2.333, 2.445 and 4.359 s, giving midpoint values .328953225018,
.328957301096, and .328944132705 respectively (implicit reference
.328940235024 from earlier experiment).

### Time refinement and stability

81-node fixed-space results:

| Time intervals | Split RK2 | Split defect | Split frozen policy |
|---:|---:|---:|---:|
| 5 | instability | .352863225 | .315744779 |
| 10 | .332454011 | .332551633 | .330287482 |
| 20 | .329535439 | .329647307 | .329242483 |
| 50 | .329152105 | .329167654 | .329113967 |
| 100 | .329168268 | .329172349 | .329159262 |
| 200 | .329163263 | .329164298 | .329161054 |

The earlier implicit reference at 200 intervals is .329156387852.
The midpoint values are nonmonotonic; apparent agreement at a particular
resolution may reflect error cancellation. At 41 nodes, RK2/defect
converge toward similar values under refinement: 100 intervals
.328953225/.328957301, 200 .328946625/.328947655, 400
.328942380/.328942643. The gap shrinks roughly fourfold per doubling
in this range, but this is a between-method difference, not a proven
order against an exact solution.

The simplest split RK2 is fastest at the tested 100-interval resolution;
the frozen-policy exponential is closest to the implicit initial surface.
The exact interior-fill exponential by itself is not beneficial at this
calibration: it adds work and the residual cancels the unconstrained
field where quote constraints bind. It does not remove the need to
optimize the joint Hamiltonian. At very coarse steps, RK2 becomes unstable,
and the other two schemes can be substantially inaccurate. The practical
finding is that splitting off exact diffusion removes the need for
implicit nonlinear iteration at sufficiently fine time steps, while the
policy exponential provides an analytically tractable alternative for
the full nondiffusive controlled generator under frozen decisions.

No native NumPy comparison, matched-continuous-accuracy speed claim,
global splitting convergence proof, or common-environment policy
evaluation has been performed. The original solver and paper text are
unchanged by these experiments.

Recorded outputs: semi_analytic_splitting_41.json,
semi_analytic_splitting_time_41.json, semi_analytic_splitting_81.json,
semi_analytic_splitting_time_81.json, and semi_analytic_splitting_coarse_81.json.


## Event-driven policy switching: density and adaptive exponential propagation

For a finite spatial and quote grid, the backward Bellman ODE is
dU/dtau = max_pi (Q_pi(t) U + r_pi(t)), with the maximum rowwise.
A fixed policy is optimal in the intersection of the halfspaces
(H_pi-H_a)(t,U)>=0 for all states and competing actions. With frozen
hazard, this is a polyhedron and its affine evolution is exactly
exp(h augmented_Q_pi) applied to [U;1]. A switching boundary along that
trajectory is a root of a scalar matrix-exponential expression.
No general elementary root formula is known; time-dependent hazard
moves the boundaries and makes the fixed-policy flow time-ordered.

### Switch density in the full original calibration

Track the optimal bid and ask separately at every stored node of a
200-interval split-RK2 run (spectral diffusion, L=5, linear news,
quote spacing .005, both regimes, inventory [-5,5]). Disabled sides
are excluded, and quote-distance differences below 1e-10 are ignored.
These are observed endpoint differences, not exact counts of continuous
switching times; within-interval changes and reversals may be missed.
The diagnostic adds one optimization per observation.

| Probability nodes | Active sides | Intervals with changes / 200 | Total changed side observations | Pending | Completed | Midpoint q=0 pending |
|---:|---:|---:|---:|---:|---:|---:|
| 21 | 840 | 196 | 3086 | 2736 | 350 | 20 |
| 41 | 1640 | 200 | 6166 | 5480 | 686 | 20 |
| 81 | 3240 | 200 | 12320 | 10952 | 1368 | 20 |

At 81 nodes 2014 distinct sides change at least once and at most 204
sides change between a pair of observations. The number of changes
scales roughly with grid size in this experiment. This is unfavorable
for globally event-driven exact policy propagation: the full policy
configuration is much less persistent than a single representative quote.

### Autonomous switch probe

A separate finite-difference diagnostic starts from terminal payoff data,
freezes the hazard either at its t=1 value or at its peak t=.65 value,
and uses the full affine generator exponential under the initial
optimal policy. Sample elapsed times in increments .001 and bisect the
first detected bracket where the maximum optimality gap exceeds 1e-10.
At 81 nodes, the low-hazard probe crosses the tolerance at elapsed time
.0003330556, when a bid at p=.1875, q=4, pending changes from .075 to .080
(and its symmetric ask changes). The peak-hazard counterfactual from
terminal data crosses at .0000832093 (p=.05, q=-3 ask .065 to .070 and
its symmetric bid). The low-hazard t=1 probe is relevant to the terminal
condition; the peak probe is an autonomous test, NOT a trajectory
observed in the full time-dependent problem. Bisection isolates a
threshold crossing within a sampled bracket; it is not certified to
find the earliest zero-gap switch (transient crossings can be missed).
Bisection bracket width is not a guarantee of true switch-time accuracy.

### Adaptive policy exponentials on a monotone spatial discretization

Rather than switch whenever the optimal quote changes by one tick,
allow a small Hamiltonian deficit. Use the original uniform probability
finite-difference grid and positive linear news interpolation so the
full fixed-policy generator is a CTMC generator, including diffusion.
The compiled sparse operator separates time-independent transitions
and rewards from those proportional to scheduled hazard. Direct
comparison with the original generator at every policy refresh agrees
to within 4.8e-15 in the 81-node runs.

For fixed quotes and constant hazard, propagate the entire affine
generator by the Poisson uniformization series, truncated when the
remaining Poisson probability bound is below 1e-15. For variable hazard,
freeze it at the exact average on each candidate interval and compare
one exponential against two half exponentials. This is a time-ordering
error estimate, not an exact variable-hazard flow. Define regret
g(t,U;pi)=max_i [N_i(t,U)-F_pi,i(t,U)], which is nonnegative and has
units of objective per normalized time. Diffusion cancels. At midpoint
and endpoint of a candidate interval, check the sampled maximum gap and
the step-doubling error estimate (one-third of the difference in
infinity norm). Shrink on rejection and refresh the policy at each
accepted endpoint. Cap interval length at .08 and land on diagnostic
sample times. The algorithm is a sampled-gap adaptive policy method,
not certified event/root detection for the variable-hazard HJB.

For an exact policy value W(tau) under the monotone full generator
(with the same terminal data), comparison gives 0<=U*-W and
||U*-W||_infty <= integral g(t,W;pi) d tau. Indeed, the optimized Bellman
field is order-preserving under its flow and translation invariant;
W plus a scalar integral of g is a supersolution. With approximate
propagation, an additional absolute ODE residual term is needed and
the lower bound need not hold without exact policy evolution.
The reported Simpson-style sum of sampled gaps is a diagnostic, NOT a
certified integral/error bound; missed interior maxima and variable
hazard approximation remain. The spectral discretization has signed
weights and does not automatically inherit this comparison argument.

Commands (last two arguments are gap tolerance and estimated local
time-ordering error tolerance):
```sh
node semi_analytic_benchmark.mjs 21 1000 .005 mild-tick 1 anderson 1e-10 linear 5 linear fd-rk2
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 linear 5 linear event-policy .02 1e-5
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 linear 5 linear event-policy .05 1e-5
```
For event-policy, nt controls diagnostic capture tolerance, not the
adaptive step length. The programmatic trackSwitches and switchProbe
options generate the diagnostics described above.

| Nodes | Gap tolerance | Local tolerance | Accepted | Rejected | Optimized calls | Initial value | Seconds |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 21 | .005 | 1e-6 | 247 | 110 | 967 | .329284313 | 9.562 |
| 21 | .02 | 1e-5 | 102 | 45 | 402 | .329215354 | 4.307 |
| 21 | .05 | 1e-5 | 64 | 20 | 238 | .329113522 | 2.677 |
| 81 | .02 | 1e-5 | 121 | 47 | 463 | .329036010 | 24.762 |
| 81 | .05 | 1e-5 | 69 | 18 | 249 | .328954745 | 15.419 |

The 21-node same-grid 1000-step FD RK2 reference is .329307733766,
10.177 seconds, 2006 optimized calls. At gap .02/.05 the entire initial
surface differs by 2.94e-4/3.65e-4. The 81-node archived 4000-step FD
Euler reference is .329111751855; adaptive differences are 7.57e-5 and
1.57e-4 respectively. Both 81-node adaptive runs have the same 18 sampled
quote pairs as the earlier spectral split-RK2 reference; the latter has
different spatial discretization. It ran in 5.494 seconds (206 optimized
calls) at 100 intervals. Adaptive method costs 504/261 exponentials and
6977/4620 sparse uniformization terms, respectively. Timings are
single-run JS results, not a matched native or true-error comparison.

Conclusion: an exact event-driven finite-state solution is conditional
on a sequence of active policies and switching times; the latter are
not sparse in the full grid at this calibration. A relaxed adaptive
policy method works but is slower than our simple spectral split
midpoint solver at these tolerances and resolutions. The problem is not
the absence of an analytic frozen-policy flow, but the cost of locating
and updating many overlapping active regions, plus variable hazard.
No finite closed form of the full HJB, certified global switch detector,
or common-environment policy evaluation is established. The new
prototype is separate from the original Python solver.

Recorded outputs: semi_analytic_policy_switch_density.json,
semi_analytic_policy_switch_probe.json, semi_analytic_event_policy_initial.json,
semi_analytic_event_policy_21.json and semi_analytic_event_policy_81.json.


## One-shot hazard perturbation and analytical policy envelopes

Scale only the scheduled hazard by eta>=0, retaining unscheduled intensity,
the original augmented tick grid, both regimes, and all stale executions.
A fixed admissible policy pi may depend on physical time, p, inventory,
and regime, but must be held fixed while varying eta. The completed-event
value then has no eta dependence.

Let H(t,u)=integral_t^u h(s) ds, and let B_pi be the conditional expected
objective given no scheduled event. Let A_pi(u) be the conditional expected
objective given a scheduled event at u. In defining these payoffs, move the
scheduled component of the running risk cost to a charge at the event:
gamma*q_pre^2*rho_s^2*p_pre*(1-p_pre). The compensator identity equates
its expectation to the original integral of gamma*q^2*eta*h*rho_s^2*p(1-p)
while pending. This is essential: conditional expectations of the original
running cost without this rearrangement would themselves depend on eta.
Diffusion and unscheduled risk charges remain running costs. All conditional
payoffs are now independent of eta because the scheduled hazard is a
deterministic function of time.

The exact fixed-policy value in the continuous-time model is

    V_pi(eta) = exp(-eta H(t,T)) B_pi
              + integral_t^T eta h(u) exp(-eta H(t,u)) A_pi(u) du
              = B_pi + eta integral_t^T h(u) exp(-eta H(t,u))
                  [A_pi(u)-B_pi] du.

Thus dependence on eta is a finite-interval Laplace transform, not a new
nonlinear HJB. In particular the coefficient of eta^m, m>=1, about zero is

    C_m = (-1)^(m-1)/(m-1)! * integral_t^T h(u) H(t,u)^(m-1)
                                       [A_pi(u)-B_pi] du.

If |A_pi(u)-B_pi|<=M uniformly, |C_m|<=M H(t,T)^m/m!, giving an
entire fixed-policy extension in eta and an absolute truncation bound
M sum_{m>k} (|eta| H(t,T))^m/m!. Finite inventory, bounded rewards/rates
and bounded horizon provide such a bound for the conditional expected
payoffs here. This does not make the optimized value analytic globally.

At fixed policy and fixed eta, dependence on running risk coefficient gamma
is exactly affine: V_pi(eta,gamma)=R_pi(eta)-gamma K_pi(eta), holding
gamma_T fixed. K is the nonnegative expected integrated inventory variance.
The optimized value is convex and nonincreasing in gamma, as a supremum
of affine functions with nonpositive slopes; any fixed optimal policy at
an anchor supplies a global supporting affine lower bound.

### Discrete coefficient recursion and optimality

The implementation uses the original monotone uniform-p finite-difference
Euler discretization (not spectral diffusion). For frozen policy pi_i at
each backward step, the affine generator is Q0 V+r0 + eta*h_i*(Q1 V+r1),
where Q0 includes diffusion, ordinary fills and unscheduled news. Q1 is
the scheduled transition generator per unit intensity including stale
fills; r1 includes the associated expected risk cost and markout.
For anchor eta0 define T_i=I+dt*(Q0+eta0*h_i*Q1).
Then, expanding V=sum_m (eta-eta0)^m C_m,

    C_0^next = T_i C_0 + dt*(r0+eta0*h_i*r1)
    C_1^next = T_i C_1 + dt*h_i*(Q1 C_0+r1)
    C_m^next = T_i C_m + dt*h_i*Q1 C_(m-1), m>=2.

All coefficients have zero terminal data except C0, which has the original
terminal data. These are linear recurrences; the only nonlinear optimization
is calculating the anchor policy at each step. The resulting polynomial
is exact through its full degree <= nt for that fixed discrete policy,
not an exact evaluation of the continuous-time Laplace integral.
The completed regime coefficients m>=1 vanish identically (verified).
The compiled and original anchor updates agreed to about 3.4e-17.

For a finite quote grid and fixed time grid, there are finitely many
deterministic Markov policies. When Euler transitions are nonnegative
throughout the parameter range, the exact discrete optimal value at each
state is the maximum of their polynomials in eta (affine in gamma at fixed
eta). This is a finite piecewise-polynomial representation; enumerating
all policies is exponential in the number of state-time decisions and
is not a practical closed-form solution. The envelope of a subset gives
a lower bound if each policy is evaluated exactly. A truncated Taylor
polynomial by itself need not be a lower bound; subtract a valid
truncation bound or use direct fixed-policy evaluation. In continuous
time, the supremum over policies need not be analytic even though each
fixed-policy function is entire. These statements do not rely on a
claim that all optimal policies remain unique under perturbation.

### Numerical experiments

Reproduce from the simulation directory (Node.js):

```sh
node semi_analytic_benchmark.mjs 21 400 .005 mild-tick 1 anderson 1e-10 linear 5 linear mild .002 1e-7 '{"anchors":[0,0.5,1],"targets":[0,0.1,0.25,0.5,0.75,1,1.25,2],"order":12,"riskTargets":[0,0.5,1,2]}'
node semi_analytic_benchmark.mjs 41 400 .005 mild-tick 1 anderson 1e-10 linear 5 linear mild .002 1e-7 '{"anchors":[1],"targets":[0.95,0.99,1,1.01,1.05],"order":8,"riskTargets":[]}'
```

The experiments independently optimize every target, evaluate each frozen
anchor policy directly at every target, and compare with successive Taylor
orders. The target values are for the same discrete Euler grid, not the
continuum or the archived main calibration. The 21-node experiment takes
46.686 s including all solves and diagnostics; 41-node local experiment
32.844 s. These are not single-policy solver timings.

21 nodes, 400 time steps, .005 quote spacing, eta=1 target:
| Anchor eta0 | Direct fixed policy | Optimal | Policy loss | Order-12 midpoint series error vs fixed |
|---:|---:|---:|---:|---:|
| 0 | .201062151 | .329160181 | .128098031 | 6.945e-7 |
| .5 | .324430494 | .329160181 | .004729687 | 1.646e-11 |
| 1 | .329160181 | .329160181 | 0 | 0 |

The large failure of the eta=0 expansion is almost entirely policy
adaptation, not Taylor truncation. At eta=2 the eta=0 12th-order series
also has a .00504 midpoint truncation error, so 12 terms do not uniformly
suffice for arbitrarily large changes. A bank of exactly evaluated anchor
policies at eta=0,.5,1 improves coverage but retains midpoint losses
.0023431 at eta=.1, .0060857 at eta=.25, .0005992 at eta=.75,
.0003249 at eta=1.25, and .0033112 at eta=2.

41 nodes, 400 time steps, .005 quotes, expansion about eta0=1:
the midpoint coefficients C0..C4 are
.3290107952694, .0135800432641, -.0117046241613,
.00460718962870, -.000996563154179.

| Target eta | Reoptimized midpoint | Fixed anchor midpoint | Max policy loss across surface |
|---:|---:|---:|---:|
| .95 | .328322256377 | .328301949453 | 2.47054e-5 |
| .99 | .328874374942 | .328873819757 | 1.02849e-6 |
| 1 | .329010795269 | .329010795269 | roundoff |
| 1.01 | .329146193759 | .329145429837 | 8.30157e-7 |
| 1.05 | .329675011033 | .329661105514 | 1.84324e-5 |

Order eight matches the independently evaluated fixed-policy surface to
4e-16 at all five targets; the actual optimality error is many orders
larger. This is a useful local response approximation, not the Taylor
series of the globally reoptimized value beyond the anchor's active region.

At eta=1 and 21 nodes, the risk-scale g=gamma/.30 supporting affine
function is .329160181367-.019287226190*(g-1) at the midpoint, holding
terminal penalty fixed. At g=0,.5,2 the reoptimized values are .360195716,
.340643009,.313524389, versus affine .348447408,.338803794,.309872955.
All lie above the supporting line, as predicted.

The analysis isolates a globally convergent fixed-policy intensity
expansion and an exact envelope characterization of the discrete optimum.
It does not establish a practical finite closed form of the full optimal
HJB or a globally convergent optimal-value Taylor series. Future work could
construct a reusable bank of anchor policies with certified gap bounds
and evaluate its upper envelope using the stored coefficients, or exploit
the one-shot arrival-time conditional payoff as a reduced-order basis.
A true computational advantage requires amortizing the coefficient
construction across many parameter evaluations, which was not benchmarked.
No original Python or paper edits and no common-environment trading
evaluation were made.

Results: semi_analytic_perturbation_21.json and
semi_analytic_perturbation_local_41.json.


## Reduced-order analytical state and parameter representation

Fit the reoptimized value directly, not the frozen-policy envelope, using
the exact terminal lift G(p,q)=-.02 q^2 p(1-p) plus a tensor expansion in
normalized eta, risk scale g=gamma/.30, local time, probability and inventory.
Terminal risk is held fixed. Reference snapshots are produced by the
existing spectral split-RK2 solver with linear news, .005 augmented quote
distances, n probability nodes, and 100 time intervals. All 11 inventory
states are used; the inventory polynomial is evaluated only at integer
inventory states. Fit by separable least-squares QR with reorthogonalization
in the state/time dimensions and polynomial interpolation on the
rectangular parameter grid. No nonlinear policy reoptimization at query
time is required for value evaluation.

Use reflection symmetry V_s(t,p,q)=V_s(t,1-p,-q) to omit all odd joint
probability-inventory parity terms, and omit eta dependence for the
completed regime. These are exact model symmetries. Time panels [0,.2,.4,
.6,.8,1] use Chebyshev polynomials. Optional affine corrections match
shared boundary traces and enforce zero terminal residual. These
corrections ensure C0, not C1, time continuity. Polynomial coefficients
are learned from solved snapshots; this is a surrogate, not a derivation
of a finite closed-form optimal solution.

Probability basis alternatives:
- Global Chebyshev polynomials in 2p-1.
- Continuous piecewise polynomials: piecewise linear nodal hats plus
  compactly supported (1-z^2) T_m(z) bubbles on symmetric probability
  intervals. Reflected basis functions are paired to enforce parity.
- Sine basis adapted to the Doob transform: 1, 2p-1, and
  sin(m*pi*(logit(p)+L)/(2L))/cosh(logit(p)/2), m=1,...,pDegree-1.
  Set the sine residual to zero outside the finite logit domain.
  This approximates the terminal-lift residual, and shares the same
  finite-domain caveat as the spectral diffusion reference.

The packed coefficient count is panels*(etaDegree+2)*(riskDegree+1)*
(timeDegree+1)*number_of_parity_compatible_probability_inventory_pairs.
Compression ratios compare this scalar count with all raw training
snapshots including duplicated regime and symmetry information; they
are not compressed-file byte ratios. Fitting uses even time indices,
and optionally only even probability indices. Test parameter values
are independently reoptimized, not fitted. The first global-polynomial
run used validationStride=10 and therefore inadvertently sampled only
t=0,1 for its training-parameter diagnostics; its held-out parameter
diagnostics are valid. Later runs use stride=9, testing odd time nodes
at training parameters (plus both endpoints). Held-out parameter
diagnostics sample all multiples of 9 plus endpoints. Quote comparison
optimizes from reconstructed nodal values using the reference linear
news interpolation and augmented tick grid. Hamiltonian gap evaluates
the surrogate-greedy quote against the reference value, not the
surrogate value. This is a sampled local regret diagnostic, not a
certified error bound.

### State/time/intensity experiment

41 nodes, L=5, eta training [.5,.75,1,1.25,1.5], test
[.625,.875,1.125,1.375], risk scale fixed at 1. Selected held-out
parameter diagnostics:

| Basis | Probability functions | Inventory degree | Time degree | Coefficients | Nominal compression | Value RMSE | Max error | Quote match |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Global polynomial | 11 | 4 | 5 | 5040 | 90.38x | .0031154 | .0236067 | 87.846% |
| Global polynomial | 17 | 6 | 7 | 14400 | 31.63x | .0021412 | .0197181 | 96.757% |
| Global polynomial | 21 | 10 | 9 | 34800 | 13.09x | .0015122 | .0130948 | 98.487% |
| Sine, continuous time | 17 | 6 | 7 | 14400 | 31.63x | .00088018 | .00394918 | 98.140% |
| Piecewise quadratic | 17 | 6 | 7 | 14400 | 31.63x | .00179031 | .0155850 | 97.521% |
| Piecewise cubic | 25 | 8 | 7 | 27120 | 16.80x | .00099560 | .00662942 | 99.020% |

Global-polynomial and later basis results use different sampled time
indices, so small differences are not exact matched test comparisons.
The sine basis greatly improves value accuracy relative to the global
polynomial; piecewise cubic gives better quote fidelity in this test.

### Held-out probability test

81 nodes, same time panels, L=5, train intensities as above, held-out
eta=.625 and 1.375. Use only even probability indices (41 of 81 nodes)
and even time indices to fit. Validate at sampled times on all 81
nodes; report separate maximum error on excluded probability nodes.
Piecewise knots are 0, logistic(-3.75,-2.5,-1.25,0,1.25,2.5,3.75), 1.

| Basis | P functions | q degree | Coefficients | Compression | Test RMSE | Held-out p max error | Exact quote match | Within .005 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Piecewise cubic | 25 | 8 | 27120 | 33.18x | .00129742 | .0154803 | 99.176% | 99.979% |
| Piecewise quartic | 33 | 10 | 43680 | 20.60x | .000677895 | .00705634 | 99.592% | 99.988% |
| Sine | 31 | 8 | 33600 | 26.78x | .000274859 | .00231632 | 99.665% | 99.981% |

Sine mean/max sampled Hamiltonian gap are 1.983e-7 / 5.745e-4.
Initial neutral-midpoint max error over the two test intensities is
1.591e-4. Held-out p means omitted nodes of the same independently
computed numerical surface, not comparison with a true continuum
solution. The value reference itself has spectral truncation and
nonmonotonicity errors.

### Joint intensity and risk surrogate

41 nodes, sine P count 31, inventory degree 8, local time degree 7.
Train 3x3 parameter grid eta,g in {.75,1,1.25}, test three off-grid
parameter pairs. Here all probability nodes are used. 67,200 packed
coefficients vs 819,918 raw scalars (12.20x). Across held-out parameters
and sampled times/states: RMSE 1.48609e-4, max error .00139372,
initial surface max 5.24042e-4, initial midpoint max 1.07770e-4.
Exact quote match 99.7436%, within .005 99.9937%, quote RMSE .00180378
(rare discrete switches increase RMSE), mean/max sampled Hamiltonian
gap 3.697e-7 / .00267972.

Reintegrate the same split-RK2 evolution using only the policy chosen
from the surrogate at each midpoint, held fixed for both nondiffusive
RK2 stages. This tests the full-horizon policy rather than only
pointwise value approximation. Signed spectral diffusion and differing
stage policy timing prevent interpreting these values as rigorous
lower bounds or exact continuous-time policy performance.

| eta | g | Reference | Surrogate policy evaluation | Difference | Max initial surface difference |
|---:|---:|---:|---:|---:|---:|
| .875 | .875 | .329709252500 | .329709160098 | -9.24e-8 | 2.40e-7 |
| 1.125 | 1.125 | .328201010762 | .328197994083 | -3.017e-6 | 3.025e-6 |
| .875 | 1.125 | .324890784667 | .324887408814 | -3.376e-6 | 3.418e-6 |

The training/validation experiment took 44.591s (27.507s reference
solves). These are single JS timings. The tiny policy differences
relative to the raw value error indicate that approximation of
continuation differences is more important than fitting every absolute
value to high precision.

### Export and query

From simulation directory:
```sh
node semi_analytic_benchmark.mjs 41 100 .005 mild-tick 1 anderson 1e-10 spectral 5 linear mild .002 1e-7 null '{"trainEta":[0.75,1,1.25],"trainRisk":[0.75,1,1.25],"testParams":[[0.875,0.875],[1.125,1.125],[0.875,1.125]],"panels":[0,0.2,0.4,0.6,0.8,1],"configs":[{"pBasis":"sine","pDegree":30,"qDegree":8,"tDegree":7,"continuousTime":true}],"validationStride":9,"evaluatePolicy":true,"artifact":true}' > reduced_fit.json
```
The optional artifact packs only compatible coefficients, and the
standalone reduced_value.mjs evaluator consumes configs[0].model.
For example in Node ESM:

```js
import {readFileSync} from "node:fs";
import {prepareValue,quoteFromValue} from "./reduced_value.mjs";
const model=JSON.parse(readFileSync("reduced_fit.json","utf8")).configs[0].model;
const t=.5,eta=.875,g=.875;
const value=prepareValue(model,t,eta,g);
console.log(value(0,.5,0));
console.log(quoteFromValue(value,{s:0,p:.5,q:0,t,eta}));
```

prepareValue contracts time and parameter axes once, then evaluates
arbitrary p and discrete inventory without a solver. The standalone
evaluator currently supports sine models only. The smoke test uses
a smaller 21-node, 9600-coefficient exported model. Packed/unpacked
evaluation agrees exactly at the tested midpoint and symmetry holds
to 1.67e-16 at sampled off-grid states. 10,000 prepared point queries
took 64ms and 1000 preparations plus single queries took 145ms in
that single JS run. These are illustrative microbenchmarks, not
measurements for the larger model or native runtime guarantees.
quoteFromValue enumerates the reference augmented tick grid but
evaluates continuation directly at off-grid jump destinations, rather
than interpolating reconstructed grid values. The full quantitative
quote and policy comparisons above used the reference linear news
interpolation. Direct off-grid quotes were smoke-tested only; their
accuracy and full-horizon policy performance remain unverified.
No actual trained coefficient model is committed; regenerate/export
it with the command above. No edits to the original paper/Python
simulator, and no common-environment Monte Carlo test.

Recorded outputs: semi_analytic_reduced_basis_41.json,
semi_analytic_reduced_basis_local_41.json,
semi_analytic_reduced_basis_81_holdout.json,
semi_analytic_reduced_basis_joint_41.json,
semi_analytic_reduced_evaluator_smoke.json.


## Intrusive Galerkin coefficient evolution (no snapshot fitting)

In backward time tau=T-t, write the HJB as V'=D_full V+N(t,V).
Use the freely diffused terminal lift B(tau)=S_tau G, where S is the
finite-dimensional Doob sine semigroup (including affine endpoint
modes). This is exact for that finite spectral discretization, not for
the untruncated continuous-state diffusion. Retain the full terminal
lift, including its high probability modes, and represent the correction
as E a(tau), with a(0)=0. E contains the constant and affine probability
modes and M low Doob sine modes, tensorized with K=degree+1 discrete
orthonormal inventory polynomials. Odd joint reflection parity is
omitted. Separate both event regimes. The projection P is the left
inverse of E on its retained space: first subtract the affine endpoint
lift and apply the discrete sine transform in weighted log-odds
coordinates, then project inventory by discrete orthogonal products.
This is a modal/Petrov-Galerkin reduction on the full collocation grid.
It is not a continuum orthogonal Galerkin convergence theorem.

D_full E = -E diag(mu), where mu=0 for the two harmonic modes and
mu_m=alpha^2/2*((m*pi/(2L))^2+1/4) for sine modes. Since B'=D_full B,

    a' = -diag(mu) a + P N(T-tau,B(tau)+E a),
    a(0)=0.

In particular each coefficient obeys the exact reduced-system integral
equation a_j(tau)=integral_0^tau exp(-mu_j*(tau-u)) F_j(u,a(u)) du.
N remains the original joint optimized Hamiltonian; news is interpolated
linearly on the reference probability nodes, all bounded tick actions,
stale fills, risk, and hazard are retained. No reference snapshot is
used for coefficient construction. The reference solve is optional
and only used for validation. This still solves a nonlinear system
numerically, not a finite closed form.

Use exponential midpoint:
    a_half=exp(-h*mu/2)*a + phi(mu,h/2)*F(tau,a)
    a_next=exp(-h*mu)*a + phi(mu,h)*F(tau+h/2,a_half)
where phi(mu,h)=(1-exp(-mu*h))/mu, with phi(0,h)=h.
This is second-order consistent for smooth finite-dimensional fields;
active-set switches and truncation prevent a general second-order
convergence claim. The reference is spectral Strang split RK2, so
the error measured against it includes a difference in time integrators.
Each step requires two optimized Hamiltonian evaluations on the full
collocation grid plus reconstruction and projection; thus the prototype
has fewer unknowns but does not yet reduce the number of Hamiltonian
state evaluations. The implementation uses dense loops and is slower
than the reference. A genuinely reduced online solver would require
hyper-reduction or sparse quadrature/collocation.

### Direct spectral reduced system: results

L=5, 100 time intervals, quote spacing .005, eta=1, gamma=.30.
Number of active coefficients counts only joint even parity terms across
two regimes. The raw state counts include the reflection redundancy
of the reference. The freely propagated terminal lift is not counted
as an evolving coefficient. Diagnostics sample every tenth time step.

| Nodes | Sine modes | Inventory degree | Active coefficients | Initial value | Sampled value RMSE | Exact quote match | Solve seconds |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 41 | 8 | 2 | 30 | .331547046 | .00633142 | 63.402% | 2.827 |
| 41 | 16 | 4 | 90 | .322485775 | .00166672 | 87.524% | 3.000 |
| 41 | 24 | 6 | 182 | .327868695 | .000417955 | 97.768% | 3.199 |
| 41 | 32 | 8 | 306 | .328699630 | .000118389 | 99.598% | 3.430 |
| 81 | 24 | 6 | 182 | .327896822 | .000564587 | 97.370% | 6.444 |
| 81 | 32 | 8 | 306 | .328729793 | .000240933 | 99.346% | 7.138 |
| 81 | 48 | 10 | 550 | .329057576 | .000076322 | 99.877% | 8.158 |

41-node reference .328953225018 in 2.659s; 81-node reference
.329168267613 in 5.813s. All reduced solves use 200 optimized
Hamiltonian calls, excluding validation. At 81 nodes the 306-mode
initial surface max error is .000800049 and the 550-mode initial
surface max error .000161636. The latter matches all sampled quotes
within .005. For the 182/306/550 coefficient systems, re-evaluating
the full-horizon policy selected from the average of adjacent reduced
value endpoints at each midpoint yields initial objectives
.329142004004, .329166942867, .329168310207 respectively; differences
from the reference are -2.62636e-5, -1.32475e-6, +4.25941e-8.
Full initial-surface policy differences are 2.62636e-5, 4.64044e-6,
1.47941e-7. These are signed spectral policy evaluations using frozen
midpoint decisions, not rigorous lower bounds or Monte Carlo estimates.
A slight positive difference is consistent with different numerical
time/policy staging and signed weights. All timings single JS runs.

### Monotone finite-difference residual certificate

A separate uniform-p projected Euler implementation uses orthonormal
discrete probability polynomials of degree M+1 (M+2 basis functions)
and the same inventory basis, with static terminal lift. It projects
the entire FD Bellman field rather than treating diffusion diagonally.
This is a control experiment to obtain rigorous discrete comparison
bounds, not a claim about the signed spectral method.

Let T_i be the original full-grid monotone Euler Bellman map at step i,
and let u_i be the reconstructed reduced value. Define
    d_i = T_i(u_(i+1))-u_i.
Under the CFL condition, T_i is monotone and translation equivariant.
With exact terminal data, induction yields
    u_0 + sum_i min_j d_ij <= V*_0 <= u_0 + sum_i max_j d_ij
componentwise, and
    ||V*_0-u_0||_inf <= sum_i ||d_i||_inf.
This does not need an independent reference solution for its validity.
Bounds concern the discrete Euler model only, in exact arithmetic.

For the exactly re-evaluated discrete greedy policy pi chosen from the
reduced value, W_i=T_i^pi(W_(i+1)), the same argument gives
    0 <= V*_0-W_0 <= sum_i max_j [T_i(W_(i+1))-W_i]_j.
This is an a posteriori bound on objective loss of the actual policy,
not the absolute value surrogate. It requires full-grid policy
evaluation and Bellman gaps; not an inexpensive online certificate.
The reported values are numerical evaluations of exact-arithmetic
bounds, not interval-arithmetic certificates of floating-point error.

21 nodes, 400 Euler steps, eta=g=1, .005 quote spacing:
| Active coefficients | Initial value | Actual max initial value error | Residual bound | Re-evaluated policy midpoint | Policy gap bound |
|---:|---:|---:|---:|---:|---:|
| 50 | .323437216799 | .0107554984 | .0484395009 | .329021227558 | .00456948039 |
| 144 | .329115458883 | .0000969613 | .0125108165 | .329156568605 | .000209026787 |
| 232 (full symmetric) | .329160181367 | 3.22e-15 | 1.98e-12 | .329160181367 | not recorded |

Reference midpoint .3291601813666965. Full symmetric rank reproduces
the original solver to roundoff, confirming projection and evolution
implementation. For 144 coefficients the actual max policy loss is
3.613e-6; the gap certificate is conservative but ~60x tighter than
the absolute value residual bound. The one-sided value correction
interval for this rank is [-.0114239091,.0123794635].
Spectral defect sums are recorded only as diagnostics, as the signed
propagator is not a monotone Bellman map.

### Reproduce
```sh
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 spectral 5 linear mild .002 1e-7 null null '{"configs":[{"pModes":24,"qDegree":6},{"pModes":32,"qDegree":8},{"pModes":48,"qDegree":10}],"validationStride":10,"evaluatePolicy":true}'
node semi_analytic_benchmark.mjs 21 400 .005 mild-tick 1 anderson 1e-10 linear 5 linear mild .002 1e-7 null null '{"configs":[{"pModes":8,"qDegree":4},{"pModes":14,"qDegree":8},{"pModes":19,"qDegree":10}],"validationStride":40,"evaluatePolicy":true}'
```
Set reference:false and evaluatePolicy:false to solve and compute
the residual without running the full optimized reference. Reference
comparison statistics are then unavailable. No trained coefficient
file exported in this experiment. No original Python/paper edits or
common-environment Monte Carlo evaluation. Results recorded in
semi_analytic_galerkin_41.json, semi_analytic_galerkin_81.json,
semi_analytic_galerkin_fd_21.json and
semi_analytic_galerkin_certificates_21.json.
