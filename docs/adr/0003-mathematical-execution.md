# ADR 0003: Python mathematical capability layer and reviewed backends

Status: accepted for incremental development.

## Decision

Use Python as the single mathematical discovery and runtime backend-selection boundary. The mathematics package is independent of the domain, application, storage, external providers and host UI. Existing native C++ algorithms are not rewritten simply to change languages. Prefer the standard library for small exact/domain-specific calculations and reviewed mature libraries for numerical or symbolic problems. Use C/C++ for specialized geometry, optimized loops and interoperability when justified by measured performance or engineering requirements.

The authoritative manifest in i2p_math/registry/algorithms.json records stable algorithm IDs, versions, input fields, knowledge links (derived from the catalog), native operation, transport, adapter and fallback policy. Knowledge remains separately classified in nine source categories with a generated index. All 30 knowledge records are moved unchanged. Python contracts reject nonfinite, wrong-typed and out-of-domain values. Units and presentation precision are separate from calculation precision and physical tolerance.

The execution service owns backend selection and calls only manifest-registered native operations. The native adapter resolves a packaged/repository executable or explicit operator I2P_NATIVE_KERNEL path, verifies the reviewed version and SHA256 before/after execution, limits message and argument sizes and enforces per-process timeouts. No dynamic expressions, arbitrary shell commands or provider calls. The local reviewed binary is trusted software, not a sandbox. Python's stdio wrapper uses bounded JSON; native temporary streams avoid unlimited in-memory capture. POSIX cancellation attempts to terminate an executing child; full process-tree cancellation on all operating systems is not yet verified.

## Compatibility boundary

- All 17 existing algorithm IDs, version 1.0.0, result shapes, native 0.5.0 and public tools remain unchanged.
- All seventeen algorithms have Python-owned interfaces. Fourteen prefer C++ and have standard-library fallbacks, two require C++ (dense solve, vector metrics), and full cabinet reference fitting is Python-only.
- Remove the superseded JavaScript registry implementations, native codecs and mathematical facades. Retain only host transport, input shape checks and offline browser suggestions. Explicit standard-library verification uses a private typed operation rather than an alternate public calculation route. Archived evidence is revalidated against the registered math; a mismatch requires regeneration rather than rewriting stored bytes.
- Native-preferred algorithms keep their existing preference to avoid numerical drift in new revisions. Python fallback is recorded as python_stdlib. Missing native-required algorithms or strict I2P_REQUIRE_NATIVE mode block execution. A failed/changed/mismatched native binary never triggers fallback. Cabinet geometry and face contacts retain exact historical parity checks; stored revision bytes are not changed.
- No changes to the physical measurement or production-release scope.

## Scientific libraries

NumPy, SciPy and SymPy are listed as optional metadata only. Their functions are not registered or imported by the execution service. Do not force dependencies into the basic installation. Select an actual engineering use case, review the official algorithms and license, pin and lock applicable package versions, specify units/domain/error and independent tests, then enable a typed algorithm. No automatic installation or backend switching at runtime. Consider pybind11 or another reviewed in-process bridge only if benchmarked subprocess overhead warrants it.

## Verification

Test registry coverage and immutable knowledge IDs, standard-library results and error domains, numeric display precision, missing and invalid native handling, installed-wheel data availability, historical result parity and native-required execution. CI runs the host math regression once before building the C++ binary, and again with the native kernel required. Keep the existing real CAD integration and revision/receipt checks. Scientific-library and cross-platform performance qualification remain future work.
