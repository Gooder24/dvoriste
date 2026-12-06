// How file names are compared when searching: lowercase without diacritics, so "piesne" finds "Piesně".
// zber/subory.ts stores it with every name and src/files.ts searches with it.
export const key = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
