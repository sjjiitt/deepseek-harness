---
kind: package-bundle
description: Retrieve satellite Internet evidence, generate SysML v2 drafts and check ontology rules in DSH conversations.
---

# Satellite Internet SysML workbench

English | [中文](README.zh.md)

## Summary

Use the AI in the current DSH conversation to turn requirements into editable SysML v2 drafts. This bundle supplies a satellite Internet example ontology, source-labelled graph retrieval, project-rule checks, OpenSysML validation and gated export. Native tool calls retain model inputs, retrieved evidence and results in the conversation.

## Contents

- [Capabilities](#capabilities)
- [Loading and installation](#loading-and-installation)
- [Workflow](#workflow)
- [Configuration](#configuration)
- [Development and verification](#development-and-verification)
- [Limitations and recovery](#limitations-and-recovery)

## Capabilities

| Tool | Result |
|---|---|
| `sysml_import_context` | Immutable ontology and graph snapshot identified by `contextId` |
| `sysml_context` | Ontology, model JSON schema, seeds, related nodes, edge paths and sources |
| `sysml_generate` | SysML compiled from the conversation-generated model, with separate ontology and parser reports |
| `sysml_validate` | Fresh checks of one `revisionId` |
| `sysml_read` | Stored source and fresh checks |
| `sysml_export` | New `.sysml` file and SHA-256 after both checks pass |

The example covers constellations, satellites, ground stations, gateways, user terminals, communication links and requirements. Rules check classes, required attributes, relation endpoints, evidence references, satisfaction direction and minimum distinct neighbours. Its 99.5% availability, 80 ms latency, 550 km altitude and 48 satellites are unapproved demonstration assumptions.

Retrieval ranks Chinese or Latin text seeds and traverses typed edges in both directions. Results retain edge-id paths and source text. Configuration bounds traversal depth and total returned nodes.

## Loading and installation

Requires Node ≥24.9 and DSH **0.2.2-alpha.2**, the tested host version. Starting the complete Web host also requires its own build artifacts; see [source setup](../../README.md#run-from-source).

Build from the repository root:

```powershell
pnpm --dir plugins/sysml-workbench run build
```

Create `plugins/sysml-workbench/local.overlay.yml`, replacing both paths with real absolute paths:

```yaml
- insert:
    - id: satellite-sysml
      name: 'D:/your-checkout/plugins/sysml-workbench/lib/index.js'
      config:
        workspaceRoot: 'D:/your-project'
        parserCli: 'D:/your-opensysml/sysml.exe'
```

Launch through the supported DSH profile:

```powershell
pnpm dsh web --patch ./plugins/sysml-workbench/local.overlay.yml
```

Alternatively, pack and install into a profile you select. Installation changes that profile:

```powershell
pnpm --dir plugins/sysml-workbench pack
pnpm dsh plugin --profile web add ./plugins/sysml-workbench/dsh-satellite-sysml-0.3.1.tgz
```

For an installed bundle, configure an existing absolute workspace directory and the parser in that profile's `cordis.patch.yml`:

```yaml
- id: satellite-sysml
  config:
    workspaceRoot: 'D:/your-project'
    parserCli: 'D:/your-opensysml/sysml.exe'
```

The workbench requires `workspaceRoot`. A patch replaces the complete config, so repeat any other settings you need to retain. OpenSysML is not redistributed. Without it, drafts remain available but parser status is `unavailable` and export is blocked.

## Workflow

Open a local project in DSH. Ask the conversation model to read `ontology.json`, `knowledge.json` and `model.json` from the bundled `examples` directory, import the ontology and graph, and retrieve evidence for satellite-to-ground link availability and latency. Ask it to use the returned model schema and source paths to generate a candidate, repair reported failures, then export and report the path, digest, evidence and remaining uncertainties.

`sysml_generate` receives model JSON authored by the current conversation; it does not invoke a hidden model. Supported generation is limited to packages, part usages, requirement usages, literal attributes, satisfaction links and dependencies. `sysml_context` returns the complete model JSON schema. Repairs create new versions; earlier drafts remain available.

The Satellite modeling sidebar entry opens a canvas-centered workbench: model navigation on the left, structure or requirement trace diagrams and SysML source in the center, a selection-driven properties/evidence/AI inspector on the right, and a collapsible problems panel below. Side panels collapse as available width decreases. ELK computes layered orthogonal layouts; pan, zoom and fit controls navigate the diagram. Directed edges retain model endpoints and display both the domain relation and its SysML mapping.

Load the example or import an ontology and knowledge graph, then select a revision. The explorer, canvas and problems share a selection; source declarations reveal that selection and support clicking back to an object. Property edits update a separate draft; draft review compares additions, changes and removals by stable ID with expandable before/after field values. Compilation creates a new immutable revision. Diagrams and source always represent the selected compiled revision. The evidence inspector resolves cited IDs to exact node content and sources; graph-enhanced search remains a separate action.

The AI inspector prepares a native DSH conversation with the requirement, workspace, ontology context, base revision and selected object while retaining existing conversation input. Select a model and send it, then return to refresh and inspect generated revisions. Loading the example and local compilation do not invoke AI. The plugin introduces no separate model service or credential configuration.

The complete workflow has also been exercised with the existing OpenCode Go provider and `deepseek-v4.1-flash`, including real graph retrieval, model generation, validation, export and UI revision review. See [the real AI validation record](REAL-AI-VALIDATION.md) for model IDs, output digest, usage and limitations.

The workbench requires an existing absolute `workspaceRoot`; UI operations and tools share it. The Remote service accepts only the Host owner. Switching revisions or contexts retains uncompiled drafts by context and base revision. View changes retain selection and diagram transforms. Revalidation preserves edits, and failed operations retain the model. Uncompiled drafts live only for the current plugin lifetime: compile before browser reload, then recover from the durable revision catalog. Export targets the selected compiled revision; edits to exported files do not update the model. Diagrams support inspection and property editing, not drag-and-drop SysML element creation.

## Configuration

| Field | Default | Purpose |
|---|---|---|
| `workspaceRoot` | Empty | Tools default to the Agent directory; the workbench requires an existing absolute local directory |
| `parserCli` | Empty | Absolute OpenSysML executable path; empty means unavailable |
| `parserTimeoutMs` | 30000 | One engine invocation deadline |
| `maxBytes` | 2000000 | Bound for each document, source file and combined engine output |
| `maxNodes` / `maxEdges` | 5000 / 20000 | Graph size bounds |
| `maxElements` | 500 | Model element bound |
| `retrievalLimit` / `retrievalHops` | 20 / 2 | Default node count and traversal depth |
| `maxRetrievalLimit` / `maxRetrievalHops` | 100 / 4 | Caller-selectable maxima |
| `promptOrder` | 650 | Modeling guidance order |
| `uiHistoryLimit` / `uiScanLimit` | 50 / 5000 | Returned context/revision limits and scanned directory entry bound |

Nonempty paths must be absolute. Counts and deadlines are positive integers; hops may be zero. Retrieval defaults cannot exceed their maxima. The plugin validates settings at load time.

## Development and verification

From the repository root:

```powershell
pnpm --dir plugins/sysml-workbench run build
node node_modules/vitest/vitest.mjs run --config plugins/sysml-workbench/vitest.config.ts
pnpm --dir plugins/sysml-workbench run typecheck
```

The build script uses the repository tsdown CLI so it shares the same builder instance as the client preset; develop the plugin inside this repository. The browser output is one factory, keeping CommonJS helpers out of unregistered shared chunks. The built-entry and real-engine checks require a build first. Set `SYSML_PARSER_CLI` to an OpenSysML executable and run the same tests. Without this variable the real-engine case explicitly skips. `tests/workflow.spec.ts` drives the production AgentLoop with deterministic model responses and checks session reconstruction; it is not live model API acceptance.

Tests retain their files in ignored `.test-data`. They do not delete fixtures, snapshots or staging files under this workspace's no-delete rule. [REDESIGN.md](REDESIGN.md) documents responsibilities, layout references and recovery; [VALIDATION.md](VALIDATION.md) records actual acceptance results.

## Limitations and recovery

The ontology is a project JSON rule set, not a complete OWL reasoner or SHACL engine. Rules check attribute presence, not units, numeric ranges, link budgets, orbital coverage or performance constraints. Existing evidence ids do not establish source authenticity. Satisfaction links express design intent, not completed verification. Parser `passed` means the current parsing and reference checks passed.

Only local workspaces and a local parser are supported, not SSH filesystems. Retrieval uses terms and graph traversal, without embeddings or a vector database. ELK currently computes on the browser main thread rather than a background Worker. The adapter was exercised with OpenSysML 0.10.0 and rejects incompatible report formats.

Workspace `.satellite-sysml` files use content digests. Reads verify those digests; export rechecks the exact bytes sent to the parser. Storage directories and files reject symbolic links. Complete staging files are published through exclusive hard links, requiring filesystem hard-link support. Failed writes do not publish a final path. Retained `.pending-*` recovery files may be incomplete and are never loaded as versions. Different existing bytes are never replaced.

Remove the overlay or disable the bundle to stop loading it. Fiber disposal unregisters tools and prompt guidance while preserving workspace data. Storage format is version 1; unknown versions are rejected. The bundle changes no DSH core package, global configuration, Session format or existing SDA data.

## Dev Note

None.
