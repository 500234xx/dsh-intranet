# Spec Delta: airgap-pruning

## MODIFIED Requirements

### Requirement: Automated Zero Public Egress Assertion and Preserved Scope
The repository SHALL include an automated test asserting default configs, optional bundles, and desktop build outputs contain zero public egress hosts (`deepseeksvc.com`, `deepseek.com`, OTel, update origins) and omit public-only optional bundles (`liveshare`, `forge-bundle`, `plugin-market-bundle`, `personalized-recommendations`), while preserving all native desktop geek capabilities and settings.

#### Scenario: Automated egress assertion detects leaked public endpoint
- **WHEN** an upstream merge or local edit reintroduces a forbidden DeepSeek telemetry, search, account, update host, or public-only optional bundle into default configs or desktop build outputs
- **THEN** the automated egress assertion test fails loudly, names the offending file and token, and blocks acceptance

#### Scenario: Geek accesses native desktop capabilities offline
- **WHEN** a user opens the intranet desktop application in an air-gapped environment
- **THEN** local multi-workspace selection, Windows CUA bundle, local terminal, local browser tab, MCP `stdio`, scheduled tasks, `ptc-runtime`, `plugin-manager`, `PROTECTED_PLUGINS`, and all native model/shell/agent-loop/subagent/permission settings remain accessible
