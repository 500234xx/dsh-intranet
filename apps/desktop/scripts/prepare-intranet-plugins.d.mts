/** Build-time curated offline intranet plugin staging and egress-sanitization declarations. */

export declare const CURATED_INTRANET_PLUGINS: readonly string[]
export declare const UNIVER_OFFICE_PLUGIN_ID: string
export declare const REPLACED_UPSTREAM_OFFICE_PLUGIN: string
export declare const FORBIDDEN_PLUGIN_SIGNATURES: ReadonlyArray<{ readonly name: string; readonly pattern: RegExp }>

export interface CuratedCommunityPluginSpec {
  readonly id: string
  readonly npmName: string
  readonly version: string
  readonly license?: string
  readonly title: string
  readonly description: string
  readonly defaultEnabled: boolean
  readonly optionalFeature?: string
  readonly conflictsResolved?: readonly string[]
  readonly dropDependencies?: readonly string[]
  readonly sanitize?: readonly string[]
}

export interface CuratedOfficialBundleSpec {
  readonly id: string
  readonly npmName: string
  readonly version: string
  readonly title: string
  readonly description: string
  readonly defaultEnabled: boolean
}

export interface CuratedIntranetPluginsSpec {
  readonly schemaVersion: number
  readonly officialOptionalBundles?: readonly CuratedOfficialBundleSpec[]
  readonly communityPlugins: readonly CuratedCommunityPluginSpec[]
}

export interface StagedPluginEntry {
  readonly id: string
  readonly npmName?: string
  readonly version?: string
  readonly kind: 'directory' | 'tarball' | 'node_modules'
  readonly artifact: string
}

export interface IntranetPluginsManifest {
  readonly schemaVersion?: number
  readonly generatedAt: string
  readonly mode?: 'source' | 'fetch'
  readonly sourceDir: string | null
  readonly bundledNodeModules?: string | null
  readonly univerOfficeEnabled: boolean
  readonly replacesUpstreamPlugins: readonly string[]
  readonly disabledOptional: readonly string[]
  readonly staged: readonly StagedPluginEntry[]
  readonly missing: readonly string[]
  readonly officialBundles?: ReadonlyArray<CuratedOfficialBundleSpec & { readonly staged: boolean; readonly source: 'official' }>
  readonly curatedPlugins?: ReadonlyArray<CuratedCommunityPluginSpec & { readonly staged: boolean; readonly source: 'community' }>
  readonly sanitizedPackages?: number
}

/**
 * Load the authoritative curated intranet plugins specification from JSON.
 * @returns Parsed curated plugins specification.
 */
export function loadCuratedIntranetPlugins(): CuratedIntranetPluginsSpec

/**
 * Sanitize a fetched `node_modules` tree for air-gapped Xiaoxin Desktop operation.
 * @param nodeModulesDir Materialized `node_modules` directory to sanitize in place.
 * @param curatedSpec Curated plugins specification.
 * @returns Sanitization summary containing count of processed packages.
 */
export function sanitizeFetchedPluginTree(
  nodeModulesDir: string,
  curatedSpec?: CuratedIntranetPluginsSpec,
): { readonly sanitizedPackages: number }

/**
 * Scan a `.tgz` plugin archive for forbidden public-egress or telemetry signatures.
 * @param tarballPath Staged `.tgz` archive path.
 * @returns Detected violations (empty when clean).
 */
export function scanPluginTarballForEgress(tarballPath: string): Array<{ readonly file: string; readonly signature: string }>

/**
 * Scan a staged plugin directory for forbidden public-egress or telemetry signatures.
 * @param directory Staged plugin directory path.
 * @returns Detected violations (empty when clean).
 */
export function scanPluginDirectoryForEgress(directory: string): Array<{ readonly file: string; readonly signature: string }>

/**
 * Fetch, sanitize, and stage all curated plugins into `outputDir` during CI build.
 * @param options Fetch and assembly options.
 * @returns Written manifest object.
 */
export function fetchAndPrepareIntranetPlugins(options: {
  readonly outputDir: string
  readonly enableUniverOffice?: boolean
  readonly requireAll?: boolean
  readonly registry?: string
  readonly curatedSpec?: CuratedIntranetPluginsSpec
}): IntranetPluginsManifest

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
