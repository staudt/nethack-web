// makesingular(), a leaf (no imports) so that the fruit chain (fruit.ts) can singularize names
// without the parser's dependencies. objnam_read.ts re-exports it.
// ref: src/objnam.c makesingular(), singplur_lookup(), singplur_compound(), badman()

/** ref: src/objnam.c as_is[]: left as they are */
const AS_IS = [
  'boots',
  'shoes',
  'gloves',
  'lenses',
  'scales',
  'eyes',
  'gauntlets',
  'iron bars',
  'bison',
  'deer',
  'elk',
  'fish',
  'fowl',
  'tuna',
  'yaki',
  '-hai',
  'krill',
  'manes',
  'moose',
  'ninja',
  'sheep',
  'ronin',
  'roshi',
  'shito',
  'tengu',
  'ki-rin',
  'nazgul',
  'gunyoki',
  'piranha',
  'samurai',
  'shuriken',
  'haggis',
  'bordeaux',
];
/** ref: src/objnam.c special_subjs[] */
const SPECIAL_SUBJS = [
  'erinys',
  'manes',
  'cyclops',
  'hippocrates',
  'pelias',
  'aklys',
  'amnesia',
  'detect monsters',
  'paralysis',
  'shape changers',
  'nemesis',
];
/** ref: src/objnam.c one_off[] (singular, plural) */
const ONE_OFF: readonly (readonly [string, string])[] = [
  ['child', 'children'],
  ['cubus', 'cubi'],
  ['culus', 'culi'],
  ['cyclops', 'cyclopes'],
  ['djinni', 'djinn'],
  ['erinys', 'erinyes'],
  ['foot', 'feet'],
  ['fungus', 'fungi'],
  ['goose', 'geese'],
  ['knife', 'knives'],
  ['labrum', 'labra'],
  ['louse', 'lice'],
  ['mouse', 'mice'],
  ['mumak', 'mumakil'],
  ['nemesis', 'nemeses'],
  ['ovum', 'ova'],
  ['ox', 'oxen'],
  ['passerby', 'passersby'],
  ['rtex', 'rtices'],
  ['serum', 'sera'],
  ['staff', 'staves'],
  ['tooth', 'teeth'],
];
/** ref: src/objnam.c badman() no_man[]: *men words that have no *man singular */
const NO_MAN = [
  'abdo', 'acu', 'agno', 'ceru', 'cogno', 'cycla', 'fleh', 'grava', 'hegu', 'preno', 'sonar',
  'speci', 'dai', 'exa', 'fla', 'sta', 'teg', 'tegu', 'vela', 'da', 'hy', 'lu', 'no', 'nu', 'ra',
  'ru', 'se', 'vi', 'ya', 'o', 'a',
]; // prettier-ignore
/** ref: src/objnam.c singplur_compound() compounds[] */
const COMPOUNDS = [
  ' of ', ' labeled ', ' called ', ' named ', ' above', ' versus ', ' from ', ' in ', ' on ',
  ' a la ', ' with', ' de ', " d'", ' du ', ' au ', '-in-', '-at-',
]; // prettier-ignore

function badmanSingular(s: string): boolean {
  if (s.length < 4) return false;
  for (const w of NO_MAN) {
    const spot = s.length - (w.length + 3);
    if (spot >= 0 && s.startsWith(w, spot) && (spot === 0 || s[spot - 1] === ' ')) return true;
  }
  return false;
}

/** The singular of a (lower-case) noun phrase. ref: src/objnam.c makesingular() (no pronouns) */
export function makesingular(old: string): string {
  const str = old.replace(/^ +/, '');
  if (str === '') return '';
  let cut = -1;
  for (let i = 0; i < str.length && cut < 0; i++) {
    if (str[i] !== ' ' && str[i] !== '-') continue;
    if (COMPOUNDS.some((c) => str.startsWith(c, i))) cut = i;
  }
  const excess = cut >= 0 ? str.slice(cut) : '';
  const bp = cut >= 0 ? str.slice(0, cut) : str;
  return singularWord(bp) + excess;
}

/** makesingular() for the part before any compound. */
function singularWord(bp: string): string {
  const ends = (s: string): boolean => bp.endsWith(s);
  // ref: singplur_lookup(..., FALSE, special_subjs)
  if (AS_IS.some(ends) || SPECIAL_SUBJS.some(ends)) return bp;
  if (bp.length > 5 && ends('craft')) return bp;
  if (bp === 'slice' || bp === 'mongoose') return bp;
  if (bp.length > 2 && ends('men') && badmanSingular(bp)) return bp;
  for (const [sing, plur] of ONE_OFF) {
    if (ends(sing)) return bp;
    if (ends(plur)) return bp.slice(0, bp.length - plur.length) + sing;
  }
  const n = bp.length;
  const wordStart = (k: number): boolean => n - k === 0 || bp[n - k - 1] === ' ';
  if (ends('s')) {
    if (ends('es')) {
      if (ends('ies')) {
        if (
          ends('cookies') ||
          (ends('pies') && wordStart(4)) ||
          (ends('genies') && wordStart(6)) ||
          ends('mbies') ||
          ends('yries')
        )
          return bp.slice(0, -1);
        return bp.slice(0, -3) + 'y';
      }
      // wolves, but f to ves isn't fully reversible
      const c4 = bp[n - 4] ?? '';
      if (n >= 4 && 'lraeiou'.includes(c4) && c4 !== '' && ends('ves')) {
        if (ends('cloves') || ends('nerves')) return bp.slice(0, -1);
        return bp.slice(0, -3) + 'f';
      }
      if (
        [
          'eses',
          'oxes',
          'nxes',
          'ches',
          'uses',
          'shes',
          'sses',
          'atoes',
          'dingoes',
          'aleaxes',
        ].some(ends)
      )
        return bp.slice(0, -2);
    } else if (ends('us')) {
      if (!ends('tengus') && !ends('hezrous')) return bp;
    } else if (ends('ss') || ends(' lens') || bp === 'lens') {
      return bp;
    }
    return bp.slice(0, -1);
  }
  if (ends('men') && !badmanSingular(bp)) return bp.slice(0, -2) + 'an';
  if (ends('matzot') || ends('ae') || ends('eaux')) return bp.slice(0, -1);
  if (n >= 4 && ends('ia') && 'lr'.includes(bp[n - 3] ?? '_') && bp[n - 4] === 'e')
    return bp.slice(0, -1) + 'um';
  return bp;
}
