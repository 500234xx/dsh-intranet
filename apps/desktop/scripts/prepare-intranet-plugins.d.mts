/** Build-time curated offline intranet plugin staging and egress-sanitization declarations. */

export declare const CURATED_INTRANET_PLUGINS: readonly string[]
export declare const UNIVER_OFFICE_PLUGIN_ID: string
export declare const REPLACED_UPSTREAM_OFFICE_PLUGIN: string
export declare const FORBIDDEN_PLUGIN_SIGNATURES: ReadonlyArray<{ readonly name: string; readonly pattern: RegExp }>

export interface StagedPluginEntry {
  readonly id: string
  readonly kind: 'directory' | 'tarball'
  readonly artifact: string
}

export interface IntranetPluginsManifest {
  readonly generatedAt: string
  readonly sourceDir: string | null
  readonly univerOfficeEnabled: boolean
  readonly replacesUpstreamPlugins: readonly string[]
  readonly disabledOptional: readonly string[]
  readonly staged: readonly StagedPluginEntry[]
  readonly missing: readonly string[]
}

/**
 * Scan a staged plugin directory for forbidden public-egress or telemetry signatures.
 * @param directory Staged plugin directory path.
 * @returns Detected violations (empty when clean).
 */
export function scanPluginDirectoryForEgress(directory: string): Array<{ readonly file: string; readonly signature: string }>

/**
 * Stage curated sanitized offline plugins into `outputDir` and write `intranet-plugins-manifest.json`.
 * @param options Assembly options.
 * @returns Written manifest object.
 */
export function prepareIntranetPlugins(options: {
  readonly sourceDir?: string
  readonly outputDir: string
  readonly enableUniverOffice?: boolean
  readonly requireAll?: boolean
}): IntranetPluginsManifest
