/**
 * The house's one switch for moving pictures. Motion is on for everybody; a player who turned it off in the house
 * gets `<html data-motion="off">` from PA Cafe before the game starts. The system's reduced-motion setting is not read.
 * For drawing only: rules, judging and scores never look at it. In stylesheets, use `html[data-motion=off]`.
 */
export const motionOff = () => document.documentElement.dataset.motion === 'off';

/** Tells `listener` where the switch stands, now and each time it is moved. Returns what stops it. */
export function watchMotion(listener: (off: boolean) => void) {
  const tell = () => listener(motionOff());
  tell();
  if (typeof MutationObserver === 'undefined') return () => {};
  const observer = new MutationObserver(tell);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-motion'] });
  return () => observer.disconnect();
}
