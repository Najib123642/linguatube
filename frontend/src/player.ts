/** What App can ask of whichever player is on screen (YouTube or a local file). */
export interface PlayerHandle {
  seek: (time: number) => void;
  play: () => void;
  pause: () => void;
  /** Length of the video in seconds (0 if not known yet). */
  duration: () => number;
}
