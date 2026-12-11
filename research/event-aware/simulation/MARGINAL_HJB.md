# Marginal inventory HJB

Let m_q=V(q+1)-V(q), q=-5,...,4, C=mean_q V(q). The uncontrolled probability/regime generator L commutes with inventory differences and averages. Let B_q and A_q be the jointly optimized bid and ask Hamiltonians on the edge q->q+1 and q+1->q respectively. B_q uses m_q at the current state and downward news destinations; A_q uses their negatives at the current state and upward destinations. Unavailable edges contribute zero. In backward time:

    m'_q = L m_q - gamma*(2q+1)*c_s + B_(q+1)-B_q + A_q-A_(q-1)
    C' = L C + mean_q [B_q + A_(q-1) - gamma*q^2*c_s].

Terminal m_q=-gamma_T*(2q+1)*p*(1-p). Recover V(-5)=C-sum_e (10-e)*m_e/11, e=0,...,9, and cumulatively sum edges. C is optional for quoting. All original constraints and stale fills remain.

With positive jump interpolation, the marginal nondiffusive field is cooperative. B is a maximum of affine functions increasing in its edge arguments, A is increasing in their negatives. Neighboring edges occur as +B_(q+1) and -A_(q-1). For the same edge at another probability/regime the uncontrolled downward (upward) jump coefficient r is offset by at most r from -B_q (+A_q). Thus off-diagonal dependencies remain nondecreasing, including ties. Monotone FD diffusion preserves this property; signed spectral diffusion need not.

The exact continuous-model risk shift M_q=m_q+gamma*(2q+1)*p*(1-p) removes the explicit risk forcing since L[p(1-p)]=-c_s. The fluxes must still use the original m. Linear jump interpolation generally requires a discrete second-moment correction. This shift was not benchmarked.

For unconstrained ordinary fills alone, R_q=exp(k*m_q) satisfies R'_q=(A/e)*R_q*(R_(q+1)+1/R_q-R_q-1/R_(q-1)), omitting nonexistent boundary terms. This is the ratio representation of the linear inventory matrix exponential. It does not linearize full diffusion, constraints or stale fills.

## Matched tests

| Nodes | Steps | Scheme | Max sampled edge error | Quote match | Marginal s | Reference s |
|---:|---:|---|---:|---:|---:|---:|
|41|100|Spectral + average|9.21e-16|100%|2.665|2.495|
|81|100|Spectral quote only|1.24e-15|100%|5.610|5.495|
|21|400|FD Euler + average|2.56e-16|100%|2.189|2.304|

Reconstructed full values at 41 and 21 nodes agree to 1.67e-15 and 5e-16. No reconstructed value evaluated at 81 nodes (zero maxValueError is an initialization, not measurement). Sampled off-diagonal difference quotients: 100737 spectral nondiffusive and 52794 FD full, none below -1e-8. Minimum -8.88e-11 consistent with roundoff.

## Inventory polynomial projection

Project the marginal field at every stage onto discrete orthonormal inventory polynomials. No fitting. All edges are still evaluated and nodal values stored; coefficient counts are independent representation sizes, not actual storage. No probability or symmetry compression here.

81 nodes, 100 steps, spectral L=5, .005 quote spacing:
|Degree|Coefficients|Exact quote match|Policy objective|Difference from reference|
|---:|---:|---:|---:|---:|
|1|324|59.841%|.328929100|-2.39168e-4|
|3|648|87.002%|.328972131|-1.96136e-4|
|5|972|98.013%|.329136133|-3.21345e-5|
|7|1296|99.844%|.329166774|-1.49385e-6|

Reference .329168267613. Policy evaluation uses frozen midpoint quotes derived from adjacent-time averaged marginals and spectral split RK2. Signed diffusion and stage differences preclude a rigorous lower bound.

21 nodes, 400 steps, monotone FD:
|Degree|Quote match|Midpoint policy loss|Full-grid policy gap bound|
|---:|---:|---:|---:|
|1|60.488%|2.33821e-4|.01954239|
|5|97.528%|2.97477e-5|.000879663|
|7|99.796%|3.82076e-6|.0000442504|

The bound sums maximum discrete Bellman deficits along the exactly re-evaluated policy. It applies in exact arithmetic to the discrete monotone problem only.

Run from simulation directory:
```sh
node semi_analytic_benchmark.mjs 81 100 .005 mild-tick 1 anderson 1e-10 spectral 5 linear mild .002 1e-7 null null null '{"orders":[1,3,5,7],"checkMonotone":false,"includeAverage":false}'
node semi_analytic_benchmark.mjs 21 400 .005 mild-tick 1 anderson 1e-10 linear 5 linear mild .002 1e-7 null null null '{"orders":[1,5,7],"checkMonotone":true,"includeAverage":true}'
```
Results: semi_analytic_marginal_41.json, semi_analytic_marginal_81.json, semi_analytic_marginal_fd_21.json. No original Python/paper edits or Monte Carlo evaluation. No meaningful speedup at full rank. A separate mixed-norm marginal residual certificate was not implemented.
