import type { Msg, Params } from '@nh/core';
import { makeplural } from './plural';

export type Catalogs = Record<string, Record<string, string>>;

export const DEFAULT_LOCALE = 'en';

export const uiMessagesEn: Record<string, string> = {
  'ui.menu': 'Menu',
  'ui.actions': 'Actions',
  'ui.look': 'You see: {what}.',
  'ui.look.remembered': '{what} (remembered)',
  'ui.look.mode': 'Look',
  'ui.look.pick': 'Pick a monster, object or location.',
  'ui.look.nofeature': "Can't find dungeon feature '{ch}'.",
  'ui.cancel': 'Cancel',
  'ui.pos.pick': 'Pick',
  'ui.yes': 'Yes',
  'ui.no': 'No',
  'ui.quit': 'Quit',
  'ui.saved': 'Game saved.',
  'ui.loaded': 'Game restored.',
  'ui.newgame': 'New game',
  'ui.rip.title': 'You died',
  'ui.rip.killed_by': 'killed by {killer}',
  'ui.escaped': 'You escaped the dungeon.',
  'ui.ascended': 'You ascended.',
  'ui.quit.title': 'You quit.',
  'ui.save_incompatible':
    "Your saved game is from an older version and can't be restored. Starting a new game.",
  'ui.save': 'Save',
  'ui.load': 'Load',
  'ui.nosave': 'No saved game found.',
  'ui.error': 'Error: {message}',
  'ui.history': 'Message history',
  'ui.look.object': '{name|an}',
  'ui.look.more': 'and {n} more objects',
  'ui.look.more1': 'and 1 more object',
  'ui.inventory': 'Inventory',
  'ui.inventory.empty': 'Not carrying anything.',
  'ui.close': 'Close',
  'ui.confirm': 'Confirm',
  'ui.class.coin': 'Coins',
  'ui.class.weapon': 'Weapons',
  'ui.class.armor': 'Armor',
  'ui.class.food': 'Comestibles',
  'ui.class.scroll': 'Scrolls',
  'ui.class.potion': 'Potions',
  'ui.class.gem': 'Gems/Stones',
  'ui.class.amulet': 'Amulets',
  'ui.class.ring': 'Rings',
  'ui.class.spellbook': 'Spellbooks',
  'ui.class.wand': 'Wands',
  'ui.class.tool': 'Tools',
  'ui.class.rock': 'Boulders/Statues',
  'ui.class.ball': 'Iron balls',
  'ui.class.chain': 'Chains',
  'ui.class.other': 'Other',
  'ui.equipped.weapon': 'weapon in hand',
  'ui.equipped.worn': 'being worn',
  'ui.item': '{letter} - {name|an}',
  'ui.item.unlettered': '{name|an}',
  'ui.status.stun': 'Stun',
  'ui.status.conf': 'Conf',
  'ui.status.blind': 'Blind',
  'ui.status.hallu': 'Hallu',
  'ui.status.lev': 'Lev',
  'ui.status.strngl': 'Strngl',
  'ui.status.stone': 'Stone',
  'ui.status.slime': 'Slime',
  'ui.status.deaf': 'Deaf',
  'ui.status.glib': 'Slippery',
  'ui.status.ride': 'Ride',
  'ui.ext.enhance': '#enhance',
  'ui.ext.call': '#name',
  'ui.compass.cancel': 'Cancel',
  'ui.help': 'Help',
  'ui.help.back': 'Back',
  'ui.help.touch': 'Playing on a touch screen',
  'ui.help.touch.1': 'Tap a square to walk or travel there, or to act on what is next to you.',
  'ui.help.touch.2': 'Tap yourself for what you can do here: pick up, go down stairs, pray...',
  'ui.help.touch.3': 'Actions: the same list. Inventory: your things; tap one to use it.',
  'ui.help.touch.4': 'Look, then tap a square: what is there.',
  'ui.help.touch.5': 'Pinch the map to zoom; the ⤢ button fits the map to the screen width.',
  'ui.help.touch.6': 'When asked for a direction, tap an arrow of the compass.',
  'ui.help.touch.7': 'Tap the map while you travel or run to stop.',
  'ui.help.touch.8': '☰ Menu: new game, save, load, help, and commands without a button.',
  'ui.help.keys': 'List of commands',
  'ui.help.movement': 'Movement',
  'ui.help.movement.more': 'The arrow keys and the number pad move too.',
  'ui.help.commands': 'Commands (tap one to run it)',
  'ui.help.ext': 'Menu commands',
  'ui.help.about': 'About',
  'ui.help.about.1': 'nethack-web: a TypeScript port of NetHack that plays in the browser.',
  'ui.help.about.2': 'NetHack is by Mike Stephenson and the NetHack DevTeam.',
  'ui.help.about.3': 'Licensed under the NetHack General Public License.',
  'ui.help.about.4': 'Source: github.com/staudt/nethack-web',
  'ui.help.direction': 'In what direction?',
  'help.cmd.help': 'Help',
  'help.cmd.menu': 'Menu',
  'help.cmd.inventory': 'Inventory',
  'help.cmd.look': 'Look at a map square',
  'help.cmd.actions': 'Actions here',
  'help.cmd.search': 'Search',
  'help.cmd.wait': 'Wait',
  'ui.text.ok': 'OK',
  'ui.cmdcount': 'Count',
  'ui.cmdcount.ask': 'Repeat the next command how many times?',
  'ui.cmdcount.shown': 'Count: {n}',
  'ui.cmdcount.bad': 'That is not a count.',
  // m33 #terrain (ref: src/cmd.c doterrain(); src/detect.c reveal_terrain())
  'ui.terrain': 'Terrain',
  'help.cmd.terrain': 'Show the known map without monsters, objects or traps',
  'ui.terrain.which': 'View which?',
  'ui.terrain.map': 'known map without monsters, objects, and traps',
  'ui.terrain.traps': 'known map without monsters and objects',
  'ui.terrain.objects': 'known map without monsters',
  'ui.terrain.shown.map': 'Showing known terrain only...',
  'ui.terrain.shown.traps': 'Showing known terrain and traps only...',
  'ui.terrain.shown.objects': 'Showing known terrain, traps, and objects only...',
  'ui.terrain.disoriented': 'You are too disoriented for this.',
  'help.cmd.count': 'Type a count for the next command (then digits)',
  'help.cmd.count:digits': 'A count for the next command (20s searches 20 times)',
  'ui.count.less': 'Fewer',
  'ui.count.more': 'More',
  'ui.option.on': 'on',
  'ui.option.off': 'off',
  'ui.option.none': '(none)',
  'ui.option.newonly': '(new game only)',
  'ui.option.empty': 'No game options.',
  'ui.option.type': 'Type a number',
  'ui.option.set': 'Set',
  'ui.zoom.fit': 'Fit map width',
  'ui.zoom.normal': 'Normal zoom',
  'ui.status.hungry': 'Hungry',
  'ui.status.weak': 'Weak',
  'ui.status.fainting': 'Fainting',
  'ui.status.fainted': 'Fainted',
  'ui.status.satiated': 'Satiated',
  'ui.status.burdened': 'Burdened',
  'ui.status.stressed': 'Stressed',
  'ui.status.strained': 'Strained',
  'ui.status.overtaxed': 'Overtaxed',
  'ui.status.overloaded': 'Overloaded',
  'ui.pick.nh:drop': 'What do you want to drop?',
  'ui.pick.none.nh:drop': "You don't have anything to drop.",
  'ui.pick.nh:wield': 'What do you want to wield?',
  'ui.pick.none.nh:wield': "You don't have anything to wield.",
  'ui.pick.nh:wear': 'What do you want to wear?',
  'ui.pick.none.nh:wear': "You don't have anything to wear.",
  'ui.pick.nh:takeoff': 'What do you want to take off?',
  'ui.pick.none.nh:takeoff': "You don't have anything to take off.",
  'ui.pick.nh:eat': 'What do you want to eat?',
  'ui.pick.none.nh:eat': "You don't have anything to eat.",
  'ui.pick.nh:quaff': 'What do you want to drink?',
  'ui.pick.none.nh:quaff': "You don't have anything to drink.",
  'ui.pick.nh:read': 'What do you want to read?',
  'ui.pick.none.nh:read': "You don't have anything to read.",
  'ui.pick.nh:throw': 'What do you want to throw?',
  'ui.pick.none.nh:throw': "You don't have anything to throw.",
  'ui.pick.nh:zap': 'What do you want to zap?',
  'ui.pick.none.nh:zap': "You don't have anything to zap.",
  'ui.pick.nh:apply': 'What do you want to use or apply?',
  'ui.pick.none.nh:apply': "You don't have anything to use or apply.",
  'ui.pick.nh:puton': 'What do you want to put on?',
  'ui.pick.none.nh:puton': "You don't have anything to put on.",
  'ui.pick.nh:remove': 'What do you want to remove?',
  'ui.pick.none.nh:remove': 'You are not wearing any accessories.',
  'ui.pick.nh:loot': 'What do you want to loot?',
  'ui.pick.none.nh:loot': "You don't find anything here to loot.",
  'ui.pick.nh:dip': 'What do you want to dip?',
  'ui.pick.none.nh:dip': "You don't have anything to dip.",
  'ui.pick.nh:invoke': 'What do you want to invoke?',
  'ui.pick.none.nh:invoke': "You don't have anything to invoke.",
  'describe.unexplored': 'You have not explored that spot.',
};

