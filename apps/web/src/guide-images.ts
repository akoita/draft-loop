/**
 * The size in pixels of each public guide screenshot in `public/guide/images/`, so the page
 * reserves its space before it loads. Taken on a local demo workspace with fictional data;
 * `guide-page.test.ts` checks that each section's pictures are listed here.
 */
export const guideImageSizes: Readonly<Record<string, readonly [number, number]>> = {
  "agents.en.webp": [1576, 1390],
  "agents.fr.webp": [1576, 1486],
  "connect-agent.en.webp": [1532, 1848],
  "connect-agent.fr.webp": [1532, 1932],
  "display.en.webp": [1576, 770],
  "display.fr.webp": [1576, 770],
  "draft.en.webp": [1280, 640],
  "draft.fr.webp": [1280, 640],
  "evidence.en.webp": [1576, 870],
  "evidence.fr.webp": [1576, 910],
  "job.en.webp": [1320, 1232],
  "job.fr.webp": [1320, 1276],
  "prepare.en.webp": [1576, 2618],
  "prepare.fr.webp": [1576, 2776],
  "review.en.webp": [784, 2400],
  "review.fr.webp": [784, 2400],
};
