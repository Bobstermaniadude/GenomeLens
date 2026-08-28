/**
 * Minimal ambient typings for the `igv` package (IGV.js ships no types).
 * Only the surface GenomeLens uses is typed; everything else is `any`.
 */
declare module "igv" {
  export interface IgvTrackConfig {
    [key: string]: unknown;
  }

  export interface IgvOptions {
    genome: string | Record<string, unknown>;
    locus?: string;
    tracks?: IgvTrackConfig[];
    [key: string]: unknown;
  }

  export interface IgvBrowser {
    search(locus: string): Promise<unknown>;
    zoomIn(): void;
    zoomOut(): void;
    on(event: string, handler: (...args: unknown[]) => void): void;
    off?(event: string, handler?: (...args: unknown[]) => void): void;
    currentLocus?(): unknown;
    removeTrackById?(id: string): void;
    loadTrack?(config: IgvTrackConfig): Promise<unknown>;
    destroy?(): void;
    /** reference sequence reader (0-based half-open) — internal but stable */
    genome?: {
      sequence?: {
        getSequence?(chrom: string, start: number, end: number): Promise<string>;
      };
    };
  }

  const igv: {
    createBrowser(
      container: HTMLElement,
      options: IgvOptions
    ): Promise<IgvBrowser>;
  };

  export default igv;
}