const warned = new Set<string>();

/** True if `key` has text in `locale` or the default locale. */
export function hasMessage(catalogs: Catalogs, locale: string, key: string): boolean {
  return lookup(catalogs, locale, key) !== undefined;
}

function lookup(catalogs: Catalogs, locale: string, key: string): string | undefined {
  const own = catalogs[locale]?.[key];
  if (own !== undefined) return own;
  return catalogs[DEFAULT_LOCALE]?.[key];
}

/**
 * How deep params may nest (a guard against runaway nesting). A bones headstone nests six: the
 * reading, the epitaph, the death, a risen hero's killer phrase, its name, the monster.
 */
const MAX_DEPTH = 6;

/**
 * Translate `key`. `{name}` placeholders take params; a string param starting with '@'
 * is itself translated as a key first, and a `{ key, params }` param is translated recursively. `{name|an}` prefixes the
 * English indefinite article (none before a number or "the ...") and `{name|An}` the capitalized one; `{name|the}` / `{name|The}`
 * prefix "the" / "The" unless the param is a pronoun key ('@pronoun.it' gives "it" / "It"), and
 * `{name|the_s}` / `{name|The_s}` are the possessives ("the newt's", "its"). A string param starting with
 * '=' is a proper name: the rest, with no article under any modifier ("Izchak", "Izchak's"); '=@key'
 * is a proper name whose text is the key's ("Medusa"). A string param starting with '{' is a
 * message as JSON (`'{"key":"priest.of","params":{...}}'`), translated as a `{ key, params }`
 * param (articles apply: "the Angel of Mitra"); '={...}' is the same as a proper name ("Mike the
 * Champion"); one that does not parse renders `[bad param]` (warned once).
 * `{name|plural}` is the English plural ("jackals", "homunculi"; src/objnam.c makeplural()),
 * `{name|Plural}` the same capitalized (upstart()).
 * Four generic modifiers apply to any param, proper names included (m24, the quest texts'
 * suffixes; ref: src/questpgr.c convert_line()): `{name|C}` capitalizes the first letter,
 * `{name|s}` is the possessive (s_suffix(): "Surtur's", "its", an "'" after a final s),
 * `{name|S}` the same capitalized, and `{name|t}` strips a leading "the ".
 * Missing keys render as `[key]` (warned once).
 */
