# Satellite modeling workbench redesign

## Product workflow

The workbench supports selecting an ontology context, exploring a compiled SysML model, inspecting evidence and constraints, preparing a native DSH AI request, reviewing a structured draft, and compiling a new immutable revision. The central model remains visible while navigation and contextual tools change. Compilation and validation do not approve engineering requirements or verify physical performance.

## References and application

| Official reference | Practice adopted here |
| --- | --- |
| [Syside diagram views](https://docs.sensmetry.com/extension/diagram-views/using-diagrams/) | Model-focused diagrams, pan/zoom/fit, linked selection and source inspection, retained content on failure |
| [Sirius modeling projects](https://eclipse.dev/sirius/doc/user/general/Modeling%20Project.html) | Semantic model data stays separate from diagram representation and selection |
| [VS Code custom layout](https://code.visualstudio.com/docs/configure/custom-layout) | Central editing area, collapsible navigation and contextual inspector, bottom problems panel |
| [ELK layered layout](https://eclipse.dev/elk/reference/algorithms/org-eclipse-elk-layered.html) | Topology-derived placement and orthogonal directed edges |

Panel widths, visual styling, and the satellite workflow are project decisions. The workbench follows DSH typography, colors, primitives, localization, and native navigation rather than embedding another application shell.

## Responsibilities

```text
DSH tools and owner-only Remote
             │
     Workbench application service
       ├─ ontology + graph retrieval
       ├─ deterministic SysML compiler
       ├─ OpenSysML parser adapter
       └─ immutable context/revision storage
             │
     Browser controller
       ├─ selected document and catalog
       ├─ drafts keyed by context and base revision
       ├─ request lifetime and stale-response exclusion
       └─ shared selection and diagram viewport
             │
     Model explorer · Canvas · Inspector · Problems · Draft review
```

The canonical `Model` continues to own elements and relations. ELK coordinates and viewport transforms never change model data or revision digests. The current schema has no composition hierarchy; the explorer groups types and never invents containment. Structure and requirement trace diagrams are projections of the same compiled model. Relation arrows preserve source and target, and labels distinguish domain relation types from their SysML mapping.

The document is an immutable selected revision. The draft carries its context, base revision, baseline text, edited text, and edit version. Switching documents preserves drafts by key. A late read, validation, search, or evidence response must not replace a newer selection. A successful compile can select the new revision while retaining edits made after compilation started. Export always targets the selected compiled revision and performs fresh ontology and syntax validation.

Evidence lookup by cited node ID is separate from graph-enhanced text search. Both operate within an explicit context. Exact lookup returns node content, source, associated edges, and missing IDs. Search retains seed and graph-path information. AI preparation carries the workspace, ontology context, selected revision, selected object, and the user's request into a native DSH conversation draft; it does not silently send a model request.

## Layout and acceptance

The page fills the available viewport. A compact document bar and view toolbar sit above the canvas. Navigation and inspector panels collapse as width decreases so the model keeps at least half of the plugin width on desktop; narrow windows open one auxiliary panel at a time. Diagnostics stay in a bottom drawer. No large marketing heading or KPI cards compete with the model.

- Check draft restoration, edits during compilation, independent operations, and stale-response exclusion with controller tests.
- Check exact evidence reads, unknown IDs, and context isolation through the real service and immutable data store.
- Check layout coordinates, source-to-target arrows, and view projections without mutating the model.
- Check linked selection, problem navigation, editable properties, draft differences, and native AI handoff with component and live browser interactions.
- Inspect actual screenshots in light/dark themes and narrow widths; verify canvas geometry and legible labels in the running DSH profile.
- Build Host and Client, run focused tests including real OpenSysML, then run the repository build check against the produced artifacts.

## Compatibility and recovery

Version 0.3 retains format 1 snapshots, the six conversation tools, the profile overlay, and owner-only service access. No core DSH or Session types change. The previous plugin source and package are retained under `.artifacts/sysml-redesign/previous-20261101`; the 0.2 package remains alongside the new package. Switching the profile overlay back to the prior package restores its UI while preserving all existing workspace snapshots and exports.
