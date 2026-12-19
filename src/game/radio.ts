import shuffle from '../music/shuffle.mp3?url';
import funk from '../music/c-funk.mp3?url';
import cats from '../music/hep-cats.mp3?url';
import { Jukebox } from './jukebox.ts';

export function createRadio() {
  let storage: Storage | undefined;
  try {
    storage = localStorage;
  } catch {
    /* Offline files may be denied persistent storage. */
  }
  return new Jukebox(
    [
      { id: 'USUAN1300035', title: 'George Street Shuffle', style: '摇摆爵士', url: shuffle },
      { id: 'USUAN1100001', title: 'C-Funk', style: '复古放克', url: funk },
      { id: 'USUAN1500022', title: 'Hep Cats', style: '风琴爵士', url: cats },
    ],
    new Audio(),
    storage,
  );
}