export function translate(
  catalogs: Catalogs,
  locale: string,
  key: string,
  params?: Params,
  depth = 0,
): string {
  const template = lookup(catalogs, locale, key);
  if (template === undefined) {
    if (!warned.has(key)) {
      warned.add(key);
      console.warn(`[ui] missing message key: ${key}`);
    }
    return `[${key}]`;
  }
  if (!params) return template;
  return template.replace(
    /\{(\w+)(\|an|\|An|\|the_s|\|The_s|\|the|\|The|\|plural|\|Plural|\|C|\|s|\|S|\|t)?\}/g,
    (whole, name: string, mod?: string) => {
      const v = params[name];
      if (v === undefined) return whole;
      let text: string;
      // a proper name ('=Izchak'): itself, with no article ("Izchak", "Izchak's")
      const proper = typeof v === 'string' && v.startsWith('=');
      // a message as JSON ('{"key":...}', or '={...}' as a proper name): "the Angel of Mitra",
      // "Mike the Champion" (m25 step 6: monNam() stays a string)
      const json =
        typeof v === 'string' && (v.startsWith('{') || v.startsWith('={'))
          ? jsonParam(proper ? v.slice(1) : v)
          : undefined;
      if (json !== undefined)
        text =
          json === null
            ? '[bad param]'
            : depth < MAX_DEPTH
              ? translate(catalogs, locale, json.key, json.params, depth + 1)
              : `[${json.key}]`;
      // '=@key' is a proper name with a translated text (Medusa: type_is_pname())
      else if (proper)
        text =
          v.startsWith('=@') && depth < MAX_DEPTH
            ? translate(catalogs, locale, v.slice(2), undefined, depth + 1)
            : v.slice(1);
      else if (typeof v === 'string' && v.startsWith('@') && depth < MAX_DEPTH) {
        text = translate(catalogs, locale, v.slice(1), undefined, depth + 1);
      } else if (typeof v === 'object') {
        text =
          depth < MAX_DEPTH
            ? translate(catalogs, locale, v.key, v.params, depth + 1)
            : `[${v.key}]`;
      } else {
        text = String(v);
      }
      if (mod === '|C') return upstart(text);
      if (mod === '|s') return sSuffix(text);
      if (mod === '|S') return sSuffix(upstart(text));
      if (mod === '|t') return text.toLowerCase().startsWith('the ') ? text.slice(4) : text;
      if (proper && mod !== undefined) {
        const out = mod.endsWith('_s') ? `${text}'s` : text;
        return mod.startsWith('|T') || mod === '|An'
          ? out.charAt(0).toUpperCase() + out.slice(1)
          : out;
      }
      if (mod === '|plural') return makeplural(text);
      if (mod === '|Plural') {
        const pl = makeplural(text);
        return pl.charAt(0).toUpperCase() + pl.slice(1);
      }
      if (mod === '|an') return justAn(text) + text;
      if (mod === '|An') {
        const a = justAn(text);
        return a ? a.charAt(0).toUpperCase() + a.slice(1) + text : text;
      }
      if (mod !== undefined) {
        // "the newt", but a pronoun param ('@pronoun.it') takes no article: "It hits!";
        // the _s forms are possessive: "the newt's", "its"
        const pronoun = typeof v === 'string' && v.startsWith('@pronoun.');
        const possessive = mod.endsWith('_s');
        const out = pronoun
          ? possessive
            ? `${text}s`
            : text
          : `the ${text}${possessive ? "'s" : ''}`;
        return mod.startsWith('|T') ? out.charAt(0).toUpperCase() + out.slice(1) : out;
      }
      return text;
    },
  );
}

