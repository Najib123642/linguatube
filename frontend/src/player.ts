/** What App can ask of whichever player is on screen (YouTube or a local file). */
export interface PlayerHandle {
  seek: (time: number) => void;
  play: () => void;
  pause: () => void;
}
