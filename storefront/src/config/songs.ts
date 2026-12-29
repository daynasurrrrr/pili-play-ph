/** Opening lines that fit the eight bars, 1 = low do to 8 = high do. Check new ones against a real score. */
export interface Song { id: string; name: string; notes: number[] }
const song = (id: string, name: string, notes: string): Song => ({ id, name, notes: [...notes.replace(/\s/g, '')].map(Number) })

// The six Filipino songs were read off published scores, moved into the bars' range without changing a note.
export const songs: Song[] = [
  song('up', 'Up the scale', '12345678'),
  song('down', 'Down the scale', '87654321'),
  song('odds', 'Odd bars', '1357'),
  song('evens', 'Even bars', '2468'),
  song('pairs', 'Bar pairs', '11223344'),
  song('steps', 'Step practice', '123234345'),
  song('ends', 'High and low', '181818'),
  song('back', 'Up and back', '123454321'),
]
/** Longest song that fits the two rows of notes. */
export const MOST_NOTES = 18