/**
 * A string param holding a message as JSON (`'{"key":"k","params":{...}}'`), or null (warned
 * once) when it is not one.
 */
function jsonParam(s: string): Msg | null {
  let m: unknown;
  try {
    m = JSON.parse(s);
  } catch {
    m = null;
  }
  const ok =
    m !== null &&
    typeof m === 'object' &&
    !Array.isArray(m) &&
    typeof (m as { key?: unknown }).key === 'string' &&
    ((m as { params?: unknown }).params === undefined ||
      (typeof (m as { params?: unknown }).params === 'object' &&
        (m as { params?: unknown }).params !== null &&
        !Array.isArray((m as { params?: unknown }).params)));
  if (ok) return m as Msg;
  if (!warned.has(s)) {
    warned.add(s);
    console.warn(`[ui] bad message param: ${s}`);
  }
  return null;
}

/** The first letter capitalized. ref: src/hacklib.c upstart() */
const upstart = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * The English possessive: "it" -> "its", "you" -> "your", "Xs" -> "Xs'", else "X's".
 * ref: src/hacklib.c s_suffix()
 */
export function sSuffix(s: string): string {
  const l = s.toLowerCase();
  if (l === 'it') return `${s}s`;
  if (l === 'you') return `${s}r`;
  return s.endsWith('s') ? `${s}'` : `${s}'s`;
}

/**
 * English indefinite article for `str` ("an " / "a " / ""), used by the `{param|an}` modifier.
 * ref: src/objnam.c just_an()
 */
export function justAn(str: string): string {
  const s = str.toLowerCase();
  const c0 = s.charAt(0);
  if (/^\d/.test(s)) return ''; // "2 daggers": doname gives quantities instead of articles
  if (s.length === 1 || s.charAt(1) === ' ') return 'aefhilmnosx'.includes(c0) ? 'an ' : 'a ';
  if (s.startsWith('the ') || s === 'molten lava' || s === 'iron bars' || s === 'ice') return '';
  const vowels = 'aeiou';
  const exception =
    (s.startsWith('one') && (s.length === 3 || '-_ '.includes(s.charAt(3)))) ||
    ['eu', 'uke', 'ukulele', 'unicorn', 'uranium', 'useful'].some((p) => s.startsWith(p));
  if ((vowels.includes(c0) && !exception) || (c0 === 'x' && !vowels.includes(s.charAt(1))))
    return 'an ';
  return 'a ';
}

/** Merge `add` into the catalog of `locale`; later wins. */
export function mergeMessages(
  catalogs: Catalogs,
  locale: string,
  add: Record<string, string>,
): void {
  catalogs[locale] = { ...catalogs[locale], ...add };
}
