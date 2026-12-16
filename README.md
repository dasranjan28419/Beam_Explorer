# Beam Explorer

**[Open Beam Explorer](https://dasranjan28419.github.io/Beam_Explorer/)**

An interactive cantilever beam explorer for learning how geometry, material,
and loading affect deformation, internal forces, and stress. Calculations run
entirely in JavaScript inside a Web Worker, keeping the interface responsive.
No calculation server, Python runtime, or installation is needed to use the site.

## Explore the app

- Eight learning lessons, from meeting the beam to stress contours, plus lesson 8
  for printable reports with Save as PDF.
- Explore mode with open access, and Challenge mode with tasks that unlock levels.
- Linear beam and nonlinear rod results, including shear, moment, axial force,
  deflection, Mohr's circles, and normal, shear, and von Mises stress maps.
- Sections 5–7 share load type, load size and all four load values, so comparisons
  use identical physical loading. Everyday and Large bends are available in each.
- Sections 4–7 show the rod as solid and simple theory as shaded at true scale.
  Section 7 colors the solid rod using the rod stress results.
- Nine cross-sections, editable dimensions, annotated section drawings, and legends.
- Calculated or custom second moment of area.
- Advanced expressions for spatially varying inertia `I(x)` and loading `w(x)`.
  Use calculated I to keep stiffness constant while varying the load.
- SI, Imperial, and CGS display units, eight themes, view controls, and zoom.
- Built-in documentation and a guided introduction.

Advanced mode darkens only the controls beneath the visualizer. Theme preferences
and challenge progress are stored locally in your browser.

## Run locally

Serve this repository with any static HTTP server. For example:

```sh
python3 -m http.server 8001 --bind 127.0.0.1
```

Open **http://localhost:8001**. Here Python only serves files; all calculations
still run in the browser. Do not open `index.html` with `file://`, because
browsers restrict loading Web Workers from local file URLs.

The app is suitable for GitHub Pages or another static host, including hosting
under a repository subdirectory: its local asset and worker paths are relative.
Three.js and the Inter font load from HTTPS CDNs and require internet access.

## Calculations

All geometry and physics use SI internally. Display units are converted at the
interface. Positive transverse loading acts downward; distance is measured from
the wall. Spatial expressions reverse their coordinate at the boundary to the
rod solver, which integrates from the free end.

The nonlinear solver uses adaptive Dormand–Prince RK5(4) integration, quartic
dense output, relative tolerance `1e-3`, absolute tolerance `1e-6`, and 200 samples.
Linear curves use 101 samples; variable-property and section-profile integrations
use 2001 samples; stress maps use a 51 × 41 grid.

Expressions support `x`, `L`, `pi`, `e`, arithmetic, powers (`^` or `**`),
comparisons, and `sin`, `cos`, `tan`, `exp`, `log`, `sqrt`, `abs`, `where`,
`minimum`, and `maximum`. A bounded parser interprets expressions without
executing user-supplied JavaScript. Inertia must stay positive and finite.

These educational models are intended for studying beam behavior. They do not
include material failure, plasticity, or a general structural design assessment.

## Verification

The JavaScript engine was compared with the original Python engine across
**487 cases and 2,277,401 numerical values, with zero comparison failures**.
Cases cover all lessons and cross-sections, materials and load types, signed
and large loads, custom inertia, variable properties, expression unit systems,
random configurations, unloaded beams, and invalid inputs.

Curves are returned to six significant digits and stress maps to five. Comparison
tolerances allow one final displayed digit: `1.1e-5` relative for curves and
`1.1e-4` for stress maps, with separate near-zero tolerances. See
[verification_report.json](verification_report.json) for the recorded results.
Agreement was established for the tested cases; this does not prove correctness
for every possible input or expression.

Run the standalone JavaScript checks with Node.js:

```sh
node test_calculations.js
node test_worker_client.js
node test_report.js
node test_report_ui.js
node test_navigation_controls.js
node test_shared_loads.js
node test_visualizer_models.js
node test_inertia_controls.js
node test_section_dimensions.js
node test_learning_progress.js
node test_themes.js
node test_plot_layout.js
```

The original Python comparison harness stays in the parent development project
and is excluded from this standalone repository. Node checks cover calculations, worker transport and UI behavior. The report
overlay has also been checked in Chrome, including preview loading, Close/Escape,
the report print target and PDF generation.

## Source layout

| File | Purpose |
| --- | --- |
| `index.html`, `app.js` | Interface, visualization, lessons, controls, and documentation |
| `report.js`, `report_ui.js` | Printable report and modal preview with loading indicator |
| `worker_client.js` | Promise bridge and worker recovery |
| `calculation_worker.js` | Worker request handling |
| `beam_model.js` | Beam, rod, geometry, and stress calculations |
| `numerics.js` | Adaptive RK5(4) integration with dense output |
| `expressions.js` | Bounded arithmetic expression parser |
| `geometry.js`, `config.js` | Section formulas, materials, menus, and unit factors |
| `themes.js`, `learning_progress.js` | Themes and learning progression |
| `test_*.js`, `verify_worker.js` | Development checks and worker test adapter |

This browser edition was developed from the web interface and calculation models
in [beam_analysis_gui](https://github.com/dasranjan28419/beam_analysis_gui).
It is published separately so the original Python-backed app remains independent.

## Update a GitHub Pages deployment

After committing changes in this standalone repository:

```sh
git add .
git commit -m "Describe the update"
git push origin main
```

GitHub Pages rebuilds the site from the `main` branch root. Check the repository's
Pages settings for deployment status and the published address.

## Printable reports

Open **8 · Create report** to show a full-window report overlay, then choose
**Generate report**. The app stays visible behind a faded backdrop. An activity
bar and elapsed time remain visible while the report is calculated and rendered.
The report begins with the current beam view beside a dimensioned drawing of the
chosen cross-section. The preview contains the active lesson's beam and physical loads, units, section
dimensions, spatial expressions when enabled, result tables and sequential plots
for both theories. Mohr circles, stress elements, section-height plots and each
stress contour appear as matching pairs, with shared Mohr axes and contour color
scales. Each plot lists its maximum and position, including the signed value at
maximum magnitude. Detailed tables follow all plots at the end. Extrema refer to
the calculation samples, with analytical stress limits for Mohr circles.
Once ready, choose **Print / Save as PDF** at the top right.
If the rod solver cannot converge, the report records its message and includes
the simple theory results. Closing the overlay preserves the analysis, loads,
lesson and selected plots. Escape also closes the overlay.
