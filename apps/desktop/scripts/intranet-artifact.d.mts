/** Counts recorded after the installed archive passes the intranet checks. */
export interface IntranetArtifactReport {
  readonly files: number
  readonly runtimeTextFiles: number
  readonly shellTextFiles: number
}

/**
 * Check the installed ASAR and unpacked files for removed packages and forbidden hosts.
 * @param resourcesDir - Packaged application's resources directory.
 * @returns Nonempty scanned corpus counts after writing intranet-verification.json.
 */
export function verifyIntranetArtifact(resourcesDir: string): Promise<IntranetArtifactReport>
