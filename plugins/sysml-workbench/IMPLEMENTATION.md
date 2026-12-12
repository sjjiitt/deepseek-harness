# Satellite Internet SysML plugin

The first release adds an independent DSH bundle. The existing conversation model produces structured model drafts through registered tools; no second LLM channel or credential store is introduced. Graph results, ontology rules, draft input and validation diagnostics are model-visible tool results retained by DSH.

## Scope and acceptance

- Import a satellite Internet ontology and knowledge graph into the session workspace using immutable snapshots.
- Retrieve text seeds and related nodes through bounded graph traversal, returning typed edges, paths and sources.
- Generate editable SysML v2 text from parts, requirements, literal attributes, satisfaction links and dependencies. This is an explicitly bounded modeling subset, not a replacement for the complete SysML language.
- Check class membership, required attributes, relation endpoints, evidence and cardinality against the selected ontology.
- Invoke a configured OpenSysML executable for parser diagnostics; distinguish passed, failed, unavailable and error. Parser success is not engineering verification.
- Save immutable drafts and export only after a fresh parser pass and ontology pass. No overwriting of existing models or global profile configuration.
- Ship examples, a bundle, a local overlay recipe, domain/storage/real-registry tests and an owner-local recorded workflow output.

## Implementation sequence

1. Domain schemas, satellite examples, graph traversal and deterministic SysML generation, with failing then passing behavior tests.
2. Workspace-contained immutable storage and a cancellable parser adapter, with failure and tampering tests.
3. DSH tools and prompt guidance using existing registration APIs, with real registry lifecycle and workflow tests.
4. Build the bundle, run focused checks and a real parser smoke; document exact evidence and remaining host/API limits.

## Native workbench

The browser plugin registers into DSH's existing main panel and sidebar slots. A fixed-workspace, owner-only Remote service delegates to the same immutable storage, compiler, retrieval and parser used by conversation tools. Strict request and response codecs validate JSON at the transport. Version 0.3 separates saved documents, editable drafts, selection, view transforms and operation status. It introduces a canvas-centered workspace, topology-based diagram layout, selection-linked evidence and property editing, and draft review. [Redesign responsibilities and references](REDESIGN.md) own these details; [validation evidence](VALIDATION.md) distinguishes automated checks from live host acceptance.

## Compatibility and recovery

The bundle targets DSH 0.2.2-alpha.2. It changes no core package or Session type. Disposing its Cordis fiber unregisters its tools and prompt section. Removing the overlay disables it; workspace snapshots and exports remain available. Storage uses format version 1 and rejects incompatible records instead of guessing. Example performance values are hypotheses, not regulatory requirements or verified results.
