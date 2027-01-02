// App screenshots (public/img, 1440 px wide) and the crops the 19b design shows of them.
// A crop draws the image `w` px wide and shifts it by x, y, inside a box that hides the rest.
// The current images are the canvas placeholders; CD-344 replaces them with fresh 2x shots.

export type ShotName = 'overview' | 'pipeline' | 'today' | 'home' | 'companies';

export const SHOT_SIZE: Record<ShotName, { width: number; height: number }> = {
  overview: { width: 1440, height: 1000 },
  pipeline: { width: 1440, height: 1000 },
  today: { width: 1440, height: 1000 },
  home: { width: 1440, height: 655 },
  companies: { width: 1440, height: 1000 },
};

export const shotSrc = (name: ShotName) => `/img/${name}.jpg`;

export interface Crop { w: number; x: number; y: number }

/** "How it works" step cards: the part of each screen the step talks about. */
export const STEP_CROPS: { shot: ShotName; crop: Crop }[] = [
  { shot: 'pipeline', crop: { w: 1152, x: -242, y: -141 } },
  { shot: 'today', crop: { w: 1152, x: -237, y: -112 } },
  { shot: 'overview', crop: { w: 1152, x: -237, y: -251 } },
];

/** The home screen's module grid, next to the Modules heading. */
export const HOME_CROP: Crop = { w: 835, x: -139, y: -46 };

/** Import from Excel: the Companies list the CSV rows end up in. */
export const IMPORT_CROP: Crop = { w: 893, x: -186, y: -84 };
