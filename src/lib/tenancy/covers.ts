// The pictures that ship with the project (public/images; credits in the README). An uploaded cover
// has no entry here: it gets a plain description and is shown from its middle.

export type SeededCover = {
  alt: string;
  /** Which part stays in view when the band is wide and flat, or nearly square on a phone. */
  focus: string;
};

export const SEEDED_COVERS: Record<string, SeededCover> = {
  // By Tile Merchant Ireland on Unsplash: https://unsplash.com/photos/g2u8gq5XcwE
  "/images/juniper-row-cover.jpg": {
    alt: "The salon: a striped wood reception desk with a vase of flowers, wash basins on the left, and chairs in front of tall oval mirrors on the right.",
    // On a phone the mirrors and chairs; on a wide screen below the ceiling lights.
    focus: "object-[88%_60%] md:object-[50%_52%]",
  },
};
