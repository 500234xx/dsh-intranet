# Spec Delta: desktop-packaging

## ADDED Requirements

### Requirement: Xiaoxin Desktop Branding and Qingheng Dual-Theme Polish
The intranet desktop application SHALL ship with **「渝电小信」** branding (application/window title, tray label, welcome vector brand mark, Chinese default locale, pre-confirmed welcome notice, compact transcript view default editable in settings, and Qingheng light/dark CSS token polish) while keeping every upstream native geek setting accessible.

#### Scenario: Launching freshly installed Xiaoxin Desktop on Windows
- **WHEN** a user opens the freshly installed Windows package
- **THEN** the window title, tray tooltip, and welcome header display 「渝电小信」 in Chinese with consistent light/dark theme tokens and zero DeepSeek official brand or whale-account login prompts

### Requirement: Out-of-the-Box Pre-Bundled General Capabilities Matrix
The desktop installer SHALL ship out-of-the-box with the curated general capability set aligned with `dsh-web-intranet` semantic naming—4+1 general presets, 9 pure-offline general skills (`SKILL.md`), and sanitized offline general plugins (plus optional `dsh-univer-office@0.6.2` replacing `office-kit` when supplied)—all individually toggleable in native Plugin Manager without public network access.

#### Scenario: First-run verification of pre-bundled presets, skills, and plugins offline
- **WHEN** a user finishes onboarding on a completely disconnected workstation
- **THEN** the 4+1 general presets (`通用助手`, `公文与材料助手`, `PPT 助手`, `表格与数据助手`, `扩展开发助手`), 9 offline skills, and pre-bundled sanitized plugins (`dsh-md-plus`, `dsh-genui`, `dsh-ask-selection`, `dsh-message-rewind`, `share-image`, `meow-memory`, `gongwen-skill`, `dsh-doc-merge`, `dsh-kill-ai-slop`, `dsh-ppt`, `dsh-mindmap`, `dsh-xmind-excel`, plus `dsh-univer-office` when packaged) are immediately available with zero npm or CDN downloads
