// Decides when to lower the picture quality. Draws nothing: frame times go in, a new level comes out.
const SLOW = 21, GAIN = 0.85, SKIP = 8; // ms per frame; a lower level has to save at least 15 %; frames ignored after a change

/**
 * A slow picture and a fixed frame limit (a phone saving battery runs at 30 fps) look the same at first.
 * So lowering is a trial: if not even the lowest level makes frames shorter, the old level comes back and stays.
 */
export function createQualityWatch() {
  let times = [], total = 0, skip = SKIP, trial = null, limit = 0; // limit: frame time that lowering did not improve
  const change = (level) => { times = []; total = 0; skip = SKIP; return level; };
  return {
    /** Ignore the next frames, for example after the page was hidden. */
    pause() { times = []; total = 0; skip = SKIP; },
    /** One moving frame of ms at this level. Returns the level to use from now on. */
    frame(ms, level) {
      if (skip > 0) { skip--; return level; }
      times.push(ms); total += ms; if (times.length < 40 && (total < 1200 || times.length < 5)) return level;
      const typical = times.sort((a, b) => a - b)[times.length >> 1]; times = []; total = 0;
      if (trial) {
        if (typical > trial.ms * GAIN) { // no better: try the lowest level, then give up
          if (level > 0) return change(0);
          limit = trial.ms; const back = trial.level; trial = null; return change(back);
        }
        trial = null;
      }
      if (typical <= SLOW || level === 0 || typical < limit * 1.5) return level; // much slower than the limit is worth a new trial
      trial = { level, ms: typical }; return change(typical > 250 ? 0 : level - 1);
    },
  };
}
