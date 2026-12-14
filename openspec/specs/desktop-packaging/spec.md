# Windows Desktop Packaging & Intranet Documentation Specification

## Purpose

定义 DSH 企业内网桌面版未签名 Windows 安装包 GitHub Actions CI 构建、完全断网启动可用性、仓库零密钥/真实内网 IP 安全边界，以及维护文档与上游合并指南的行为契约（对应 GitHub Issue `#7`）。

## Requirements

### Requirement: Unsigned Windows Installer CI Workflow
The repository SHALL provide a GitHub Actions workflow running on a Windows runner that builds an unsigned Windows installer without requiring code-signing certificates or public update origins and uploads the installer as a downloadable workflow artifact.

#### Scenario: Triggering Windows unsigned installer build in CI
- **WHEN** a maintainer triggers the intranet Windows packaging workflow in GitHub Actions
- **THEN** the workflow completes without signing secrets or public update endpoints and publishes the unsigned Windows installer artifact

### Requirement: Air-Gapped Startup, Zero Secrets, and Maintenance Ledger
The packaged Windows installer SHALL launch without fatal errors in a disconnected or intranet-only network, the repository SHALL contain zero API keys, tokens, real intranet IP addresses, or personal machine absolute paths, and `docs/intranet/README.md` SHALL document modified files, upstream merge steps, model and `Authorization` configuration, external offline plugin installation, and build instructions.

#### Scenario: Running repository hygiene check before commit
- **WHEN** a developer executes `python3 tools/intranet-check.py --strict`
- **THEN** the gate verifies zero secrets/private IPs/personal paths, valid relative links, upstream documentation gate compatibility, OpenSpec spec validity, and presence of required intranet maintenance docs
