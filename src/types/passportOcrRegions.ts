export interface NormalizedRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type PassportOcrRegionKey = "mrz" | "labelAndDate" | "narrowRow" | "expanded";
